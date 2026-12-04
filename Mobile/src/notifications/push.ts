import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { api } from '@/api/client';
import { onBeforeSignOut } from '@/auth/session-service';
import { tokenStorage } from '@/auth/token-storage';
import { notificationHref, type StaffNotification } from '@/pms/notifications';

/**
 * Staff push notifications on this phone: the same alerts as the website PMS bell, plus clock-in reminders and new
 * chats. The phone's Expo push token is sent to the server after a staff sign-in and removed on sign-out. Tapping a
 * notification opens the related screen. (Android in Expo Go can't receive pushes; the installed app can.)
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
});

let registered: string | null = null;

export async function registerForPush(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  // Remember me off (a shared phone): the session ends when the app closes, so this phone gets no pushes for it.
  if (!tokenStorage.isSessionPersisted()) return null;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', { name: 'Soul', importance: AndroidImportance.HIGH });
    }
    const current = await Notifications.getPermissionsAsync();
    const status = current.granted ? 'granted' : (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return null;
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await api.post('/pms/push-tokens', { token, platform: Platform.OS });
    registered = token;
    return token;
  } catch {
    // No push on this phone (Expo Go on Android, no network, permission refused): the in-app bell still works.
    return null;
  }
}

/** Stop pushes to this phone (called on sign-out, while the session can still reach the server). */
export async function unregisterPush(): Promise<void> {
  const token = registered;
  registered = null;
  if (!token) return;
  await api.delete('/pms/push-tokens', { data: { token } }).catch(() => {});
}

function hrefFrom(data: Record<string, unknown> | undefined) {
  if (!data) return null;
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

/** Staff layout: register this phone, and open the right screen when a notification is tapped. */
export function useStaffPush() {
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    void registerForPush();
    const open = (r: Notifications.NotificationResponse | null) => {
      const href = hrefFrom(r?.notification.request.content.data as Record<string, unknown> | undefined);
      if (href) router.push(href);
    };
    void Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [router]);
}
