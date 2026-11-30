import { configureAuth } from '@/api/client';
import { guestRefresh, guestSignIn, guestSignUp, type GuestSession } from '@/api/endpoints/auth';
import { staffChangePassword, staffLogin, staffMe, type StaffUser } from '@/api/endpoints/staff';
import { ApiError, toApiError } from '@/api/errors';
import { queryClient } from '@/api/query-client';
import { useSession, type AppMode, type SignedOutReason } from './session-store';
import { tokenStorage } from './token-storage';

/** Property owners sign in through the staff endpoint but have no access to the mobile PMS. */
export class OwnerAccountError extends Error {
  constructor() {
    super("Owner accounts can't use the staff app. The owner portal isn't in the app yet.");
    this.name = 'OwnerAccountError';
  }
}

const isOwner = (user: StaffUser | null | undefined) => String(user?.role ?? '') === 'owner';
const set = useSession.setState;

async function rememberStaffUser(user: StaffUser): Promise<void> {
  await tokenStorage.set('staffUser', JSON.stringify(user));
}

export async function chooseMode(mode: AppMode): Promise<void> {
  await tokenStorage.set('mode', mode);
  set({ mode });
}

export async function signOut(reason: Exclude<SignedOutReason, null> = 'manual'): Promise<void> {
  await tokenStorage.clearCredentials();
  queryClient.clear();
  set({ status: 'signedOut', staffUser: null, guestUser: null, mustChangePassword: false, signedOutReason: reason, offline: false });
}

export async function signInStaff(identity: string, password: string): Promise<void> {
  const result = await staffLogin(identity.trim(), password);
  if (isOwner(result.user)) {
    await signOut('owner'); // the owner's token is never stored
    throw new OwnerAccountError();
  }
  await tokenStorage.clearCredentials();
  queryClient.clear();
  await tokenStorage.set('staffToken', result.token);
  await rememberStaffUser(result.user);
  await chooseMode('staff');
  set({ status: 'staff', staffUser: result.user, guestUser: null, mustChangePassword: !!result.forcePasswordChange, signedOutReason: null, offline: false });
}

async function enterGuest(session: GuestSession): Promise<void> {
  await tokenStorage.clearCredentials();
  queryClient.clear();
  await tokenStorage.set('guestAccess', session.accessToken);
  await tokenStorage.set('guestRefresh', session.refreshToken);
  await chooseMode('guest');
  set({ status: 'guest', guestUser: session.user, staffUser: null, mustChangePassword: false, signedOutReason: null, offline: false });
}

export async function signInGuest(email: string, password: string): Promise<void> {
  await enterGuest(await guestSignIn(email.trim(), password));
}

export async function signUpGuest(input: { email: string; password: string; full_name?: string; phone?: string }): Promise<void> {
  await enterGuest(await guestSignUp({ ...input, email: input.email.trim() }));
}

/** The server invalidates the old token, so the returned one replaces it before /me reloads page access. */
export async function changeStaffPassword(currentPassword: string, newPassword: string): Promise<void> {
  const result = await staffChangePassword(currentPassword, newPassword);
  await tokenStorage.set('staffToken', result.token);
  const user = await staffMe();
  await rememberStaffUser(user);
  set({ staffUser: user, mustChangePassword: false });
}

let refreshing: Promise<boolean> | null = null;

/** One refresh at a time: concurrent 401s all wait for the same call. */
function refreshGuestTokens(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const refreshToken = await tokenStorage.get('guestRefresh');
      if (!refreshToken) return false;
      const next = await guestRefresh(refreshToken);
      await tokenStorage.set('guestAccess', next.accessToken);
      await tokenStorage.set('guestRefresh', next.refreshToken);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Re-check the stored session with the server. Network trouble keeps the session (offline); 401 ends it. */
export async function restoreSession(): Promise<void> {
  const mode = (await tokenStorage.get('mode')) as AppMode | null;
  set({ mode: mode === 'guest' || mode === 'staff' ? mode : null });
  const staffToken = await tokenStorage.get('staffToken');
  const guestToken = await tokenStorage.get('guestAccess');

  if (staffToken) {
    try {
      const user = await staffMe();
      if (isOwner(user)) return signOut('owner');
      await rememberStaffUser(user);
      set({ status: 'staff', staffUser: user, signedOutReason: null, offline: false, mustChangePassword: !!Number(user.is_first_login) });
    } catch (e) {
      const err = toApiError(e);
      if (err.kind === 'passwordChange') {
        set({ status: 'staff', mustChangePassword: true, offline: false });
      } else if (err.kind === 'network' || err.kind === 'timeout' || err.kind === 'server') {
        const cached = await tokenStorage.get('staffUser');
        set({ status: 'staff', staffUser: cached ? (JSON.parse(cached) as StaffUser) : null, offline: true });
      } else if (useSession.getState().status !== 'signedOut') {
        await signOut('expired');
      }
    }
    return;
  }
  if (guestToken) {
    // The guest token is checked on its first real request; refresh runs there if it has expired.
    set({ status: 'guest', offline: false });
    return;
  }
  set({ status: 'signedOut', signedOutReason: null });
}

/** Connects the API client to the session. Call once at start-up (root layout). */
export function installSession(): void {
  configureAuth({
    async getAccessToken() {
      const { status } = useSession.getState();
      if (status === 'staff' || (status === 'restoring' && (await tokenStorage.get('staffToken')))) return tokenStorage.get('staffToken');
      if (status === 'guest' || status === 'restoring') return tokenStorage.get('guestAccess');
      return null;
    },
    async onUnauthorized() {
      const { status } = useSession.getState();
      if (status === 'guest') {
        if (await refreshGuestTokens()) return true;
        await signOut('expired');
        return false;
      }
      if (status === 'staff') await signOut('expired'); // staff tokens have no refresh: sign in again
      return false;
    },
    onPasswordChangeRequired() {
      set({ mustChangePassword: true });
    },
  });
}

export { ApiError };
