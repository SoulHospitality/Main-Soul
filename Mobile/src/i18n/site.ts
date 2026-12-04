import { useCallback } from 'react';
import arSite from '@site/i18n/ar.json';
import enSite from '@site/i18n/en.json';
import { useI18n } from './index';

/**
 * The website's own guest copy (Client/src/i18n/*.json), read as-is so the app says exactly what the website
 * says: same headlines, labels and rules, in the guest's language. Same lookup as the website's LocaleContext:
 * the chosen language, then English, then the key itself; {{name}} placeholders are filled from vars.
 */
type Dict = Record<string, unknown>;
const DICTS: Record<'en' | 'ar', Dict> = { en: enSite as Dict, ar: arSite as Dict };

function lookup(dict: Dict, path: string): unknown {
  return path.split('.').reduce<unknown>((cur, k) => (cur && typeof cur === 'object' ? (cur as Dict)[k] : undefined), dict);
}

export function siteText(language: 'en' | 'ar', key: string, vars?: Record<string, string | number>): string {
  let value = lookup(DICTS[language], key);
  if (value == null) value = lookup(DICTS.en, key);
  if (typeof value !== 'string') return key;
  return value.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (vars?.[k] != null ? String(vars[k]) : `{{${k}}}`));
}

export type SiteT = (key: string, vars?: Record<string, string | number>) => string;

/** `st('home.findSoul')` → the website's text for that key in the current language. */
export function useSiteT(): SiteT {
  const { language } = useI18n();
  return useCallback((key, vars) => siteText(language, key, vars), [language]);
}

/** A structured value from the website copy (a policy's sections, a list of lines), in the guest's language. */
export function siteValue<T = unknown>(language: 'en' | 'ar', key: string): T | undefined {
  const value = lookup(DICTS[language], key);
  return (value ?? lookup(DICTS.en, key)) as T | undefined;
}

/** `sv<string[]>('deleteAccount.removed')` → the website's list for that key. */
export function useSiteValue() {
  const { language } = useI18n();
  return useCallback(<T,>(key: string) => siteValue<T>(language, key), [language]);
}
