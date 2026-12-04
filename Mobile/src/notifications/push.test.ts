import * as Notifications from 'expo-notifications';
import MockAdapter from 'axios-mock-adapter';
import { Platform } from 'react-native';
import { api, setRequestLogger } from '@/api/client';
import { tokenStorage } from '@/auth/token-storage';
import { createChannels, hrefFrom, registerForPush, unregisterPush, URGENT_VIBRATION } from './push';

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

const N = Notifications as jest.Mocked<typeof Notifications>;
let http: MockAdapter;
beforeAll(() => setRequestLogger(null));
beforeEach(() => {
  http = new MockAdapter(api);
  tokenStorage.setPersistSession(true);
});
afterEach(() => http.restore());

describe('push notifications', () => {
  it('creates a normal channel and a loud, vibrating Urgent channel on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    N.setNotificationChannelAsync.mockClear();
    await createChannels();
    const urgent = N.setNotificationChannelAsync.mock.calls.find(([id]) => id === 'urgent');
    expect(urgent?.[1]).toMatchObject({ importance: 5, vibrationPattern: URGENT_VIBRATION, enableVibrate: true });
    expect(N.setNotificationChannelAsync.mock.calls.some(([id]) => id === 'default')).toBe(true);
    jest.restoreAllMocks();
  });

  it('registers a guest phone on the guest endpoint, and removes it on sign-out', async () => {
    N.getPermissionsAsync.mockResolvedValueOnce({ granted: true, status: 'granted' } as never);
    N.getExpoPushTokenAsync.mockResolvedValueOnce({ data: 'ExponentPushToken[g1]', type: 'expo' });
    http.onPost('/guest/notifications/push-tokens').reply(201, { ok: true });
    http.onDelete('/guest/notifications/push-tokens').reply(200, { ok: true });
    expect(await registerForPush('guest')).toBe('ExponentPushToken[g1]');
    expect(JSON.parse(String(http.history.post[0]?.data))).toMatchObject({ token: 'ExponentPushToken[g1]' });
    await unregisterPush();
    expect(http.history.delete[0]?.url).toBe('/guest/notifications/push-tokens');
  });

  it('a phone without Remember me gets no pushes', async () => {
    tokenStorage.setPersistSession(false);
    expect(await registerForPush('guest')).toBeNull();
    expect(http.history.post).toHaveLength(0);
  });

  it('a tapped guest notification opens the list (chat replies open the chat); staff ones follow the PMS', () => {
    expect(hrefFrom({ audience: 'guest', type: 'booking_confirmed' })).toBe('/guest/notifications');
    expect(hrefFrom({ audience: 'guest', type: 'chat_reply' })).toBe('/guest/chat');
    expect(hrefFrom({ type: 'request_late', entity_type: 'booking' })).toBe('/staff/records/website-requests');
    expect(hrefFrom({ type: 'shift_reminder', entity_type: 'shift', entity_id: 5 })).toBe('/staff/clock');
  });
});
