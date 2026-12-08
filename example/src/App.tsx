import {
  RoomAudio,
  RoomProvider,
  useCamera,
  useMediaDevices,
  useMicrophone,
  useModeration,
  useParticipants,
  usePlaybackBlocked,
  useRoom,
  useRoomStats,
  useScreenShare,
  VideoTrack,
  type ParticipantState,
  type TrackState,
} from '@purpleume/react';
import { memo, useState, type FormEvent } from 'react';

interface Entry {
  room: string;
  identity: string;
  /** Only for a development server; on purpleUMe the SDK finds the server itself. */
  rtcUrl: string | null;
}

export function App() {
  const query = new URLSearchParams(location.search);
  const [entry, setEntry] = useState<Entry>();
  const [error, setError] = useState('');

  const enter = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    try {
      const config = (await (await fetch('/api/config')).json()) as { rtcUrl: string | null };
      setEntry({ room: String(form.get('room')), identity: String(form.get('identity')), rtcUrl: config.rtcUrl });
    } catch {
      setError('The token server does not answer: see README.md.');
    }
  };

  if (!entry) {
    return (
      <form onSubmit={enter}>
        <input name="room" aria-label="Room" required defaultValue={query.get('room') ?? 'react-example'} />
        <input name="identity" aria-label="Your name" required defaultValue={query.get('identity') ?? ''} placeholder="Your name" />
        <button>Join</button>
        {error && <p className="error">{error}</p>}
      </form>
    );
  }

  const getToken = async () => {
    const res = await fetch(`/api/token?${new URLSearchParams({ room: entry.room, identity: entry.identity })}`);
    if (!res.ok) throw new Error(`the token server answered ${res.status}`);
    return ((await res.json()) as { token: string }).token;
  };

  return (
    <RoomProvider
      key={`${entry.room}/${entry.identity}`}
      getToken={getToken}
      options={{ adaptiveStream: true, ...(entry.rtcUrl ? { rtcUrl: entry.rtcUrl } : {}) }}
    >
      <Call onExit={() => setEntry(undefined)} />
      <RoomAudio />
    </RoomProvider>
  );
}

function Call({ onExit }: { onExit: () => void }) {
  const { state, error, disconnectReason, connect, disconnect } = useRoom();
  const participants = useParticipants();

  if (state === 'disconnected') {
    return (
      <div className="bar">
        <p data-testid="state">{error ? `Could not stay in the room: ${error.message}` : `You left the room (${disconnectReason}).`}</p>
        <button onClick={() => void connect()}>Join again</button>
        <button onClick={onExit}>Back</button>
      </div>
    );
  }
  return (
    <>
      <div className="bar">
        <span data-testid="state">{state}</span>
        <Controls />
        <button onClick={() => void disconnect()}>Leave</button>
      </div>
      <Notices />
      <div className="grid">
        {participants.map((p) => (
          <Tiles key={p.identity} participant={p} />
        ))}
      </div>
    </>
  );
}

function Controls() {
  const camera = useCamera();
  const microphone = useMicrophone();
  const screen = useScreenShare();
  const cameras = useMediaDevices('videoinput');
  const stats = useRoomStats();
  const failed = camera.error ?? microphone.error ?? screen.error;
  return (
    <>
      <button aria-pressed={camera.enabled} disabled={camera.pending} onClick={() => void camera.toggle()}>Camera</button>
      <button aria-pressed={microphone.enabled} disabled={microphone.pending} onClick={() => void microphone.toggle()}>Microphone</button>
      <button aria-pressed={screen.enabled} disabled={screen.pending} onClick={() => void screen.toggle()}>Share screen</button>
      {camera.enabled && cameras.devices.length > 1 && (
        <select aria-label="Camera" onChange={(e) => void camera.start({ deviceId: e.target.value })}>
          {cameras.devices.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
          ))}
        </select>
      )}
      <small data-testid="stats">{stats ? `${stats.rttMs ?? '-'} ms, up ${Math.round(stats.bitrateUp / 1000)} kbit/s, down ${Math.round(stats.bitrateDown / 1000)} kbit/s` : ''}</small>
      {failed && <span className="error" role="alert">{failed.message}</span>}
    </>
  );
}

function Notices() {
  const { blocked, resume } = usePlaybackBlocked();
  const { status, unmoderatedReason } = useModeration();
  return (
    <>
      {blocked && <button onClick={() => void resume()}>Turn on the sound</button>}
      {status && !status.available && <p>Video is not being moderated right now.</p>}
      {unmoderatedReason && <p>Your video is not moderated here.</p>}
    </>
  );
}

// `memo` works: a ParticipantState is a new object only when something about that participant changed.
const Tiles = memo(function Tiles({ participant }: { participant: ParticipantState }) {
  const { camera, screen, microphone } = participant;
  const name = participant.name ?? participant.identity;
  return (
    <>
      <Tile label={`${name}${participant.isLocal ? ' (you)' : ''}${!microphone || microphone.muted ? ' · muted' : ''}`} identity={participant.identity} track={camera} />
      {screen && <Tile label={`${name}'s screen`} identity={participant.identity} track={screen} />}
    </>
  );
});

function Tile({ label, identity, track }: { label: string; identity: string; track: TrackState | undefined }) {
  // `flag` says what for, when the verdict came after joining.
  const note = track?.moderation === 'flagged' ? ` · flagged${track.flag ? `: ${track.flag.category}` : ''}` : track?.moderation === 'paused' ? ' · not checked (moderation paused)' : track?.paused ? ' · paused, weak connection' : track?.muted ? ' · camera off' : '';
  return (
    <figure data-identity={identity} data-source={track?.source ?? 'none'}>
      {track && <VideoTrack track={track} />}
      <figcaption>{label}{note}</figcaption>
    </figure>
  );
}
