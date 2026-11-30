import { render, renderHook, act } from '@testing-library/react-native';
import MockAdapter from 'axios-mock-adapter';
import { api, setRequestLogger } from '@/api/client';
import { useSession } from '@/auth/session-store';
import { installSession } from '@/auth/session-service';
import { bindSocketToSession, getSocketForTests, useSocketEvent, useSocketStatus } from './socket';

type Handler = (...args: unknown[]) => void;
interface FakeSocket {
  url: string;
  opts: { auth: (cb: (data: object) => void) => void; transports: string[] };
  connected: boolean;
  listeners(event: string): Handler[];
  fire(event: string, ...args: unknown[]): void;
}

jest.mock('socket.io-client', () => {
  const created: unknown[] = [];
  class Fake {
    connected = false;
    handlers = new Map<string, Set<(...a: unknown[]) => void>>();
    url: string;
    opts: unknown;
    constructor(mockUrl: string, mockOpts: unknown) {
      this.url = mockUrl;
      this.opts = mockOpts;
    }
    on(event: string, h: (...a: unknown[]) => void) {
      if (!this.handlers.has(event)) this.handlers.set(event, new Set());
      this.handlers.get(event)!.add(h);
      return this;
    }
    off(event: string, h: (...a: unknown[]) => void) {
      this.handlers.get(event)?.delete(h);
      return this;
    }
    listeners(event: string) {
      return [...(this.handlers.get(event) ?? [])];
    }
    fire(event: string, ...args: unknown[]) {
      for (const h of this.listeners(event)) h(...args);
    }
    connect() {
      this.connected = true;
      return this;
    }
    disconnect() {
      this.connected = false;
      this.fire('disconnect', 'io client disconnect');
      return this;
    }
    removeAllListeners() {
      this.handlers.clear();
      return this;
    }
    emit() {
      return this;
    }
  }
  return {
    __created: created,
    io: (mockUrl: string, mockOpts: unknown) => {
      const s = new Fake(mockUrl, mockOpts);
      created.push(s);
      return s;
    },
  };
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const mockSockets: FakeSocket[] = require('socket.io-client').__created;

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

const staff = { id: 7, username: 'a', email: 'a@soul.co', full_name: 'A', role: 'reservations' };
let unbind: () => void;
let http: MockAdapter;

beforeAll(() => {
  setRequestLogger(null);
  installSession();
});
beforeEach(() => {
  mockSockets.length = 0;
  mockStore.clear();
  http = new MockAdapter(api);
  useSession.setState(useSession.getInitialState());
  unbind = bindSocketToSession();
});
afterEach(() => {
  unbind();
  http.restore();
});

const enterStaff = () => act(() => useSession.setState({ status: 'staff', staffUser: staff as never }));

describe('staff socket', () => {
  it('connects only in staff mode, sending the stored staff token', async () => {
    mockStore.set('soul.staff.token', 'st-1');
    await enterStaff();
    expect(mockSockets).toHaveLength(1);
    const s = mockSockets[0]!;
    expect(s.url).toBe('https://soulhospitality.co');
    expect(s.opts.transports).toEqual(['websocket']);
    const auth = await new Promise<object>((resolve) => s.opts.auth(resolve));
    expect(auth).toEqual({ token: 'st-1' });
  });

  it('never connects for guests', async () => {
    await act(() => useSession.setState({ status: 'guest' }));
    expect(mockSockets).toHaveLength(0);
  });

  it('disconnects on sign-out', async () => {
    await enterStaff();
    const s = mockSockets[0]!;
    await act(() => useSession.setState({ status: 'signedOut' }));
    expect(s.connected).toBe(false);
    expect(getSocketForTests()).toBeNull();
  });

  it('reconnects after a password change so the new token is used', async () => {
    await act(() => useSession.setState({ status: 'staff', staffUser: staff as never, mustChangePassword: true }));
    await act(() => useSession.setState({ mustChangePassword: false }));
    expect(mockSockets).toHaveLength(2);
    expect(mockSockets[0]!.connected).toBe(false);
  });

  it('reports live and offline status', async () => {
    await enterStaff();
    const { result } = await renderHook(() => useSocketStatus());
    expect(result.current).toBe('connecting');
    await act(() => mockSockets[0]!.fire('connect'));
    expect(result.current).toBe('live');
    await act(() => mockSockets[0]!.fire('disconnect', 'transport close'));
    expect(result.current).toBe('offline');
  });

  it('adds one listener per mounted hook and removes it on unmount', async () => {
    await enterStaff();
    const s = mockSockets[0]!;
    const a = jest.fn();
    const b = jest.fn();
    function Listener({ fn }: { fn: jest.Mock }) {
      useSocketEvent('pms:notification', fn);
      return null;
    }
    const first = await render(<Listener fn={a} />);
    const second = await render(<Listener fn={b} />);
    expect(s.listeners('pms:notification')).toHaveLength(2);
    await act(() => s.fire('pms:notification', { title: 'New booking' }));
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    await first.unmount();
    await second.unmount();
    expect(s.listeners('pms:notification')).toHaveLength(0);
  });

  it('a rejected handshake re-checks the session and signs out on 401', async () => {
    mockStore.set('soul.staff.token', 'revoked');
    await enterStaff();
    http.onGet('/staff/auth/me').reply(401, { error: 'Session expired. Please sign in again.' });
    await act(async () => {
      mockSockets[0]!.fire('connect_error', new Error('Unauthorized'));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', signedOutReason: 'expired' });
  });
});
