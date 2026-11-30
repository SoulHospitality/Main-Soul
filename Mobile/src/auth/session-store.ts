import { create } from 'zustand';
import type { GuestUser } from '@/api/endpoints/auth';
import type { StaffUser } from '@/api/endpoints/staff';

export type SessionStatus = 'restoring' | 'signedOut' | 'guest' | 'staff';
export type AppMode = 'guest' | 'staff';
export type SignedOutReason = 'manual' | 'expired' | 'owner' | null;

export interface SessionState {
  status: SessionStatus;
  /** Which side of the app the person chose on the welcome screen (guests browse while signed out). */
  mode: AppMode | null;
  staffUser: StaffUser | null;
  guestUser: GuestUser | null;
  mustChangePassword: boolean;
  signedOutReason: SignedOutReason;
  /** Session kept from storage but not re-checked with the server yet (no connection at launch). */
  offline: boolean;
}

/**
 * Session state only: who is signed in and in which mode. No tokens (those stay in secure storage) and no server
 * data (that lives in TanStack Query). Not persisted.
 */
export const useSession = create<SessionState>()(() => ({
  status: 'restoring',
  mode: null,
  staffUser: null,
  guestUser: null,
  mustChangePassword: false,
  signedOutReason: null,
  offline: false,
}));
