/**
 * Typed app configuration from EXPO_PUBLIC_* variables. These values are bundled into the app and visible to
 * anyone who has it, so they must never hold secrets: only the API address and the environment name.
 */
export type AppEnv = 'development' | 'preview' | 'production';

export interface Env {
  /** Origin of the existing Express server, without a trailing slash and without /api. */
  apiUrl: string;
  appEnv: AppEnv;
  /** Offer card payment (Paymob). Off until Paymob is configured on the server; the server still decides every payment. */
  cardPayments: boolean;
}

const APP_ENVS: readonly AppEnv[] = ['development', 'preview', 'production'];
const DEFAULT_API_URL = 'https://soulhospitality.co';

export function readEnv(source: Record<string, string | undefined>): Env {
  const rawUrl = (source.EXPO_PUBLIC_API_URL ?? '').trim() || DEFAULT_API_URL;
  const apiUrl = rawUrl.replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(apiUrl)) {
    throw new Error(`EXPO_PUBLIC_API_URL must be an http(s) address, got "${rawUrl}"`);
  }
  if (/\/api$/i.test(apiUrl)) {
    throw new Error('EXPO_PUBLIC_API_URL must be the server address without /api');
  }
  const rawEnv = (source.EXPO_PUBLIC_APP_ENV ?? '').trim() || 'development';
  if (!APP_ENVS.includes(rawEnv as AppEnv)) {
    throw new Error(`EXPO_PUBLIC_APP_ENV must be one of ${APP_ENVS.join(', ')}, got "${rawEnv}"`);
  }
  return { apiUrl, appEnv: rawEnv as AppEnv, cardPayments: (source.EXPO_PUBLIC_CARD_PAYMENTS ?? '').trim() === 'on' };
}

// Expo inlines EXPO_PUBLIC_* only when they are read by their full static name.
export const env: Env = readEnv({
  EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
  EXPO_PUBLIC_APP_ENV: process.env.EXPO_PUBLIC_APP_ENV,
  EXPO_PUBLIC_CARD_PAYMENTS: process.env.EXPO_PUBLIC_CARD_PAYMENTS,
});
