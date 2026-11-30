import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError, type ApiErrorKind } from './errors';

const RETRYABLE: ApiErrorKind[] = ['network', 'timeout', 'server'];

/** Retry only what might succeed on a second try; anything the server refused (4xx) is final. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  return error instanceof ApiError && RETRYABLE.includes(error.kind);
}

let onForbidden: (() => void) | null = null;
let lastForbidden = 0;

/**
 * Registered by the session layer: a 403 on any query or action means this person's access may have changed,
 * so their profile (role and page access) is reloaded. At most once every 10 s, so a screen full of refused
 * requests can't start a loop.
 */
export function setForbiddenHandler(handler: (() => void) | null): void {
  onForbidden = handler;
}

function reportError(error: unknown) {
  if (!(error instanceof ApiError) || error.kind !== 'forbidden' || !onForbidden) return;
  const now = Date.now();
  if (now - lastForbidden < 10_000) return;
  lastForbidden = now;
  onForbidden();
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({ onError: reportError }),
    mutationCache: new MutationCache({ onError: reportError }),
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 10 * 60_000, retry: shouldRetry, refetchOnWindowFocus: true },
      mutations: { retry: false },
    },
  });
}

/** The app's single cache. Cleared on sign-out and when switching between guest and staff. */
export const queryClient = createQueryClient();
