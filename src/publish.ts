import type {
  CameraOptions,
  LocalParticipant,
  LocalTrackPublication,
  MicrophoneOptions,
  ScreenOptions,
  TrackSource,
} from '@purpleume/rtc';
import { useCallback, useMemo, useRef } from 'react';
import { useSnapshot, useStore } from './hooks.js';
import { useIsomorphicLayoutEffect } from './layout.js';
import { useSession } from './RoomProvider.js';
import type { TrackState } from './types.js';

/** What {@link useCamera}, {@link useMicrophone} and {@link useScreenShare} have in common. */
export interface UsePublishResult<Options> {
  /** Your track of this source, while published. */
  readonly track: TrackState | undefined;
  /** Published and not muted: what a button should show. */
  readonly enabled: boolean;
  /** An operation is running. */
  readonly pending: boolean;
  /** Why the last operation failed, until the next one. Usually a `PurpleumeError`, for example `device_permission_denied`. */
  readonly error: Error | undefined;
  /**
   * Capture and publish. Already published: without `options` nothing
   * happens, with `options` the capture is replaced (another device). Rejects
   * on failure, which is also in `error`.
   */
  readonly start: (options?: Options) => Promise<LocalTrackPublication>;
  /** Stop publishing. The browser's recording indicator goes off. */
  readonly stop: () => Promise<void>;
  /** Turn it on or off: see the hook for how. */
  readonly toggle: () => Promise<void>;
}

/** Result of {@link useCamera} and {@link useMicrophone}. */
export interface UseCaptureResult<Options> extends UsePublishResult<Options> {
  readonly muted: boolean;
  /**
   * The server muted the track (for example a host): `muted` is true and only
   * the server can unmute it. Show it, for example "Muted by the host".
   * `setMuted(true)` still works and keeps the track muted after the server
   * lifts its mute; `setMuted(false)` rejects with code `forbidden`.
   */
  readonly mutedByServer: boolean;
  /** Keep the track published but send nothing. The recording indicator stays on. */
  readonly setMuted: (muted: boolean) => Promise<void>;
}

type Publish<Options> = (local: LocalParticipant, options: Options | undefined) => Promise<LocalTrackPublication>;

function usePublish<Options>(
  hook: string,
  source: TrackSource,
  publish: Publish<Options>,
  defaults: Options | undefined,
  mutes: boolean,
): UseCaptureResult<Options> {
  const session = useSession(hook);
  const store = useStore(session);
  const track = useSnapshot(session, (s) => s.local?.[source]);
  const { pending, error } = useSnapshot(session, (s) => s.controls[source]);
  const options = useRef(defaults);
  useIsomorphicLayoutEffect(() => {
    options.current = defaults;
  });

  const run = useCallback(
    <T>(key: string, op: (local: LocalParticipant) => Promise<T>): Promise<T> => {
      if (!store) return Promise.reject(new Error(`${hook}: not in a room`));
      return store.control(source, key, () => op(store.room.localParticipant));
    },
    [store, hook, source],
  );

  const begin = useCallback((local: LocalParticipant, given?: Options) => publish(local, given ?? options.current), [publish]);

  const start = useCallback(
    (given?: Options) =>
      run(`start ${JSON.stringify(given ?? null)}`, async (local) => {
        const now = local.getPublication(source);
        if (now && given === undefined) return now;
        if (now) await local.unpublish(source);
        return begin(local, given);
      }),
    [run, begin, source],
  );
  const stop = useCallback(() => run('stop', (local) => local.unpublish(source)), [run, source]);
  const setMuted = useCallback((muted: boolean) => run(`mute ${muted}`, (local) => local.setMuted(source, muted)), [run, source]);
  const toggle = useCallback(
    () =>
      run('toggle', async (local) => {
        const now = local.getPublication(source);
        if (!now) await begin(local);
        // Your own mute, not the server's: while the server mutes the track,
        // toggling says whether it stays muted once the server lifts its mute.
        // (@purpleume/rtc 0.1.0-beta.2 and earlier have no `mutedByPublisher`: `muted` then.)
        else if (mutes) await local.setMuted(source, !((now as { mutedByPublisher?: boolean }).mutedByPublisher ?? now.muted));
        else await local.unpublish(source);
      }),
    [run, begin, source, mutes],
  );

  const muted = track?.muted ?? false;
  const mutedByServer = track?.mutedByServer ?? false;
  const enabled = track !== undefined && !muted;
  return useMemo(
    () => ({ track, enabled, muted, mutedByServer, pending, error, start, stop, toggle, setMuted }),
    [track, enabled, muted, mutedByServer, pending, error, start, stop, toggle, setMuted],
  );
}

const publishCamera: Publish<CameraOptions> = (local, o) => local.publishCamera(o);
const publishMicrophone: Publish<MicrophoneOptions> = (local, o) => local.publishMicrophone(o);
const publishScreen: Publish<ScreenOptions> = (local, o) => local.publishScreen(o);

/**
 * Your camera. `toggle()` publishes and unpublishes it, so that the camera's
 * light goes off. `defaults` apply when `start` or `toggle` gets no options.
 */
export function useCamera(defaults?: CameraOptions): UseCaptureResult<CameraOptions> {
  return usePublish('useCamera', 'camera', publishCamera, defaults, false);
}

/** Your microphone. `toggle()` publishes it the first time and then mutes and unmutes it, which is immediate. */
export function useMicrophone(defaults?: MicrophoneOptions): UseCaptureResult<MicrophoneOptions> {
  return usePublish('useMicrophone', 'microphone', publishMicrophone, defaults, true);
}

/**
 * Your screen share. Call `start()` or `toggle()` in a click handler: the
 * browser opens its picker only then. Closing the picker rejects with code
 * `device_permission_denied`.
 */
export function useScreenShare(defaults?: ScreenOptions): UsePublishResult<ScreenOptions> {
  return usePublish('useScreenShare', 'screen', publishScreen, defaults, false);
}
