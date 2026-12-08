import type {
  LocalParticipant,
  LocalTrackPublication,
  ModerationEvent,
  ModerationStatusEvent,
  RemoteParticipant,
  RemoteTrackPublication,
  Room,
  RoomEventName,
  TrackEndedEvent,
  TrackSource,
} from '@purpleume/rtc';
import type { ParticipantState, TrackModerationPause, TrackState } from './types.js';

/** What a camera, microphone or screen share is doing on behalf of the hooks. */
export interface ControlState {
  readonly pending: boolean;
  readonly error: Error | undefined;
}

/** Everything the hooks show about one room, immutable. */
export interface RoomSnapshot {
  readonly local: ParticipantState | undefined;
  readonly remotes: readonly ParticipantState[];
  /** `local` first, then `remotes`. */
  readonly all: readonly ParticipantState[];
  readonly moderation: ModerationStatusEvent | undefined;
  readonly videoModerated: boolean;
  readonly unmoderatedReason: string | undefined;
  readonly playbackBlocked: boolean;
  readonly controls: Readonly<Record<TrackSource, ControlState>>;
}

const AT_REST: ControlState = { pending: false, error: undefined };

export const EMPTY: RoomSnapshot = {
  local: undefined,
  remotes: [],
  all: [],
  moderation: undefined,
  videoModerated: false,
  unmoderatedReason: undefined,
  playbackBlocked: false,
  controls: { camera: AT_REST, microphone: AT_REST, screen: AT_REST },
};

// Every event after which a snapshot can differ.
const CHANGES: readonly RoomEventName[] = [
  'participantJoined',
  'participantLeft',
  'trackPublished',
  'trackUnpublished',
  'trackSubscribed',
  'trackUnsubscribed',
  'trackMuted',
  'trackPaused',
  'trackResumed',
  'trackRestarted',
  'trackEnded',
  'playbackBlocked',
  'moderation',
  'moderationStatus',
  'trackModerationStatus',
  'reconnected',
  'connectionQuality',
];

/** `next`, or `prev` when every field is the same. */
function keep<T extends object>(prev: T | undefined, next: T): T {
  if (!prev) return next;
  const a = prev as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!Object.is(a[k], b[k])) return next;
  return prev;
}

function keepList<T>(prev: readonly T[], next: readonly T[]): readonly T[] {
  return prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next;
}

/**
 * Follows one room and turns it into immutable snapshots for
 * `useSyncExternalStore`. What did not change keeps its object.
 *
 * Changes are collected for one microtask: some events fire while the room is
 * still in between (`trackUnsubscribed` listeners see the old track), and a
 * join brings a burst of them.
 */
export class RoomStore {
  private snapshot: RoomSnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly flags = new Map<string, NonNullable<TrackState['flag']>>();
  private readonly controls: Record<TrackSource, ControlState> = { ...EMPTY.controls };
  private readonly running = new Map<TrackSource, { key: string; done: Promise<unknown> }>();
  private queued = false;
  private disposed = false;

  constructor(readonly room: Room) {
    room.on('moderation', this.onModeration);
    room.on('trackEnded', this.onTrackEnded);
    for (const e of CHANGES) room.on(e, this.changed);
    this.snapshot = this.build();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): RoomSnapshot => this.snapshot;

  dispose(): void {
    this.disposed = true;
    this.room.off('moderation', this.onModeration);
    this.room.off('trackEnded', this.onTrackEnded);
    for (const e of CHANGES) this.room.off(e, this.changed);
  }

