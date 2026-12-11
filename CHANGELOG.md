# Changelog

The website's changelog (https://purpleume.com/docs/changelog/) lists the changes that need action.

## 0.1.0-beta.3 (2026-12-09)

- `useMediaDevices` also works outside `<RoomProvider>`, for a device picker before joining.

## 0.1.0-beta.2 (2026-12-08)

- `mutedByServer` from `useCamera()` and `useMicrophone()`: whether the server has muted the
  track.
- Needs the Web SDK `@purpleume/rtc` `0.1.0-beta.3` or later (peer dependency).

## 0.1.0-beta.1 (2026-12-07)

- `useMessages(topic)` for messages between the participants of a room.
- Needs the Web SDK `@purpleume/rtc` `0.1.0-beta.2` or later (peer dependency).

## 0.1.0-beta.0 (2026-12-05)

- First public release.
- Hooks and components for React web apps, on top of the Web SDK `@purpleume/rtc`: `RoomProvider`,
  hooks for participants, tracks, the camera, the microphone, screen sharing, devices and
  moderation, and `RoomAudio`.
