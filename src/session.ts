import { Room, type ConnectOptions, type DisconnectReason, type RoomEventListener, type RoomEventName } from '@purpleume/rtc';
import { RoomStore } from './store.js';
import type { ConnectionState } from './types.js';

/** What the provider's props say right now. */
export interface SessionInput {
  getToken: () => string | Promise<string>;
  options: Omit<ConnectOptions, 'getToken' | 'signal'> | undefined;
  onError: ((error: Error) => void) | undefined;
  onDisconnected: ((reason: DisconnectReason, error: Error | undefined) => void) | undefined;
}

export interface SessionSnapshot {
  readonly state: ConnectionState;
  /** Set from joining until the room ends. */
  readonly store: RoomStore | undefined;
  readonly error: Error | undefined;
  readonly disconnectReason: DisconnectReason | undefined;
}

type AnyListener = RoomEventListener<RoomEventName>;

const IDLE: SessionSnapshot = { state: 'idle', store: undefined, error: undefined, disconnectReason: undefined };

/** Joins and leaves rooms for one `RoomProvider`, one at a time. */
export class Session {
  /** Read when a room is joined and whenever a token is needed. */
  input: SessionInput;

  private snapshot = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly handlers = new Set<{ event: RoomEventName; listener: AnyListener }>();
  private attempt: { abort: AbortController; done: Promise<void> } | undefined;
  private release: (() => void) | undefined;

  constructor(input: SessionInput) {
    this.input = input;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): SessionSnapshot => this.snapshot;

  /** Join. Already joined or joining: the same join. Ends quietly when {@link leave} comes first. */
  join(): Promise<void> {
    if (this.attempt) return this.attempt.done;
    if (this.snapshot.store) return Promise.resolve();
    const abort = new AbortController();
    this.set({ ...IDLE, state: 'connecting' });
    const done = this.run(abort);
    // `onClick={() => connect()}` is fine: the failure is in the snapshot.
    done.catch(() => undefined);
    this.attempt = { abort, done };
    return done;
  }

  /** Leave, or stop joining. */
  async leave(): Promise<void> {
    const attempt = this.attempt;
    const store = this.snapshot.store;
    if (attempt) {
      this.attempt = undefined;
      attempt.abort.abort();
      this.set({ ...IDLE, state: 'disconnected', disconnectReason: 'client_initiated' });
    }
    // The room's own `disconnected` event does the rest.
    if (store) await store.room.disconnect();
  }

  /** The provider is gone: leave without telling anyone. */
  close(): void {
    this.attempt?.abort.abort();
    this.attempt = undefined;
    const room = this.snapshot.store?.room;
    this.release?.();
    this.set(IDLE);
    if (room) void room.disconnect();
  }

  /** Listen to the room of now and to every later one, from its first event. */
  on<E extends RoomEventName>(event: E, listener: RoomEventListener<E>): () => void {
    const handler = { event, listener: listener as AnyListener };
    this.handlers.add(handler);
    this.snapshot.store?.room.on(event, listener);
    return () => {
      this.handlers.delete(handler);
      this.snapshot.store?.room.off(event, listener);
    };
  }

  private async run(abort: AbortController): Promise<void> {
    // React's StrictMode mounts, unmounts and mounts again in one go: by
    // the next microtask the first attempt is aborted and has done nothing.
    await Promise.resolve();
    const gone = (): boolean => abort.signal.aborted;
    if (gone()) return;
    try {
      const token = await this.input.getToken();
      if (gone()) return;
      const room = await Room.connect(token, { ...this.input.options, getToken: () => this.input.getToken(), signal: abort.signal });
      if (gone()) {
        void room.disconnect();
        return;
      }
      this.attempt = undefined;
      this.enter(room);
    } catch (e) {
      if (gone()) return;
      const error = e instanceof Error ? e : new Error(String(e));
      this.attempt = undefined;
      this.set({ ...IDLE, state: 'disconnected', error });
      this.input.onError?.(error);
      throw error;
    }
  }

  private enter(room: Room): void {
    if (room.state === 'disconnected') {
      // It ended between joining and now; its event has already fired.
      this.set({ ...IDLE, state: 'disconnected', disconnectReason: 'unknown' });
      this.input.onDisconnected?.('unknown', undefined);
      return;
    }
    const store = new RoomStore(room);
    for (const h of this.handlers) room.on(h.event, h.listener);
    const reconnecting = (): void => this.set({ ...this.snapshot, state: 'reconnecting' });
    const reconnected = (): void => this.set({ ...this.snapshot, state: 'connected' });
    const disconnected: RoomEventListener<'disconnected'> = ({ reason, error }) => {
      this.release?.();
      this.set({ state: 'disconnected', store: undefined, error, disconnectReason: reason });
      this.input.onDisconnected?.(reason, error);
    };
    room.on('reconnecting', reconnecting).on('reconnected', reconnected).on('disconnected', disconnected);
    this.release = () => {
      this.release = undefined;
      store.dispose();
      room.off('reconnecting', reconnecting).off('reconnected', reconnected).off('disconnected', disconnected);
      // Listeners of useRoomEvent stay until the room has finished its last event.
      queueMicrotask(() => {
        for (const h of this.handlers) room.off(h.event, h.listener);
      });
    };
    this.set({ state: room.state, store, error: undefined, disconnectReason: undefined });
  }

  private set(next: SessionSnapshot): void {
    this.snapshot = next;
    for (const l of [...this.listeners]) l();
  }
}
