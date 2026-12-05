# React example

A small call page with `@purpleume/react`: a grid, camera, microphone, screen share, device choice,
moderation notes and leaving and joining again.

It needs a server that hands out connection tokens on `http://127.0.0.1:3000` (or the URL in `TOKEN_SERVER`): `GET /api/config`
returns `{ "rtcUrl": null }` and `GET /api/token?room=...&identity=...` returns `{ "token": "..." }`.
Mint the token with one of the [server SDKs](https://purpleume.com/docs/server-sdks/). A real one must
decide itself who may join which room.

```sh
(cd .. && npm install && npm run build)
npm install
npm run dev        # http://127.0.0.1:5173
```
