import { readEnv } from './env';

describe('readEnv', () => {
  it('defaults to the production API when nothing is set', () => {
    expect(readEnv({})).toEqual({ apiUrl: 'https://soulhospitality.co', appEnv: 'development' });
  });

  it('removes a trailing slash from the API URL', () => {
    expect(readEnv({ EXPO_PUBLIC_API_URL: 'http://192.168.1.20:5000/' }).apiUrl).toBe('http://192.168.1.20:5000');
  });

  it('rejects an API URL that is not http(s)', () => {
    expect(() => readEnv({ EXPO_PUBLIC_API_URL: 'soulhospitality.co' })).toThrow(/EXPO_PUBLIC_API_URL/);
    expect(() => readEnv({ EXPO_PUBLIC_API_URL: 'ftp://soulhospitality.co' })).toThrow(/EXPO_PUBLIC_API_URL/);
  });

  it('rejects an API URL that already ends in /api', () => {
    expect(() => readEnv({ EXPO_PUBLIC_API_URL: 'https://soulhospitality.co/api' })).toThrow(/without \/api/);
  });

  it('accepts only the known app environments', () => {
    expect(readEnv({ EXPO_PUBLIC_APP_ENV: 'production' }).appEnv).toBe('production');
    expect(() => readEnv({ EXPO_PUBLIC_APP_ENV: 'staging' })).toThrow(/EXPO_PUBLIC_APP_ENV/);
  });
});
