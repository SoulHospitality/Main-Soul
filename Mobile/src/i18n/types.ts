import type { en } from './en';

type Widen<T> = { [K in keyof T]?: T[K] extends string ? string : Widen<T[K]> };

/** Every translation follows the English structure; missing entries fall back to English. */
export type Dictionary = Widen<typeof en>;

type Join<K, P> = K extends string ? (P extends string ? `${K}.${P}` : never) : never;
type Paths<T> = { [K in keyof T]: T[K] extends string ? K : Join<K, Paths<T[K]>> }[keyof T];

export type TranslationKey = Paths<typeof en>;
export type Language = 'en' | 'ar';
