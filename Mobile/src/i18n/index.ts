import { useCallback } from 'react';
import { I18nManager } from 'react-native';
import { create } from 'zustand';
import { tokenStorage } from '@/auth/token-storage';
import { ar } from './ar';
import { en } from './en';
import type { Dictionary, Language, TranslationKey } from './types';

export type { Language, TranslationKey } from './types';

const DICTIONARIES: Record<Language, Dictionary> = { en, ar };

function lookup(dict: Dictionary, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/** The string for `key` in `lang`, falling back to English and then to the key itself. */
export function translate(lang: Language, key: TranslationKey, params?: Record<string, string | number>): string {
  const text = lookup(DICTIONARIES[lang], key) ?? lookup(en, key) ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (params[name] === undefined ? m : String(params[name])));
}

export const isRtl = (lang: Language) => lang === 'ar';

interface I18nState {
  language: Language;
  setLanguage: (lang: Language) => Promise<void>;
  /** True after switching to a language whose direction differs from the running layout (needs a restart). */
  restartForDirection: boolean;
}

/** UI language. The choice is kept on the device (not secret); the layout direction follows after a restart. */
export const useI18n = create<I18nState>()((set) => ({
  language: I18nManager.isRTL ? 'ar' : 'en',
  restartForDirection: false,
  async setLanguage(lang) {
    set({ language: lang, restartForDirection: I18nManager.isRTL !== isRtl(lang) });
    I18nManager.allowRTL(isRtl(lang));
    I18nManager.forceRTL(isRtl(lang));
    await tokenStorage.set('language', lang).catch(() => {});
  },
}));

/** Load the saved language once at start-up. */
export async function loadLanguage(): Promise<void> {
  const saved = await tokenStorage.get('language').catch(() => null);
  if (saved === 'ar' || saved === 'en') useI18n.setState({ language: saved, restartForDirection: I18nManager.isRTL !== isRtl(saved) });
}

export function useT() {
  const language = useI18n((s) => s.language);
  return useCallback((key: TranslationKey, params?: Record<string, string | number>) => translate(language, key, params), [language]);
}

const LOCALES: Record<Language, string> = { en: 'en-GB', ar: 'ar-EG' };

/** Server amounts are shown as sent, with the server's currency; never recalculated. */
export function formatMoney(amount: number | string | null | undefined, currency: string | null | undefined, lang: Language): string {
  if (amount === null || amount === undefined || amount === '') return '';
  const n = Number(amount);
  if (!Number.isFinite(n)) return '';
  const number = new Intl.NumberFormat(LOCALES[lang], { maximumFractionDigits: 0 }).format(n);
  return `${currency || 'EGP'} ${number}`;
}

/** A calendar date (YYYY-MM-DD) shown in the UI language, without time-zone shifts. */
export function formatDate(iso: string | null | undefined, lang: Language, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Intl.DateTimeFormat(LOCALES[lang], { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function useFormat() {
  const language = useI18n((s) => s.language);
  return {
    language,
    money: (amount: number | string | null | undefined, currency?: string | null) => formatMoney(amount, currency, language),
    date: (iso: string | null | undefined, opts?: Intl.DateTimeFormatOptions) => formatDate(iso, language, opts),
  };
}
