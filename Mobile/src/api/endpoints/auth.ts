import { api } from '../client';

/** Guest accounts (Server/src/routes/auth.js, local `profiles` path in production). */
export interface GuestUser {
  id: string;
  email: string;
  phone?: string | null;
  user_metadata?: { full_name?: string | null };
}

export interface GuestSession {
  user: GuestUser;
  accessToken: string;
  refreshToken: string;
}

export interface GuestProfile {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  soul_points?: number | null;
  created_at?: string;
}

export async function guestSignIn(email: string, password: string): Promise<GuestSession> {
  const { data } = await api.post<GuestSession>('/auth/sign-in', { email, password });
  return data;
}

export async function guestSignUp(input: { email: string; password: string; full_name?: string; phone?: string }): Promise<GuestSession> {
  const { data } = await api.post<GuestSession>('/auth/sign-up', input);
  return data;
}

export async function guestRefresh(refreshToken: string): Promise<{ accessToken: string; refreshToken: string }> {
  const { data } = await api.post<{ accessToken: string; refreshToken: string }>('/auth/refresh', { refreshToken });
  return data;
}

export async function guestMe(): Promise<{ user: { id: string; email: string }; profile: GuestProfile | null }> {
  const { data } = await api.get('/auth/me');
  return data;
}
