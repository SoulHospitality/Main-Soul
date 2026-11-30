import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * The only place credentials are stored. Native: the iOS Keychain / Android Keystore via expo-secure-store,
 * readable only while the device is unlocked and never copied to backups or another device. Web preview: memory
 * only (a reload signs out), because browsers have no equivalent of secure storage.
 * Keys are fixed: callers can't invent new ones or write tokens anywhere else.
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
} as const;

export type TokenKey = keyof typeof TOKEN_KEYS;

const memory = new Map<string, string>();
const useMemory = Platform.OS === 'web';
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const tokenStorage = {
  async get(key: TokenKey): Promise<string | null> {
    const name = TOKEN_KEYS[key];
    const value = useMemory ? (memory.get(name) ?? null) : await SecureStore.getItemAsync(name, options);
    return value ? value : null; // an empty string is never a credential
  },

  async set(key: TokenKey, value: string): Promise<void> {
    if (!value) throw new Error(`Refusing to store an empty value for ${key}`);
    const name = TOKEN_KEYS[key];
    if (useMemory) memory.set(name, value);
    else await SecureStore.setItemAsync(name, value, options);
  },

  async remove(key: TokenKey): Promise<void> {
    const name = TOKEN_KEYS[key];
    if (useMemory) memory.delete(name);
    else await SecureStore.deleteItemAsync(name, options);
  },

  /** Removes every credential and the cached profile; keeps only the chosen mode. */
  async clearCredentials(): Promise<void> {
    await Promise.all((['staffToken', 'guestAccess', 'guestRefresh', 'staffUser', 'guestUser'] as TokenKey[]).map((k) => tokenStorage.remove(k)));
  },
};
