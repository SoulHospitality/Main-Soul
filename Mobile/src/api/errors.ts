import { isAxiosError } from 'axios';

export type ApiErrorKind =
  | 'network' // no response (offline, DNS, server down)
  | 'timeout'
  | 'validation' // 400
  | 'auth' // 401
  | 'forbidden' // 403
  | 'notFound' // 404
  | 'conflict' // 409
  | 'passwordChange' // 423: staff must change their password first
  | 'rateLimited' // 429
  | 'server' // 5xx
  | 'unknown';

/** One error type for every API failure; `message` is safe to show (the server's own wording). */
export class ApiError extends Error {
  readonly status?: number;
  readonly kind: ApiErrorKind;
  readonly requestId?: string;

  constructor(message: string, opts: { kind: ApiErrorKind; status?: number; requestId?: string }) {
    super(message);
    this.name = 'ApiError';
    this.kind = opts.kind;
    this.status = opts.status;
    this.requestId = opts.requestId;
  }
}

const BY_STATUS: Record<number, ApiErrorKind> = {
  400: 'validation',
  401: 'auth',
  403: 'forbidden',
  404: 'notFound',
  409: 'conflict',
  422: 'validation',
  423: 'passwordChange',
  429: 'rateLimited',
};

const FALLBACK_MESSAGE: Record<ApiErrorKind, string> = {
  network: 'No connection to Soul Hospitality. Check your internet and try again.',
  timeout: 'The server took too long to answer. Try again.',
  validation: 'Some details are not valid.',
  auth: 'Please sign in again.',
  forbidden: "Your account doesn't have access to this.",
  notFound: "This isn't available any more.",
  conflict: 'This changed in the meantime. Refresh and try again.',
  passwordChange: 'Change your password to continue.',
  rateLimited: 'Too many attempts. Wait a few minutes and try again.',
  server: 'Something went wrong on our side. Try again in a moment.',
  unknown: 'Something went wrong. Try again.',
};

export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (isAxiosError(e)) {
    if (e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT') {
      return new ApiError(FALLBACK_MESSAGE.timeout, { kind: 'timeout' });
    }
    if (!e.response) return new ApiError(FALLBACK_MESSAGE.network, { kind: 'network' });
    const status = e.response.status;
    const kind: ApiErrorKind = BY_STATUS[status] ?? (status >= 500 ? 'server' : 'unknown');
    const body = (e.response.data ?? {}) as { error?: unknown; request_id?: unknown };
    const message = typeof body.error === 'string' && body.error.trim() ? body.error : FALLBACK_MESSAGE[kind];
    const requestId = typeof body.request_id === 'string' ? body.request_id : undefined;
    return new ApiError(message, { kind, status, requestId });
  }
  return new ApiError(FALLBACK_MESSAGE.unknown, { kind: 'unknown' });
}
