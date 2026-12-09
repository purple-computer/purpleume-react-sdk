# @purpleume/react

React hooks and components for [purpleUMe](https://purpleume.com) real-time video rooms with built-in
video moderation, on top of the [Web SDK](https://github.com/purple-computer/purpleume-js-sdk)
`@purpleume/rtc`. It brings no design of its own: you draw the call, it keeps React in step with the room.

React 18.2 or later. ESM, CommonJS and TypeScript declarations; works with server-side rendering and
the Next.js App Router.

> Status: beta. The API can change between beta versions.

## Install

```sh
npm install @purpleume/react @purpleume/rtc
```

## Quickstart

Your server mints a connection token with your API key ([server SDKs](https://purpleume.com/docs/server-sdks/));
the API key never reaches the browser.

```tsx
import { RoomAudio, RoomProvider, useCamera, useMicrophone, useParticipants, useRoom, VideoTrack } from '@purpleume/react';

async function getToken() {
  const res = await fetch('/api/rtc-token?room=lobby');
  if (!res.ok) throw new Error('no token');
  return (await res.json()).token;
}

export function App() {
  return (
    <RoomProvider getToken={getToken}>
      <Call />
      <RoomAudio />
    </RoomProvider>
  );
}

function Call() {
  const { state, error, disconnect } = useRoom();
  const participants = useParticipants();
  const camera = useCamera();
  const microphone = useMicrophone();

  if (error) return <p>Could not join: {error.message}</p>;
  if (state !== 'connected' && state !== 'reconnecting') return <p>{state}</p>;
  return (
    <>
      {participants.map((p) => (
        <figure key={p.identity}>
          <VideoTrack track={p.camera} />
          <figcaption>{p.name ?? p.identity}</figcaption>
        </figure>
      ))}
      <button disabled={camera.pending} onClick={() => camera.toggle()}>
        {camera.enabled ? 'Stop camera' : 'Start camera'}
      </button>
      <button disabled={microphone.pending} onClick={() => microphone.toggle()}>
        {microphone.enabled ? 'Mute' : 'Unmute'}
      </button>
      <button onClick={() => disconnect()}>Leave</button>
    </>
  );
}
```

[`example/`](example) is a complete page with screen share, device choice and moderation notes.

## Joining and leaving

`RoomProvider` joins when it is mounted and leaves when it is unmounted, once, under `StrictMode` too.

| Prop | |
| --- | --- |
| `getToken` | Returns a connection token, or a promise of one. Called to join, and again when a reconnect needs a fresh token: return one for the same room and identity. A new function on every render is fine |
| `connect` | Default `true`. With `false` nothing happens until `useRoom().connect()` |
| `options` | Options of `Room.connect` (`adaptiveStream`, `autoSubscribe`, `reconnect`, `moderation`, ...), read when joining |
| `onError` | Joining failed |
| `onDisconnected` | `(reason, error)`: the room ended. Not called on unmount |

To switch rooms, give the provider another `key`:

```tsx
<RoomProvider key={room} getToken={() => fetchToken(room)}>
```

`useRoom()` returns `room` (the `Room` of `@purpleume/rtc`, for everything the hooks do not cover), `state`
(`idle`, `connecting`, `connected`, `reconnecting`, `disconnected`), `error`, `disconnectReason`, `connect()` and
`disconnect()`. Errors of the SDK are `PurpleumeError`: branch on `code`.

## Participants and tracks

| Hook | Returns |
| --- | --- |
| `useParticipants()` | Everyone, you first |
| `useRemoteParticipants()` | Everyone else |
| `useLocalParticipant()` | You, or `undefined` while not in a room |
| `useTracks({ sources, remoteOnly })` | `{ participant, track }` for every published track: one entry per tile |

The objects of `@purpleume/rtc` change in place, which React does not see. These hooks return immutable
`ParticipantState` and `TrackState` objects instead: a changed participant is a new object, everyone else
keeps theirs, so a tile wrapped in `memo` is drawn again only when it has to be. The SDK's own objects are
in `participant` and `publication`:

```tsx
(track.publication as RemoteTrackPublication).setQuality('low');
```

Use `identity` (not `sid`) as the `key` of a participant: after a long outage the same person has a new `sid`.

## Camera, microphone, screen

`useCamera(defaults)`, `useMicrophone(defaults)` and `useScreenShare(defaults)` return `track`, `enabled`, `pending`,
`error`, `start(options)`, `stop()` and `toggle()`; the first two also `muted`, `mutedByServer` and `setMuted(muted)`.

- The camera's `toggle()` publishes and unpublishes, so the camera light goes off. The microphone's publishes it the
  first time and then mutes and unmutes, which is immediate.
- `mutedByServer`: the server muted the track (for example a host) and only the server can unmute it; show it. The
  microphone's `toggle()` then sets your own mute, which keeps the track muted after the server lifts its mute.
- `start({ deviceId })` while published replaces the device. `useMediaDevices('videoinput')` lists them, also outside
  `<RoomProvider>` for a device picker before joining (call its `refresh` once the page may use the camera).
- Components share one state: two buttons with `useCamera()` agree, and a double click starts one camera.
- A failure is in `error` until the next operation, and also rejects the promise, which you need not catch.
- Call the screen share's `start()` or `toggle()` in a click handler; the browser opens its picker only then.

## Video, audio and moderation

`VideoTrack` takes the props of `<video>` plus `track` and `mirror` (default: your own front camera). `RoomAudio` plays
everyone else; put it once anywhere in the provider. Both take a `TrackState`, not a `Track`.

When moderation flags a video, `VideoTrack` is blurred or black until the flag clears, your own preview included.
The SDK does that with the element's CSS `filter`, so `style.filter` is not available on `VideoTrack`, and a stylesheet
must not set `filter` on the element with `!important`. Put a filter on an element around it.

`TrackState.moderation` says `clear`, `flagged`, `unavailable`, `off` or `paused`, and `flag` what for. `useModeration()` says
whether moderation is available at all.

`paused` means the account's moderation is paused (the Free plan's monthly moderation minutes or its free allowance are
used up, or the sign-up is under review): no video is analysed (with fail mode `open` it keeps flowing, with `closed` the
server holds it back), and `VideoTrack` shows no blur or cover. `TrackState.moderationPause` holds `{ reason, resumesAt }` (`reason` is `'quota'` or `'review'`; `resumesAt` a
`Date` when known). What to do with video that is not analysed is your choice: hold it back from public view or show a
notice. `useRoomEvent('moderation', ...)` also receives `state: 'paused'` and `'resumed'`.

Browsers may refuse to play sound before the user has interacted with the page:

```tsx
const { blocked, resume } = usePlaybackBlocked();
return blocked ? <button onClick={() => resume()}>Turn on the sound</button> : null;
```

## Events and statistics

`useRoomEvent('moderation', (e) => ...)` listens to any [room event](https://purpleume.com/docs/web-sdk/) without missing the
first ones after joining. `useRoomStats(intervalMs)` returns round-trip time, loss and bitrates.

## Messages

Small text messages between the people in the room: chat, a raised hand, live transcription.

```tsx
<RoomProvider getToken={getToken} options={{ messages: true }}>
  <Chat />
</RoomProvider>;

function Chat() {
  const { messages, send, canSend } = useMessages('chat');
  return (
    <>
      <ul>{messages.map((m) => <li key={m.id}>{m.from?.identity}: {m.payload}</li>)}</ul>
      <button disabled={!canSend} onClick={() => send('Hello').catch(() => alert('Not sent'))}>Say hello</button>
    </>
  );
}
```

Messages are not stored: the list holds what arrived while the component was mounted and what it sent. `state`
says when messages are away (`connecting`) and back (`open`); what others sent in between is missed.

## Next.js

The package is marked `'use client'`. Use it from client components; importing and prerendering it on the
server touches nothing of a browser, and it joins only in the browser.

## License

Apache License 2.0 (`Apache-2.0`). Copyright 2026 Purple Computer, Inc. See [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
