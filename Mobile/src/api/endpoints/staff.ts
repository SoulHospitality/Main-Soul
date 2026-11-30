import { api } from '../client';

/** `GET /api/staff/auth/me` → `user` (Server/src/routes/staffAuth.js#toPublicUser). Salary fields are not used. */
export interface StaffUser {
  id: number;
  username: string | null;
  email: string | null;
  full_name: string | null;
  role: string;
  is_active?: number | boolean;
  is_first_login?: number | boolean;
  staff_code?: string | null;
  petty_cash_location?: string | null;
  /** Per-user page map; null = follows the role. Read by the shared PMS permission rules. */
  page_access?: Record<string, { level: 'read' | 'write'; scope?: string }> | null;
}

export interface StaffLoginResult {
  token: string;
  user: StaffUser;
  forcePasswordChange: boolean;
}

export async function staffLogin(identity: string, password: string): Promise<StaffLoginResult> {
  const { data } = await api.post<StaffLoginResult>('/staff/auth/login', { identity, password });
  return data;
}

export async function staffMe(): Promise<StaffUser> {
  const { data } = await api.get<{ user: StaffUser }>('/staff/auth/me');
  return data.user;
}

/** The server invalidates the old token on success; the returned token must replace it. */
export async function staffChangePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: boolean; user: StaffUser; token: string }> {
  const { data } = await api.patch('/staff/auth/change-password', { currentPassword, newPassword });
  return data;
}
