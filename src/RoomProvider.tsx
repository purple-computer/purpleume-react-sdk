import type { ConnectOptions, DisconnectReason } from '@purpleume/rtc';
import { createContext, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { useIsomorphicLayoutEffect } from './layout.js';
import { Session, type SessionInput } from './session.js';

/** Props of {@link RoomProvider}. */
export interface RoomProviderProps {
  /**
   * Fetch a connection token from your server (never an API key). Called to
   * join, and again when a reconnect needs a fresh token: return one for the
   * same room and identity. A new function on every render is fine; it does
   * not join again. To switch rooms, give the provider another `key`.
   */
  getToken: () => string | Promise<string>;
  /**
   * Join as soon as the provider is mounted, and leave when this turns
   * `false`. Default `true`. With `false`, join with `connect()` of `useRoom`.
   */
  connect?: boolean;
  /** Options of `Room.connect`, read when joining. */
  options?: Omit<ConnectOptions, 'getToken' | 'signal'>;
  /** Joining failed. Also in `useRoom().error`. */
  onError?: (error: Error) => void;
  /** The room ended. Not called when the provider is unmounted. */
  onDisconnected?: (reason: DisconnectReason, error: Error | undefined) => void;
  children?: ReactNode;
}

const SessionContext = createContext<Session | undefined>(undefined);

/** Joins a room and gives it to the hooks and components below it. Leaves when unmounted. */
export function RoomProvider(props: RoomProviderProps): ReactElement {
  const { getToken, connect = true, options, onError, onDisconnected, children } = props;
  const input: SessionInput = { getToken, options, onError, onDisconnected };
  const [session] = useState(() => new Session(input));

  useIsomorphicLayoutEffect(() => {
    session.input = input;
  });

  useEffect(() => {
    // The failure is in useRoom().error and went to onError.
    if (connect) session.join().catch(() => undefined);
    return () => session.close();
  }, [session, connect]);

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

/** @internal The session of the enclosing provider, `undefined` outside one. */
export function useOptionalSession(): Session | undefined {
  return useContext(SessionContext);
}

/** @internal */
export function useSession(hook: string): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error(`${hook} must be used inside <RoomProvider>`);
  return session;
}
