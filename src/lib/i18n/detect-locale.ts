export type AppLocale = 'ru-RU' | 'en-US';

export const DEFAULT_LOCALE: AppLocale = 'ru-RU';

/** Normalizes supported locale tags, including legacy `ru` / `en` values and region variants. */
export function normalizeLocale(value: unknown): AppLocale | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replaceAll('_', '-').toLowerCase();
  if (!normalized) return null;
  const primary = normalized.split('-')[0];
  if (primary === 'ru') return 'ru-RU';
  if (primary === 'en') return 'en-US';
  return null;
}

/** Resolves the first supported locale from the browser's ordered language list. */
export function detectLocale(languages: readonly string[] | null | undefined): AppLocale {
  for (const tag of languages ?? []) {
    const locale = normalizeLocale(tag);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}
