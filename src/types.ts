import type {
  ConnectionQuality,
  LocalParticipant,
  LocalTrackPublication,
  ModerationAction,
  ModerationCategory,
  RemoteParticipant,
  RemoteTrackPublication,
  RoomState,
  Track,
  TrackKind,
  TrackModerationState,
  TrackSource,
} from '@purpleume/rtc';

/** Where the provider is: `idle` until the first join, then the room's own states. */
export type ConnectionState = 'idle' | RoomState;

/**
 * One published track as it was at one moment. The objects of `@purpleume/rtc`
 * change in place; this one never does, and a changed track is a new object,
 * so it works with `memo` and dependency lists.
 */
export interface TrackState {
  /** Server-assigned track id. Use it as the React `key`. */
  readonly sid: string;
  readonly kind: TrackKind;
  readonly source: TrackSource;
  /** True for a track of the local participant. */
  readonly isLocal: boolean;
  readonly muted: boolean;
  /** The connection cannot carry this video right now. Always false for your own tracks. */
  readonly paused: boolean;
  /** Subscribed, or being subscribed. Always true for your own tracks. */
  readonly subscribed: boolean;
  readonly moderation: TrackModerationState;
  /** What the track was flagged for, while it is `flagged` and the verdict came after you joined. */
  readonly flag: { readonly category: ModerationCategory; readonly action: ModerationAction } | undefined;
  /** What to show or play; `undefined` until a remote track is subscribed. */
  readonly track: Track | undefined;
  /** The object of `@purpleume/rtc`, for its methods (`setQuality`, `subscribe`, ...). */
  readonly publication: LocalTrackPublication | RemoteTrackPublication;
}

/** One participant as they were at one moment (see {@link TrackState}). */
export interface ParticipantState {
  /** Changes when a reconnect could not resume; `identity` does not. */
  readonly sid: string;
  /** Your id for the participant. Unique in the room: use it as the React `key`. */
  readonly identity: string;
  readonly name: string | undefined;
  readonly metadata: string | undefined;
  readonly isLocal: boolean;
  readonly connectionQuality: ConnectionQuality;
  /** Every published track, in the order they appeared. */
  readonly tracks: readonly TrackState[];
  readonly camera: TrackState | undefined;
  readonly microphone: TrackState | undefined;
  readonly screen: TrackState | undefined;
  /** The object of `@purpleume/rtc`. */
  readonly participant: LocalParticipant | RemoteParticipant;
}

/** A track together with whose it is, from `useTracks`. */
export interface TrackReference {
  readonly participant: ParticipantState;
  readonly track: TrackState;
}
