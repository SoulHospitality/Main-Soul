import { ApiError } from './errors';
import { createQueryClient, setForbiddenHandler } from './query-client';

describe('a 403 reloads the staff profile', () => {
  afterEach(() => setForbiddenHandler(null));

  it('from a refused action, at most once every 10 seconds; other errors are ignored', async () => {
    jest.useFakeTimers({ now: 1_000_000 });
    const handler = jest.fn();
    setForbiddenHandler(handler);
    const qc = createQueryClient();
    const refuse = (kind: 'forbidden' | 'server') => qc.getMutationCache().build(qc, { mutationFn: async () => Promise.reject(new ApiError('no', { kind })) }).execute(undefined).catch(() => {});
    await refuse('server');
    expect(handler).not.toHaveBeenCalled();
    await refuse('forbidden');
    await refuse('forbidden');
    expect(handler).toHaveBeenCalledTimes(1);
    jest.setSystemTime(1_000_000 + 10_001);
    await refuse('forbidden');
    expect(handler).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });
});
