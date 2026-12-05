// @vitest-environment node
// Rendering on a server (Next.js, Remix): nothing of a browser is there.
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { RoomAudio, RoomProvider, useCamera, useMediaDevices, useParticipants, useRoom, useRoomEvent, useRoomStats, VideoTrack } from '../src/index.js';

it('renders on a server and does not join', () => {
  const getToken = vi.fn(() => 'token');
  const complaints = vi.spyOn(console, 'error');
  const Page = () => {
    const { state } = useRoom();
    const camera = useCamera();
    useRoomEvent('disconnected', () => undefined);
    return (
      <p>
        {state} {useParticipants().length} {useMediaDevices('videoinput').devices.length} {String(useRoomStats())}
        <VideoTrack track={camera.track} style={{ width: 10 }} />
      </p>
    );
  };
  const html = renderToString(
    <RoomProvider getToken={getToken}>
      <Page />
      <RoomAudio />
    </RoomProvider>,
  );
  expect(html).toContain('idle');
  expect(html).toContain('<video');
  expect(getToken).not.toHaveBeenCalled();
  expect(complaints).not.toHaveBeenCalled();
});
