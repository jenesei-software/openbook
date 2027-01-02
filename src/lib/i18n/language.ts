import { type AppLocale, normalizeLocale } from './detect-locale';

export type BookLanguage = 'ru-RU' | 'en-US' | (string & {});

/**
 * Best-effort book language:
 * 1) Jellyfin metadata when the server provides it;
 * 2) otherwise detected from the script of the title/description
 *    (Cyrillic vs Latin), since Jellyfin does not expose language for books in most libraries.
 */
export function detectLanguage(item: {
  name?: string | null;
  overview?: string | null;
  language?: string | null;
}): BookLanguage | null {
  const meta = (item.language ?? '').trim();
  if (meta) {
    const normalized = normalizeLocale(meta);
    if (normalized) return normalized;
    const code = meta.toLowerCase().slice(0, 2);
    return code || null;
  }
  const text = `${item.name ?? ''} ${item.overview ?? ''}`;
  const cyrillic = (text.match(/[А-Яа-яЁё]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (cyrillic === 0 && latin === 0) return null;
  return cyrillic >= latin * 0.5 ? 'ru-RU' : 'en-US';
}

export function languageLabel(code: string, locale: AppLocale): string {
  const normalized = normalizeLocale(code);
  if (normalized === 'ru-RU') return locale === 'ru-RU' ? 'Русский' : 'Russian';
  if (normalized === 'en-US') return locale === 'ru-RU' ? 'Английский' : 'English';
  return code.toUpperCase();
}
