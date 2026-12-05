/**
 * `@purpleume/react`: React hooks and components on top of `@purpleume/rtc`.
 *
 * @packageDocumentation
 */
export { RoomProvider, type RoomProviderProps } from './RoomProvider.js';
export {
  useLocalParticipant,
  useMediaDevices,
  useModeration,
  useParticipants,
  usePlaybackBlocked,
  useRemoteParticipants,
  useRoom,
  useRoomEvent,
  useRoomStats,
  useTracks,
  type UseMediaDevicesResult,
  type UseModerationResult,
  type UsePlaybackBlockedResult,
  type UseRoomResult,
  type UseTracksOptions,
} from './hooks.js';
export { useCamera, useMicrophone, useScreenShare, type UseCaptureResult, type UsePublishResult } from './publish.js';
export { AudioTrack, RoomAudio, VideoTrack, type AudioTrackProps, type RoomAudioProps, type VideoTrackProps } from './tracks.js';
export type { ConnectionState, ParticipantState, TrackReference, TrackState } from './types.js';
