import { type AppLocale, DEFAULT_LOCALE, LOCALES } from './locales';

export type { AppLocale } from './locales';
export { DEFAULT_LOCALE } from './locales';

const lookup = new Map<string, AppLocale>();
for (const locale of LOCALES) {
  lookup.set(locale.code.toLowerCase(), locale.code);
  for (const alias of locale.aliases) lookup.set(alias.toLowerCase(), locale.code);
}

/** Normalizes supported locale tags, browser variants, legacy codes and common aliases. */
export function normalizeLocale(value: unknown): AppLocale | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replaceAll('_', '-').toLowerCase();
  if (!normalized) return null;
  const exact = lookup.get(normalized);
  if (exact) return exact;
  const primary = normalized.split('-')[0];
  return primary ? (lookup.get(primary) ?? null) : null;
}

/** Resolves the first supported locale from the browser's ordered language list. */
export function detectLocale(languages: readonly string[] | null | undefined): AppLocale {
  for (const tag of languages ?? []) {
    const locale = normalizeLocale(tag);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}
