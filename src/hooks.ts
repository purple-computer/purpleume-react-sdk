import type {
  DisconnectReason,
  MessagesState,
  ModerationStatusEvent,
  Room,
  RoomEventListener,
  RoomEventName,
  RoomMessageEvent,
  RoomStats,
  SendMessageOptions,
  SentMessage,
  TrackSource,
} from '@purpleume/rtc';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useIsomorphicLayoutEffect } from './layout.js';
import { useOptionalSession, useSession } from './RoomProvider.js';
import type { Session } from './session.js';
import { EMPTY, type RoomSnapshot, type RoomStore } from './store.js';
import type { ConnectionState, ParticipantState, TrackReference, TrackState } from './types.js';

const nothing = (): void => undefined;
const never = (): (() => void) => nothing;

/** @internal The store of the current room. */
export function useStore(session: Session | undefined): RoomStore | undefined {
  const get = (): RoomStore | undefined => session?.getSnapshot().store;
  return useSyncExternalStore(session ? session.subscribe : never, get, get);
}

/** @internal One value of the current room's snapshot. `select` must return a value that only changes when it differs. */
export function useSnapshot<T>(session: Session | undefined, select: (s: RoomSnapshot) => T): T {
  const store = useStore(session);
  const get = (): T => select(store ? store.getSnapshot() : EMPTY);
  return useSyncExternalStore(store ? store.subscribe : never, get, get);
}

/** Result of {@link useRoom}. */
export interface UseRoomResult {
  /** The room of `@purpleume/rtc`, from joining until it ends. */
  readonly room: Room | undefined;
  readonly state: ConnectionState;
  /** Why joining failed, or the error the room ended with. Usually a `PurpleumeError`: see its `code`. */
  readonly error: Error | undefined;
  /** Why the room ended. `undefined` when it never began. */
  readonly disconnectReason: DisconnectReason | undefined;
  /**
   * Join, or join again after the room has ended. Resolves once joined, or
   * when `disconnect()` came first; rejects when joining failed.
   */
  readonly connect: () => Promise<void>;
  /** Leave, or stop joining. */
  readonly disconnect: () => Promise<void>;
}

/** The connection: its state, and how to join and leave. */
export function useRoom(): UseRoomResult {
  const session = useSession('useRoom');
  const { state, store, error, disconnectReason } = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const connect = useCallback(() => session.join(), [session]);
  const disconnect = useCallback(() => session.leave(), [session]);
  const room = store?.room;
  return useMemo(
    () => ({ room, state, error, disconnectReason, connect, disconnect }),
    [room, state, error, disconnectReason, connect, disconnect],
  );
}

/** Everyone in the room, you first. */
export function useParticipants(): readonly ParticipantState[] {
  return useSnapshot(useSession('useParticipants'), (s) => s.all);
}

/** Everyone except you. */
export function useRemoteParticipants(): readonly ParticipantState[] {
  return useSnapshot(useSession('useRemoteParticipants'), (s) => s.remotes);
}

/** You; `undefined` while not in a room. */
export function useLocalParticipant(): ParticipantState | undefined {
  return useSnapshot(useSession('useLocalParticipant'), (s) => s.local);
}

/** Options of {@link useTracks}. */
export interface UseTracksOptions {
  /** Only these sources. Default: all. */
  sources?: readonly TrackSource[];
  /** Leave out your own tracks. Default `false`. */
  remoteOnly?: boolean;
}

// One reference per track state, so that a tile wrapped in memo is not drawn again for nothing.
const references = new WeakMap<TrackState, TrackReference>();
function reference(participant: ParticipantState, track: TrackState): TrackReference {
  const known = references.get(track);
  if (known?.participant === participant) return known;
  const made = { participant, track };
  references.set(track, made);
  return made;
}

/** The published tracks with their participants: one entry per tile of a grid. */
export function useTracks(options: UseTracksOptions = {}): readonly TrackReference[] {
  const { sources, remoteOnly = false } = options;
  const participants = useSnapshot(useSession('useTracks'), (s) => (remoteOnly ? s.remotes : s.all));
  const wanted = sources ? sources.join() : undefined;
  return useMemo(() => {
    const only = wanted === undefined ? undefined : wanted.split(',');
    return participants.flatMap((p) => p.tracks.filter((t) => !only || only.includes(t.source)).map((t) => reference(p, t)));
  }, [participants, wanted]);
}

