import { getDb } from './db';

const SEEDED_KEY = 'openbook_local_sample_seeded';
const SAMPLE_FILE_NAME = 'The Great Gatsby.epub';

let seeding: Promise<void> | null = null;

function hasSeeded(): boolean {
  try {
    return window.localStorage.getItem(SEEDED_KEY) === '1';
  } catch {
    return false;
  }
}

function markSeeded(): void {
  try {
    window.localStorage.setItem(SEEDED_KEY, '1');
  } catch {
    // Ignore storage failures; the local-library check still prevents duplicates.
  }
}

/**
 * Adds the bundled public-domain sample EPUB once for a fresh local library.
 * Existing local libraries and users who already received the sample are left untouched.
 */
export function ensureDefaultLocalBook(): Promise<void> {
  if (typeof window === 'undefined' || hasSeeded()) return Promise.resolve();
  if (seeding) return seeding;

  seeding = (async () => {
    const db = getDb();
    const hasLocalBooks = [...db.items.values()].some((item) => item.source === 'local');
    if (hasLocalBooks) {
      markSeeded();
      return;
    }

    const response = await fetch(`${import.meta.env.BASE_URL}books/the-great-gatsby.epub?v=${__APP_VERSION__}`);
    if (!response.ok) return;
    const blob = await response.blob();
    const file = new File([blob], SAMPLE_FILE_NAME, { type: 'application/epub+zip' });
    const { importLocalBook } = await import('./local-library');
    await importLocalBook(file, null);
    markSeeded();
  })()
    .catch(() => {
      // Offline or storage failure: try again on the next local-mode entry.
    })
    .finally(() => {
      seeding = null;
    });

  return seeding;
}
