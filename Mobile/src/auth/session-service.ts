import { configureAuth } from '@/api/client';
import { guestRefresh, guestSignIn, guestSignUp, type GuestSession } from '@/api/endpoints/auth';
import { staffChangePassword, staffLogin, staffMe, type StaffUser } from '@/api/endpoints/staff';
import { ApiError, toApiError } from '@/api/errors';
import { queryClient, setForbiddenHandler } from '@/api/query-client';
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

/**
 * Bumped whenever the signed-in identity changes (sign-in, sign-up, sign-out). Work started under an older epoch,
 * such as a refresh still in flight, must not write tokens afterwards.
 */
let epoch = 0;

async function rememberStaffUser(user: StaffUser): Promise<void> {
  await tokenStorage.set('staffUser', JSON.stringify(user));
}

export async function chooseMode(mode: AppMode): Promise<void> {
  await tokenStorage.set('mode', mode);
  set({ mode });
}

let beforeSignOut: (() => Promise<void>) | null = null;
/** Runs at the start of every sign-out (push notifications use it to forget this phone). */
export function onBeforeSignOut(fn: (() => Promise<void>) | null): void {
  beforeSignOut = fn;
}

export async function signOut(reason: Exclude<SignedOutReason, null> = 'manual'): Promise<void> {
  // Stop pushes to this phone first, while the session can still reach the server.
  await beforeSignOut?.().catch(() => {});
  epoch += 1;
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
  epoch += 1;
  await tokenStorage.clearCredentials();
  queryClient.clear();
  await tokenStorage.set('staffToken', result.token);
  await rememberStaffUser(result.user);
  await chooseMode('staff');
  set({ status: 'staff', staffUser: result.user, guestUser: null, mustChangePassword: !!result.forcePasswordChange, signedOutReason: null, offline: false });
}

async function enterGuest(session: GuestSession): Promise<void> {
  epoch += 1;
  await tokenStorage.clearCredentials();
  queryClient.clear();
  await tokenStorage.set('guestAccess', session.accessToken);
  await tokenStorage.set('guestRefresh', session.refreshToken);
  await tokenStorage.set('guestUser', JSON.stringify(session.user));
  await chooseMode('guest');
  set({ status: 'guest', guestUser: session.user, staffUser: null, mustChangePassword: false, signedOutReason: null, offline: false });
}

export async function signInGuest(email: string, password: string): Promise<void> {
  await enterGuest(await guestSignIn(email.trim(), password));
}

/**
 * One sign-in for guests and staff, like the website (Client/src/context/AuthContext.jsx signIn): an email tries the
 * guest account first and then staff; anything else (Staff ID, username) is staff. `staffOnly` is the website's
 * ?staff=1 form. The server checks every attempt; the guest error is the one shown if both fail.
 */
/** The Remember me choice and the identity to fill in next time (never the password). */
export async function rememberedSignIn(): Promise<{ remember: boolean; identity: string }> {
  const [remember, identity] = await Promise.all([tokenStorage.get('remember'), tokenStorage.get('lastIdentity')]);
  return { remember: remember !== '0', identity: remember === '0' ? '' : (identity ?? '') };
}

async function saveRememberChoice(remember: boolean, identity: string): Promise<void> {
  await tokenStorage.set('remember', remember ? '1' : '0');
  if (remember) await tokenStorage.set('lastIdentity', identity);
  else await tokenStorage.remove('lastIdentity');
}

export async function signIn(identity: string, password: string, { staffOnly = false, remember = true } = {}): Promise<'guest' | 'staff'> {
  const id = identity.trim();
  // Decided before any token is written: with Remember me off the session never reaches the device's storage.
  tokenStorage.setPersistSession(remember);
  const kind = await signInEither(id, password, staffOnly);
  await saveRememberChoice(remember, id);
  return kind;
}

async function signInEither(id: string, password: string, staffOnly: boolean): Promise<'guest' | 'staff'> {
  if (staffOnly || !id.includes('@')) {
    await signInStaff(id, password);
    return 'staff';
  }
  try {
    await signInGuest(id, password);
    return 'guest';
  } catch (guestErr) {
    try {
      await signInStaff(id, password);
      return 'staff';
    } catch (staffErr) {
      // An owner account is refused for its own reason, not as a wrong password.
      if (staffErr instanceof OwnerAccountError) throw staffErr;
      throw guestErr;
    }
  }
}

