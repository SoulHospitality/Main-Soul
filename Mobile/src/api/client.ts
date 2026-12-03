import { Platform } from 'react-native';
import { create, type AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { env } from '@/config/env';
import { toApiError } from './errors';

/**
 * The session layer registers these at start-up (src/auth). Keeping them as a hook point means the API client
 * never imports the session store, and token values never live anywhere but secure storage.
 */
export interface AuthConfig {
  /** Token of the signed-in mode (staff or guest), or null when signed out. */
  getAccessToken: () => Promise<string | null>;
  /** Called once per failed request on 401. Return true if a fresh token is now stored and the call should retry. */
  onUnauthorized?: (error: AxiosError) => Promise<boolean>;
  /** Called when the server answers 423 (staff must change their password first). */
  onPasswordChangeRequired?: () => void;
}

const DEFAULT_AUTH: AuthConfig = { getAccessToken: async () => null };
let auth: AuthConfig = DEFAULT_AUTH;

export function configureAuth(config: AuthConfig): void {
  auth = config;
}

export function resetAuthConfig(): void {
  auth = DEFAULT_AUTH;
}

type Logger = ((line: string) => void) | null;
// Development only: method, path, status and time. Never headers or bodies, so tokens and passwords never reach logs.
let logger: Logger = __DEV__ && env.appEnv === 'development' ? (line) => console.log(line) : null;

export function setRequestLogger(next: Logger): void {
  logger = next;
}

/** Calls whose own 401 means "wrong credentials", not "session expired". */
const NO_RECOVERY = /^\/?(auth\/(sign-in|sign-up|refresh|login)|staff\/auth\/login)\b/;

interface Meta {
  startedAt?: number;
  retried?: boolean;
}
type ConfigWithMeta = InternalAxiosRequestConfig & { meta?: Meta };

export const api = create({
  baseURL: `${env.apiUrl}/api`,
  timeout: 20_000,
  // On phones the app says so (X-Soul-Client: app): clock-in accepts it as a phone. Not on web, where the
  // extra header would need a CORS preflight the server doesn't allow.
  headers: Platform.OS === 'web' ? { Accept: 'application/json' } : { Accept: 'application/json', 'X-Soul-Client': 'app' },
});

api.interceptors.request.use(async (config: ConfigWithMeta) => {
  config.meta = { ...config.meta, startedAt: Date.now() };
  const token = await auth.getAccessToken();
  if (token) config.headers.set('Authorization', `Bearer ${token}`);
  else config.headers.delete('Authorization');
  return config;
});

function log(config: ConfigWithMeta | undefined, status: number | string): void {
  if (!logger || !config) return;
  const ms = config.meta?.startedAt ? Date.now() - config.meta.startedAt : 0;
  logger(`[api] ${(config.method ?? 'get').toUpperCase()} ${config.url ?? ''} → ${status} (${ms} ms)`);
}

api.interceptors.response.use(
  (response) => {
    log(response.config as ConfigWithMeta, response.status);
    return response;
  },
  async (error: AxiosError) => {
    const config = error.config as ConfigWithMeta | undefined;
    const status = error.response?.status;
    log(config, status ?? error.code ?? 'no response');

    if (status === 401 && config && !config.meta?.retried && !NO_RECOVERY.test(config.url ?? '') && auth.onUnauthorized) {
      config.meta = { ...config.meta, retried: true };
      const recovered = await auth.onUnauthorized(error).catch(() => false);
      if (recovered) return api.request(config as AxiosRequestConfig);
    }
    if (status === 423) auth.onPasswordChangeRequired?.();
    throw toApiError(error);
  },
);
