export type BookLanguage = 'ru' | 'en' | (string & {});

/**
 * Best-effort book language:
 * 1) Jellyfin metadata when the server provides it;
 * 2) otherwise detected from the script of the title/description
 *    (Cyrillic vs Latin) — Jellyfin does not expose language for books in most libraries.
 */
export function detectLanguage(item: {
  name?: string | null;
  overview?: string | null;
  language?: string | null;
}): BookLanguage | null {
  const meta = (item.language ?? '').trim().toLowerCase();
  if (meta) {
    if (meta.startsWith('ru')) return 'ru';
    if (meta.startsWith('en')) return 'en';
    const code = meta.slice(0, 2);
    return code || null;
  }
  const text = `${item.name ?? ''} ${item.overview ?? ''}`;
  const cyrillic = (text.match(/[А-Яа-яЁё]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (cyrillic === 0 && latin === 0) return null;
  return cyrillic >= latin * 0.5 ? 'ru' : 'en';
}

export function languageLabel(code: string, locale: 'ru' | 'en'): string {
  if (code === 'ru') return locale === 'ru' ? 'Русский' : 'Russian';
  if (code === 'en') return locale === 'ru' ? 'Английский' : 'English';
  return code.toUpperCase();
}