export async function signUpGuest(input: { email: string; password: string; full_name?: string; phone?: string }): Promise<void> {
  tokenStorage.setPersistSession(true);
  await enterGuest(await guestSignUp({ ...input, email: input.email.trim() }));
}

/**
 * The server invalidates the old token, so the returned one replaces it at once and the person is unblocked even if
 * the follow-up /me fails. /me then reloads page access, which the change-password response leaves out.
 */
export async function changeStaffPassword(currentPassword: string, newPassword: string): Promise<void> {
  const result = await staffChangePassword(currentPassword, newPassword);
  await tokenStorage.set('staffToken', result.token);
  const previous = useSession.getState().staffUser;
  const changed = { ...result.user, page_access: result.user.page_access ?? previous?.page_access ?? null };
  await rememberStaffUser(changed);
  set({ staffUser: changed, mustChangePassword: false });
  try {
    const user = await staffMe();
    await rememberStaffUser(user);
    set({ staffUser: user });
  } catch {
    // Kept as above; the next successful restore reloads the profile.
  }
}

/**
 * Reload the staff profile (role and per-user page access), so permission changes made on the website reach
 * the app without a new build. A 401 ends the session through the API layer; other failures keep what we have.
 */
export async function refreshStaffUser(): Promise<void> {
  if (useSession.getState().status !== 'staff') return;
  const startedIn = epoch;
  const user = await staffMe();
  if (startedIn !== epoch || useSession.getState().status !== 'staff') return;
  await rememberStaffUser(user);
  set({ staffUser: user, offline: false });
}

/** ok: new tokens stored · rejected: the server refused the refresh token (session over) · unavailable: try later. */
type RefreshOutcome = 'ok' | 'rejected' | 'unavailable';
let refreshing: Promise<RefreshOutcome> | null = null;

/** One refresh at a time: concurrent 401s all wait for the same call. */
function refreshGuestTokens(): Promise<RefreshOutcome> {
  refreshing ??= (async (): Promise<RefreshOutcome> => {
    const startedIn = epoch;
    try {
      const refreshToken = await tokenStorage.get('guestRefresh');
      if (!refreshToken) return 'rejected';
      const next = await guestRefresh(refreshToken);
      if (startedIn !== epoch) return 'unavailable'; // signed out or switched account meanwhile: discard
      await tokenStorage.set('guestAccess', next.accessToken);
      await tokenStorage.set('guestRefresh', next.refreshToken);
      return 'ok';
    } catch (e) {
      const { kind } = toApiError(e);
      // Only a refused refresh token ends the session; network trouble, 5xx and 429 keep it for the next try.
      return kind === 'auth' || kind === 'validation' ? 'rejected' : 'unavailable';
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Re-check the stored session with the server. Only a 401 ends it; anything else keeps it (offline). */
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
      } else if (err.kind === 'auth') {
        if (useSession.getState().status !== 'signedOut') await signOut('expired');
      } else {
        // Offline, timeout, 5xx, rate limit…: keep the session with the last known profile; the next call decides.
        const cached = await tokenStorage.get('staffUser');
        set({ status: 'staff', staffUser: cached ? (JSON.parse(cached) as StaffUser) : null, offline: true });
      }
    }
    return;
  }
  if (guestToken) {
    // The guest token is checked on its first real request; refresh runs there if it has expired.
    const cached = await tokenStorage.get('guestUser');
    set({ status: 'guest', guestUser: cached ? (JSON.parse(cached) as GuestSession['user']) : null, offline: false });
    return;
  }
  set({ status: 'signedOut', signedOutReason: null });
}

/** Connects the API client to the session. Call once at start-up (root layout). */
export function installSession(): void {
  setForbiddenHandler(() => {
    if (useSession.getState().status === 'staff') refreshStaffUser().catch(() => {});
  });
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
        const outcome = await refreshGuestTokens();
        if (outcome === 'ok') return true;
        if (outcome === 'rejected') await signOut('expired');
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
