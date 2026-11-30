import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import { io, type Socket } from 'socket.io-client';
import { staffMe } from '@/api/endpoints/staff';
import { useSession } from '@/auth/session-store';
import { tokenStorage } from '@/auth/token-storage';
import { env } from '@/config/env';
import type { ClientEvents, ServerEvents } from './events';

export type SocketStatus = 'connecting' | 'live' | 'offline';
type StaffSocket = Socket<ServerEvents, ClientEvents>;

/**
 * One Socket.IO connection, for staff only. It opens when a staff session starts and closes when it ends.
 * The token is read from secure storage on every (re)connection attempt, so it is never held in memory here.
 */
let socket: StaffSocket | null = null;
let status: SocketStatus = 'offline';
const statusListeners = new Set<() => void>();

function setStatus(next: SocketStatus) {
  if (next === status) return;
  status = next;
  statusListeners.forEach((l) => l());
}

function open() {
  close();
  const s: StaffSocket = io(env.apiUrl, {
    transports: ['websocket'],
    autoConnect: false,
    reconnection: true,
    reconnectionDelayMax: 30_000,
    auth: (cb) => {
      tokenStorage.get('staffToken').then((token) => cb({ token: token ?? '' }), () => cb({ token: '' }));
    },
  });
  s.on('connect', () => setStatus('live'));
  s.on('disconnect', () => setStatus('offline'));
  s.on('connect_error', (err) => {
    setStatus('offline');
    // The server refuses revoked or expired tokens: ask /me, whose 401 ends the session through the API layer.
    if (/unauthorized/i.test(err?.message ?? '')) staffMe().catch(() => {});
  });
  socket = s;
  setStatus('connecting');
  s.connect();
}

function close() {
  if (!socket) return;
  const s = socket;
  socket = null;
  s.disconnect();
  s.removeAllListeners();
  setStatus('offline');
}

/** Keeps the connection in step with the session. Returns the unsubscribe function. */
export function bindSocketToSession(): () => void {
  const apply = (state: ReturnType<typeof useSession.getState>, prev?: ReturnType<typeof useSession.getState>) => {
    const isStaff = state.status === 'staff';
    const wasStaff = prev?.status === 'staff';
    if (isStaff && !wasStaff) open();
    else if (!isStaff && wasStaff) close();
    else if (isStaff && prev?.mustChangePassword && !state.mustChangePassword) open(); // new token after password change
  };
  apply(useSession.getState());
  const unsubscribe = useSession.subscribe((state, prev) => apply(state, prev));
  return () => {
    unsubscribe();
    close();
  };
}

export function useSocketStatus(): SocketStatus {
  return useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    () => status,
  );
}

/** Subscribe to a server event for the component's lifetime; the latest handler is always used. */
export function useSocketEvent<E extends keyof ServerEvents>(event: E, handler: ServerEvents[E]): void {
  const onEvent = useEffectEvent((...args: unknown[]) => (handler as (...a: unknown[]) => void)(...args));
  const live = useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    () => socket,
  );
  useEffect(() => {
    if (!live) return;
    const listener = ((...args: unknown[]) => onEvent(...args)) as never;
    live.on(event, listener);
    return () => {
      live.off(event, listener);
    };
  }, [live, event]);
}

export function getSocketForTests(): StaffSocket | null {
  return socket;
}
