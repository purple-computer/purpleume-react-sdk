import type { Track } from '@purpleume/rtc';
import { forwardRef, useCallback, useRef, type AudioHTMLAttributes, type CSSProperties, type ForwardedRef, type ReactElement, type VideoHTMLAttributes } from 'react';
import { useTracks } from './hooks.js';
import { useIsomorphicLayoutEffect } from './layout.js';
import type { TrackState } from './types.js';

// The SDK sets these on the element.
type Managed = 'src' | 'srcObject' | 'autoPlay' | 'playsInline' | 'muted' | 'children';

/** Props of {@link VideoTrack}: those of `<video>`, and the track. */
export interface VideoTrackProps extends Omit<VideoHTMLAttributes<HTMLVideoElement>, Managed | 'style'> {
  /** From `useTracks`, `useCamera`, ... Nothing is shown while it has no `track`. */
  track: TrackState | undefined;
  /** Mirror the picture. Default: your own camera, unless it is the back camera. */
  mirror?: boolean;
  /**
   * `filter` is not available: moderation blurs and blacks out the video with
   * it, and the element's own filter would take the cover away. Filter an
   * element around it instead.
   */
  style?: Omit<CSSProperties, 'filter' | 'WebkitFilter'>;
}

/** Props of {@link AudioTrack}: those of `<audio>`, and the track. */
export interface AudioTrackProps extends Omit<AudioHTMLAttributes<HTMLAudioElement>, Managed> {
  track: TrackState | undefined;
  /** 0 to 1. Default 1. iOS ignores it. */
  volume?: number;
  /** Do not play it here; everyone else still hears it. Default `false`. */
  silent?: boolean;
  /** Speaker to play on (a `deviceId` of `useMediaDevices('audiooutput')`), where the browser can choose. */
  outputDeviceId?: string;
}

function useAttached<E extends HTMLMediaElement>(track: Track | undefined, forwarded: ForwardedRef<E>): { ref: (el: E | null) => void; element: { current: E | null } } {
  const element = useRef<E | null>(null);
  const ref = useCallback(
    (el: E | null) => {
      element.current = el;
      if (typeof forwarded === 'function') forwarded(el);
      else if (forwarded) forwarded.current = el;
    },
    [forwarded],
  );
  // Before the browser paints: a flagged track is never shown uncovered.
  useIsomorphicLayoutEffect(() => {
    const el = element.current;
    if (!track || !el) return undefined;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return { ref, element };
}

function mirrored(track: TrackState | undefined): boolean {
  if (!track?.isLocal || track.source !== 'camera') return false;
  try {
    return track.track?.mediaStreamTrack.getSettings().facingMode !== 'environment';
  } catch {
    return true;
  }
}

/** Shows a video track, with the cover moderation asks for. */
export const VideoTrack = forwardRef<HTMLVideoElement, VideoTrackProps>(function VideoTrack(props, forwarded): ReactElement {
  const { track, mirror, style, ...rest } = props;
  const { ref } = useAttached(track?.track, forwarded);
  const { filter: _f, WebkitFilter: _w, ...safe } = (style ?? {}) as CSSProperties;
  if ((mirror ?? mirrored(track)) && safe.transform === undefined) safe.transform = 'scaleX(-1)';
  return <video {...rest} ref={ref} style={safe} autoPlay playsInline muted />;
});

/** Plays one audio track. {@link RoomAudio} plays them all. */
export const AudioTrack = forwardRef<HTMLAudioElement, AudioTrackProps>(function AudioTrack(props, forwarded): ReactElement {
  const { track, volume = 1, silent = false, outputDeviceId, ...rest } = props;
  const { ref, element } = useAttached(track?.track, forwarded);
  const playing = track?.track;
  const isLocal = track?.isLocal ?? false;

  useIsomorphicLayoutEffect(() => {
    const el = element.current;
    if (!el) return;
    el.volume = Math.min(1, Math.max(0, volume));
    // Your own voice would echo.
    el.muted = silent || isLocal;
  }, [playing, volume, silent, isLocal, element]);

  useIsomorphicLayoutEffect(() => {
    const el = element.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (outputDeviceId === undefined || typeof el?.setSinkId !== 'function') return;
    // The speaker is gone or not allowed: it goes on playing on the current one.
    el.setSinkId(outputDeviceId).catch(() => undefined);
  }, [outputDeviceId, element]);

  return <audio {...rest} ref={ref} />;
});

/** Props of {@link RoomAudio}. */
export type RoomAudioProps = Pick<AudioTrackProps, 'volume' | 'silent' | 'outputDeviceId'>;

const MICROPHONES = { sources: ['microphone'], remoteOnly: true } as const;

/** Plays everyone else. Put it once anywhere inside the provider; it shows nothing. */
export function RoomAudio(props: RoomAudioProps): ReactElement {
  return (
    <>
      {useTracks(MICROPHONES).map(({ track }) => (
        <AudioTrack key={track.sid} track={track} {...props} />
      ))}
    </>
  );
}