/** Result of {@link useModeration}. */
export interface UseModerationResult {
  /** Whether moderation is available for the room, and what happens meanwhile. `undefined` while not in a room. */
  readonly status: ModerationStatusEvent | undefined;
  /** Your video is being analysed. */
  readonly videoModerated: boolean;
  /** Why it is not, when your project asked for it. */
  readonly unmoderatedReason: string | undefined;
}

/** Moderation of the room. The state of each track is in `TrackState.moderation` and `flag`. */
export function useModeration(): UseModerationResult {
  const session = useSession('useModeration');
  const status = useSnapshot(session, (s) => s.moderation);
  const videoModerated = useSnapshot(session, (s) => s.videoModerated);
  const unmoderatedReason = useSnapshot(session, (s) => s.unmoderatedReason);
  return useMemo(() => ({ status, videoModerated, unmoderatedReason }), [status, videoModerated, unmoderatedReason]);
}

/** Result of {@link usePlaybackBlocked}. */
export interface UsePlaybackBlockedResult {
  /** The browser refuses to play something until the user has interacted with the page. */
  readonly blocked: boolean;
  /** Start playing. Call it directly in a click or tap handler. */
  readonly resume: () => Promise<void>;
}

/** The browser's autoplay policy: show a button while `blocked`. */
export function usePlaybackBlocked(): UsePlaybackBlockedResult {
  const session = useSession('usePlaybackBlocked');
  const store = useStore(session);
  const blocked = useSnapshot(session, (s) => s.playbackBlocked);
  const resume = useCallback(async () => {
    if (!store) return;
    // No await before this call: it counts as the user's gesture only now.
    await store.room.resumePlayback();
    store.changed();
  }, [store]);
  return useMemo(() => ({ blocked, resume }), [blocked, resume]);
}

/**
 * Listen to an event of the room (and of the next one, after joining again).
 * `handler` may be a new function on every render.
 */
export function useRoomEvent<E extends RoomEventName>(event: E, handler: RoomEventListener<E>): void {
  const session = useSession('useRoomEvent');
  const latest = useRef(handler);
  useIsomorphicLayoutEffect(() => {
    latest.current = handler;
  });
  // A layout effect, so that it is there before the provider's effect joins.
  useIsomorphicLayoutEffect(() => session.on(event, (e) => latest.current(e)), [session, event]);
}

/** Options of {@link useMessages}. */
export interface UseMessagesOptions {
  /** How many messages to keep; the oldest go first. Default 200. */
  limit?: number;
}

/** One entry of {@link UseMessagesResult.messages}. */
export interface ReceivedMessage extends RoomMessageEvent {
  /** Different for every message: use it as `key`. */
  readonly id: number;
  /** You sent it, with `send` of this hook. */
  readonly isLocal: boolean;
}

/** Result of {@link useMessages}. */
export interface UseMessagesResult {
  /** What arrived while this component was mounted, and what `send` has sent, oldest first. Empty again in the next room. */
  readonly messages: readonly ReceivedMessage[];
  /** `open` while messages can be sent. Needs `options={{ messages: true }}` on the provider. */
  readonly state: MessagesState;
  /** Messages are open and your token lets you send. */
  readonly canSend: boolean;
  /** Send to everyone else, or to the identities in `to`. The topic is the hook's. Rejects when it was not sent. */
  readonly send: (payload: string, options?: Pick<SendMessageOptions, 'to'>) => Promise<SentMessage>;
}

interface MessageLog {
  readonly room: Room | undefined;
  readonly topic: string | undefined;
  readonly list: readonly ReceivedMessage[];
}

const NO_MESSAGES: readonly ReceivedMessage[] = [];
let nextMessageId = 1;

/**
 * The messages of the room: all of them, or those with one topic. Messages are
 * not stored, so it starts empty.
 */
