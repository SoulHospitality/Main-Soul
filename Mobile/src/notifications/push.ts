import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { api } from '@/api/client';
import { onBeforeSignOut } from '@/auth/session-service';
import { useSession } from '@/auth/session-store';
import { tokenStorage } from '@/auth/token-storage';
import { notificationHref, type StaffNotification } from '@/pms/notifications';

/**
 * Push notifications on this phone, for staff (the website PMS bell, clock-in reminders, online requests) and for
 * guests with an account (bookings, payments, stay reminders, housekeeping, chat replies). The phone's Expo push
 * token is sent to the server after sign-in and removed on sign-out. Tapping a notification opens the related screen.
 *
 * Two Android channels: "Soul" for normal alerts, and "Urgent" (max importance, long vibration) for late clock-ins
 * and late online requests. The server marks urgent iPhone alerts time-sensitive. (Android in Expo Go can't receive
 * pushes; the installed app can.)
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
});

export type PushAudience = 'staff' | 'guest';
const PATHS: Record<PushAudience, string> = { staff: '/pms/push-tokens', guest: '/guest/notifications/push-tokens' };
export const URGENT_VIBRATION = [0, 600, 250, 600, 250, 600, 250, 900];

let registered: { token: string; audience: PushAudience } | null = null;

export async function createChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', { name: 'Soul', importance: AndroidImportance.HIGH });
  await Notifications.setNotificationChannelAsync('urgent', {
    name: 'Urgent',
    description: 'Late clock-ins and online requests waiting too long',
    importance: AndroidImportance.MAX,
    vibrationPattern: URGENT_VIBRATION,
    enableVibrate: true,
    sound: 'default',
    lightColor: '#E11D48',
  });
}

export async function registerForPush(audience: PushAudience = 'staff'): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  // Remember me off (a shared phone): the session ends when the app closes, so this phone gets no pushes for it.
  if (!tokenStorage.isSessionPersisted()) return null;
  try {
    await createChannels();
    const current = await Notifications.getPermissionsAsync();
    const status = current.granted ? 'granted' : (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return null;
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await api.post(PATHS[audience], { token, platform: Platform.OS });
    registered = { token, audience };
    return token;
  } catch {
    // No push on this phone (Expo Go on Android, no network, permission refused): the in-app list still works.
    return null;
  }
}

/** Stop pushes to this phone (called on sign-out, while the session can still reach the server). */
export async function unregisterPush(): Promise<void> {
  const current = registered;
  registered = null;
  if (!current) return;
  await api.delete(PATHS[current.audience], { data: { token: current.token } }).catch(() => {});
}

/** Where a tapped notification goes. Guest notifications open the guest's list; staff ones follow the PMS bell. */
export function hrefFrom(data: Record<string, unknown> | undefined): Href | null {
  if (!data) return null;
  if (data.audience === 'guest') {
    if (data.type === 'chat_reply') return '/guest/chat';
    return '/guest/notifications';
  }
  // New email in the person's own mailbox (Server/src/jobs/mailPoller.js).
  if (data.type === 'mail') return '/staff/mail';
  const n = {
    id: Number(data.notification_id) || 0,
    type: String(data.type ?? ''),
    title: '',
    message: '',
    entity_type: (data.entity_type as string | null) ?? null,
    entity_id: data.entity_id != null ? Number(data.entity_id) : null,
    is_read: 1,
    created_at: '',
  } satisfies StaffNotification;
  return notificationHref(n);
}

onBeforeSignOut(unregisterPush);

function useTapHandler(audience: PushAudience) {
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (r: Notifications.NotificationResponse | null) => {
      const data = r?.notification.request.content.data as Record<string, unknown> | undefined;
      if (!data || (data.audience === 'guest') !== (audience === 'guest')) return;
      const href = hrefFrom(data);
      if (href) router.push(href);
    };
    void Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [router, audience]);
}

/** Staff layout: register this phone, and open the right screen when a notification is tapped. */
export function useStaffPush() {
  useEffect(() => {
    if (Platform.OS !== 'web') void registerForPush('staff');
  }, []);
  useTapHandler('staff');
}

/** Guest layout: once a guest is signed in, register this phone for their notifications. */
export function useGuestPush() {
  const guestId = useSession((s) => (s.status === 'guest' ? s.guestUser?.id ?? null : null));
  useEffect(() => {
    if (Platform.OS !== 'web' && guestId) void registerForPush('guest');
  }, [guestId]);
  useTapHandler('guest');
}
