import { act, renderHook } from '@testing-library/react-native';
import { I18nManager } from 'react-native';
import { formatMoney, isRtl, translate, useI18n, useT } from '@/i18n';

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

describe('i18n', () => {
  it('translates in English and Arabic, with values filled in', () => {
    expect(translate('en', 'explore.results', { count: 3 })).toBe('3 stays');
    expect(translate('ar', 'common.signIn')).toBe('تسجيل الدخول');
  });

  it('falls back to English, then to the key, when a translation is missing', () => {
    expect(translate('ar', '__test.onlyEnglish' as never)).toBe('__test.onlyEnglish');
    expect(translate('en', 'no.such.key' as never)).toBe('no.such.key');
  });

  it('Arabic is right-to-left', () => {
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('en')).toBe(false);
  });

  it('switching language updates t() and asks for RTL', async () => {
    const forceRTL = jest.spyOn(I18nManager, 'forceRTL').mockImplementation(() => {});
    const { result } = await renderHook(() => useT());
    expect(result.current('common.signIn')).toBe('Sign in');
    await act(() => useI18n.getState().setLanguage('ar'));
    expect(result.current('common.signIn')).toBe('تسجيل الدخول');
    expect(forceRTL).toHaveBeenCalledWith(true);
    await act(() => useI18n.getState().setLanguage('en'));
  });

  it('formats money with the currency the server sent', () => {
    expect(formatMoney(31750, 'EGP', 'en')).toBe('EGP 31,750');
    expect(formatMoney(null, 'EGP', 'en')).toBe('');
  });
});