export function useMessages(topic?: string, options: UseMessagesOptions = {}): UseMessagesResult {
  const session = useSession('useMessages');
  const { limit = 200 } = options;
  const room = useStore(session)?.room;
  const keep = useRef(limit);
  useIsomorphicLayoutEffect(() => {
    keep.current = limit;
  });

  const getState = (): MessagesState => session.getSnapshot().store?.room.messagesState ?? 'off';
  const subscribe = useCallback(
    (changed: () => void) => {
      const offSession = session.subscribe(changed);
      const offEvent = session.on('messagesState', changed);
      return () => {
        offSession();
        offEvent();
      };
    },
    [session],
  );
  const state = useSyncExternalStore(subscribe, getState, getState);

  const [log, setLog] = useState<MessageLog>({ room: undefined, topic: undefined, list: NO_MESSAGES });
  const add = useCallback((from: Room, forTopic: string | undefined, message: Omit<ReceivedMessage, 'id'>) => {
    const entry = { ...message, id: nextMessageId++ };
    setLog((l) => {
      const before = l.room === from && l.topic === forTopic ? l.list : NO_MESSAGES;
      return { room: from, topic: forTopic, list: [...before, entry].slice(-Math.max(1, keep.current)) };
    });
  }, []);

  // A layout effect, as in useRoomEvent.
  useIsomorphicLayoutEffect(
    () =>
      session.on('message', (m) => {
        const now = session.getSnapshot().store?.room;
        if (now && (topic === undefined || m.topic === topic)) add(now, topic, { ...m, isLocal: false });
      }),
    [session, topic, add],
  );

  const send = useCallback(
    async (payload: string, { to }: Pick<SendMessageOptions, 'to'> = {}): Promise<SentMessage> => {
      const now = session.getSnapshot().store?.room;
      if (!now) throw new Error('not in a room');
      const about = topic === undefined ? {} : { topic };
      const sent = await now.sendMessage(payload, { ...about, ...(to === undefined ? {} : { to }) });
      const { sid, identity } = now.localParticipant;
      add(now, topic, { payload, ...about, from: { sid, identity }, sentAt: Date.now(), isLocal: true });
      return sent;
    },
    [session, topic, add],
  );

  const messages = room !== undefined && log.room === room && log.topic === topic ? log.list : NO_MESSAGES;
  const canSend = state === 'open' && room?.localParticipant.permissions.canSendMessages !== false;
  return useMemo(() => ({ messages, state, canSend, send }), [messages, state, canSend, send]);
}

/** A summary of the connection, taken every `intervalMs` (default 2000) while connected. */
export function useRoomStats(intervalMs = 2000): RoomStats | undefined {
  const { room, state } = useRoom();
  const [stats, setStats] = useState<RoomStats>();
  const active = state === 'connected' ? room : undefined;
  useEffect(() => {
    if (!active) return undefined;
    let on = true;
    const take = (): void => {
      active.getStats().then(
        (s) => {
          if (on) setStats(s);
        },
        // Not connected for a moment: the last summary stays.
        nothing,
      );
    };
    take();
    const timer = setInterval(take, intervalMs);
    return () => {
      on = false;
      clearInterval(timer);
    };
  }, [active, intervalMs]);
  return room ? stats : undefined;
}

/** Result of {@link useMediaDevices}. */
export interface UseMediaDevicesResult {
  /** Labels are empty until the user has allowed a camera or microphone. */
  readonly devices: readonly MediaDeviceInfo[];
  readonly error: Error | undefined;
  readonly refresh: () => void;
}

/**
 * The cameras, microphones or speakers, kept up to date. Works inside and
 * outside {@link RoomProvider}: outside one it serves a device picker before
 * joining. Browsers give the devices' ids and labels only after the page has
 * been allowed to use the camera or microphone: call `refresh` after asking
 * (for example after a `getUserMedia` preview).
 */
export function useMediaDevices(kind: MediaDeviceKind): UseMediaDevicesResult {
  const session = useOptionalSession();
  const [state, setState] = useState<{ devices: readonly MediaDeviceInfo[]; error: Error | undefined }>({ devices: [], error: undefined });
  const [round, setRound] = useState(0);
  const refresh = useCallback(() => setRound((n) => n + 1), []);
  // Publishing has asked for permission: the labels are there now.
  const published = useSnapshot(session, (s) => `${s.local?.camera?.sid ?? ''} ${s.local?.microphone?.sid ?? ''}`);

  useEffect(() => {
    // Missing on pages that are not served over HTTPS.
    const media = navigator.mediaDevices as MediaDevices | undefined;
    if (!media) {
      setState({ devices: [], error: new Error('this page has no access to media devices (it needs HTTPS)') });
      return undefined;
    }
    let on = true;
    media.enumerateDevices().then(
      (all) => {
        // Without permission browsers list one device without an id per kind.
        if (on) setState({ devices: all.filter((d) => d.kind === kind && d.deviceId !== ''), error: undefined });
      },
      (e: unknown) => {
        if (on) setState({ devices: [], error: e instanceof Error ? e : new Error(String(e)) });
      },
    );
    media.addEventListener('devicechange', refresh);
    return () => {
      on = false;
      media.removeEventListener('devicechange', refresh);
    };
  }, [kind, round, published, refresh]);

  return useMemo(() => ({ ...state, refresh }), [state, refresh]);
}
