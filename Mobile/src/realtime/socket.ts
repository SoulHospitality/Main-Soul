import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';
import { staffMe } from '@/api/endpoints/staff';
import { useSession } from '@/auth/session-store';
import { tokenStorage } from '@/auth/token-storage';
import { env } from '@/config/env';
import type { ClientEvents, ServerEvents } from './events';

/** failed = the server kept refusing and the bounded retries stopped; retrySocket() or returning to the app tries again. */
export type SocketStatus = 'connecting' | 'live' | 'offline' | 'failed';
type StaffSocket = Socket<ServerEvents, ClientEvents>;

/**
 * One Socket.IO connection, for staff only. It opens when a staff session starts and closes when it ends.
 * The token is read from secure storage on every (re)connection attempt, so it is never held in memory here.
 */
let socket: StaffSocket | null = null;
let status: SocketStatus = 'offline';

/** Retries after the server refuses a connection (Socket.IO doesn't retry those itself): 1 s, 2 s, 4 s, 8 s, 16 s, then stop. */
export const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000] as const;
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const connectListeners = new Set<(reconnect: boolean) => void>();
let everConnected = false;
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
  s.on('connect', () => {
    attempt = 0;
    clearRetry();
    setStatus('live');
    const reconnect = everConnected;
    everConnected = true;
    connectListeners.forEach((l) => l(reconnect));
  });
  s.on('disconnect', () => {
    if (socket === s) setStatus('offline');
  });
  s.on('connect_error', (err) => {
    if (socket !== s) return;
    // The server refuses revoked or expired tokens: ask /me, whose 401 ends the session through the API layer.
    if (/unauthorized/i.test(err?.message ?? '')) staffMe().catch(() => {});
    // Network trouble: Socket.IO keeps retrying on its own (s.active). A refusal leaves it inactive, so retry here, bounded.
    if (s.active) {
      setStatus('offline');
      return;
    }
    scheduleRetry(s);
  });
  socket = s;
  setStatus('connecting');
  s.connect();
}

function clearRetry() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}

function scheduleRetry(s: StaffSocket) {
  clearRetry();
  const delay = RETRY_DELAYS_MS[attempt];
  if (delay === undefined) {
    setStatus('failed');
    return;
  }
  attempt += 1;
  setStatus('offline');
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (socket === s && !s.connected) {
      setStatus('connecting');
      s.connect();
    }
  }, delay);
}

/** Try again now (after the retries stopped, or from a "Reconnect" button). Staff sessions only. */
export function retrySocket(): void {
  if (!socket || socket.connected) return;
  attempt = 0;
  clearRetry();
  setStatus('connecting');
  socket.connect();
}

function close() {
  clearRetry();
  attempt = 0;
  everConnected = false;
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
  // Back in the app with no live connection: try again (the retries may have stopped while it was in the background).
  const appState = AppState.addEventListener?.('change', (next) => {
    if (next === 'active' && (status === 'failed' || status === 'offline')) retrySocket();
  });
  return () => {
    unsubscribe();
    appState?.remove();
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

/**
 * Join the live inbox while mounted. The join is sent on every (re)connection, and onReconnect runs after a
 * reconnection so the screen can reload anything it missed while offline.
 */
export function useInboxChannel(onReconnect: () => void): void {
  const resync = useEffectEvent(onReconnect);
  useEffect(() => {
    const join = (reconnect: boolean) => {
      socket?.emit('inbox:join', () => {});
      if (reconnect) resync();
    };
    connectListeners.add(join);
    if (socket?.connected) join(false);
    return () => {
      connectListeners.delete(join);
      // The list and an open chat can both be mounted: leave only when no inbox screen is left.
      if (!connectListeners.size && socket?.connected) socket.emit('inbox:leave');
    };
  }, []);
}

export function getSocketForTests(): StaffSocket | null {
  return socket;
}
