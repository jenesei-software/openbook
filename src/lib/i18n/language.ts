import { type AppLocale, normalizeLocale } from './detect-locale';

export type BookLanguage = AppLocale | (string & {});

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
  const normalized = normalizeLocale(code) ?? code;
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(normalized);
    if (name && name !== normalized) {
      return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
    }
  } catch {
    // Unknown language tags fall back to their raw code.
  }
  return normalized.toUpperCase();
}
