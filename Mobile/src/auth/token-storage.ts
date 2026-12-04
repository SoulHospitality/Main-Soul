import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * The only place credentials are stored. Native: the iOS Keychain / Android Keystore via expo-secure-store,
 * readable only while the device is unlocked and never copied to backups or another device. Web preview: memory
 * only (a reload signs out), because browsers have no equivalent of secure storage.
 * Keys are fixed: callers can't invent new ones or write tokens anywhere else.
 *
 * "Remember me" off: credentials are kept in memory for this run of the app only, so closing the app signs out.
 */
export const TOKEN_KEYS = {
  staffToken: 'soul.staff.token',
  guestAccess: 'soul.guest.access',
  guestRefresh: 'soul.guest.refresh',
  staffUser: 'soul.staff.user', // last known staff profile (no token), for showing the name while offline
  guestUser: 'soul.guest.user', // last known guest profile (no token), so a restored guest shows as signed in
  mode: 'soul.mode', // 'guest' | 'staff' chosen on the welcome screen (not secret)
  language: 'soul.language', // 'en' | 'ar' (not secret; kept on sign-out)
  chatToken: 'soul.chat.token', // the visitor's website-chat session token
  remember: 'soul.remember', // '1' | '0': the Remember me choice on the sign-in form (not secret)
  lastIdentity: 'soul.last.identity', // email / Staff ID filled in next time, only when Remember me is on (no password)
} as const;

export type TokenKey = keyof typeof TOKEN_KEYS;

/** Keys that hold a session: with Remember me off they never reach the device's storage. */
const SESSION_KEYS: readonly TokenKey[] = ['staffToken', 'guestAccess', 'guestRefresh', 'staffUser', 'guestUser'];

const memory = new Map<string, string>();
const memoryOnly = Platform.OS === 'web';
let persistSession = true;
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const tokenStorage = {
  async get(key: TokenKey): Promise<string | null> {
    const name = TOKEN_KEYS[key];
    const value = memory.get(name) ?? (memoryOnly ? null : await SecureStore.getItemAsync(name, options));
    return value ? value : null; // an empty string is never a credential
  },

  async set(key: TokenKey, value: string): Promise<void> {
    if (!value) throw new Error(`Refusing to store an empty value for ${key}`);
    const name = TOKEN_KEYS[key];
    if (memoryOnly || (!persistSession && SESSION_KEYS.includes(key))) {
      memory.set(name, value);
      if (!memoryOnly) await SecureStore.deleteItemAsync(name, options);
    } else {
      memory.delete(name);
      await SecureStore.setItemAsync(name, value, options);
    }
  },

  async remove(key: TokenKey): Promise<void> {
    const name = TOKEN_KEYS[key];
    memory.delete(name);
    if (!memoryOnly) await SecureStore.deleteItemAsync(name, options);
  },

  /** Removes every credential and the cached profile; keeps the chosen mode, language and Remember me choice. */
  async clearCredentials(): Promise<void> {
    await Promise.all(SESSION_KEYS.map((k) => tokenStorage.remove(k)));
  },

  /** Remember me: true keeps the next session on the device; false keeps it in memory until the app closes. */
  setPersistSession(persist: boolean): void {
    persistSession = persist;
  },

  isSessionPersisted(): boolean {
    return persistSession && !memoryOnly;
  },
};
