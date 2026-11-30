import { QueryClient } from '@tanstack/react-query';
import { ApiError, type ApiErrorKind } from './errors';

const RETRYABLE: ApiErrorKind[] = ['network', 'timeout', 'server'];

/** Retry only what might succeed on a second try; anything the server refused (4xx) is final. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  return error instanceof ApiError && RETRYABLE.includes(error.kind);
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 10 * 60_000, retry: shouldRetry, refetchOnWindowFocus: true },
      mutations: { retry: false },
    },
  });
}

/** The app's single cache. Cleared on sign-out and when switching between guest and staff. */
export const queryClient = createQueryClient();
