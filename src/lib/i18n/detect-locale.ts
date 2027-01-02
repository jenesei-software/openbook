export type AppLocale = 'ru' | 'en';

const DEFAULT_LOCALE: AppLocale = 'ru';

/** Resolves the first supported locale from the browser's ordered language list. */
export function detectLocale(languages: readonly string[] | null | undefined): AppLocale {
  for (const tag of languages ?? []) {
    const normalized = tag.trim().toLowerCase().replaceAll('_', '-');
    if (!normalized) continue;
    const primary = normalized.split('-')[0];
    if (primary === 'ru') return 'ru';
    if (primary === 'en') return 'en';
  }
  return DEFAULT_LOCALE;
}