  /** Look at the room again after this turn. */
  readonly changed = (): void => {
    if (this.queued || this.disposed) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (this.disposed) return;
      const next = keep(this.snapshot, this.build());
      if (next === this.snapshot) return;
      this.snapshot = next;
      for (const l of [...this.listeners]) l();
    });
  };

  /**
   * Run an operation on one source, after the one that is running. The same
   * operation (`key`) asked for again while it runs is the same promise: a
   * double click does not start two cameras. Its failure is kept as the
   * source's `error` until the next operation.
   */
  control<T>(source: TrackSource, key: string, op: () => Promise<T>): Promise<T> {
    const before = this.running.get(source);
    if (before?.key === key) return before.done as Promise<T>;
    this.setControl(source, { pending: true, error: undefined });
    const done = (async () => {
      if (before) await before.done.catch(() => undefined);
      return op();
    })();
    const entry = { key, done };
    this.running.set(source, entry);
    const finish = (error: Error | undefined): void => {
      if (this.running.get(source) !== entry) return;
      this.running.delete(source);
      this.setControl(source, { pending: false, error });
    };
    // This also marks a failure as handled: a caller need not catch it.
    done.then(
      () => finish(undefined),
      (e: unknown) => finish(e instanceof Error ? e : new Error(String(e))),
    );
    return done;
  }

  private setControl(source: TrackSource, next: ControlState): void {
    this.controls[source] = next;
    this.changed();
  }

  private readonly onModeration = (e: ModerationEvent): void => {
    if (e.state === 'flagged') this.flags.set(e.publication.sid, { category: e.category, action: e.action });
    else this.flags.delete(e.publication.sid);
  };

  private readonly onTrackEnded = (e: TrackEndedEvent): void => {
    if (e.error) this.setControl(e.publication.source, { pending: this.controls[e.publication.source].pending, error: e.error });
  };

  private build(): RoomSnapshot {
    const { room, snapshot: prev } = this;
    const local = this.participant(room.localParticipant, prev.local);
    const before = new Map(prev.remotes.map((p) => [p.identity, p]));
    const remotes = keepList(
      prev.remotes,
      [...room.remoteParticipants.values()].map((p) => this.participant(p, before.get(p.identity))),
    );
    return {
      local,
      remotes,
      all: keepList(prev.all, [local, ...remotes]),
      moderation: room.moderationStatus,
      videoModerated: room.localParticipant.videoModerated,
      unmoderatedReason: room.localParticipant.unmoderatedReason,
      playbackBlocked: room.playbackBlockedElements.length > 0,
      controls: keep(prev.controls, { ...this.controls }),
    };
  }

  private participant(p: LocalParticipant | RemoteParticipant, prev: ParticipantState | undefined): ParticipantState {
    const before = new Map(prev?.tracks.map((t) => [t.sid, t]));
    const tracks = keepList(
      prev?.tracks ?? [],
      [...p.publications.values()].map((pub) => this.track(pub, p.isLocal, before.get(pub.sid))),
    );
    const find = (source: TrackSource): TrackState | undefined => tracks.find((t) => t.source === source);
    return keep(prev, {
      sid: p.sid,
      identity: p.identity,
      name: p.name,
      metadata: p.metadata,
      isLocal: p.isLocal,
      connectionQuality: p.connectionQuality,
      tracks,
      camera: find('camera'),
      microphone: find('microphone'),
      screen: find('screen'),
      participant: p,
    });
  }

  private track(pub: LocalTrackPublication | RemoteTrackPublication, isLocal: boolean, prev: TrackState | undefined): TrackState {
    const remote = isLocal ? undefined : (pub as RemoteTrackPublication);
    return keep(prev, {
      sid: pub.sid,
      kind: pub.kind,
      source: pub.source,
      isLocal,
      muted: pub.muted,
      // Read loosely: @purpleume/rtc 0.1.0-beta.2 and earlier do not have it.
      mutedByServer: isLocal && (pub as { mutedByServer?: boolean }).mutedByServer === true,
      paused: remote?.paused ?? false,
      subscribed: remote?.subscribed ?? true,
      moderation: pub.moderation,
      // Read loosely: @purpleume/rtc 0.1.0-beta.2 and earlier do not have it.
      moderationPause: (pub as { moderationPause?: TrackModerationPause | undefined }).moderationPause,
      flag: pub.moderation === 'flagged' ? this.flags.get(pub.sid) : undefined,
      track: pub.track,
      publication: pub,
    });
  }
}
