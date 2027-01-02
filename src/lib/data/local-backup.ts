import type { AnnotationKind, AnnotationRow, ItemRow, ProgressRow } from './db';
import { getDb } from './db';

const BACKUP_FORMAT = 'openbook-local-backup';
const BACKUP_VERSION = 1;

export interface LocalBackupAnnotation {
  id: string;
  kind: AnnotationKind;
  location: string;
  page: number | null;
  text: string;
  note: string;
  color: string;
  chapter: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface LocalBackupProgress {
  percent: number;
  location: string;
  page: number | null;
  pageCount: number | null;
  chapter: string | null;
  updatedAt: number;
}

export interface LocalBackupBook {
  id: string;
  name: string;
  authors: string[];
  format: ItemRow['format'];
  size: number;
  isFavorite: boolean;
  progress: LocalBackupProgress | null;
  annotations: LocalBackupAnnotation[];
}

export interface LocalBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  books: LocalBackupBook[];
}

export interface ImportLocalBackupResult {
  matchedBooks: number;
  skippedBooks: number;
  annotations: number;
  progress: number;
  favorites: number;
}

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : '';
}

function authorKey(value: unknown): string {
  if (!Array.isArray(value)) return '';
  return value.map(normalizeText).filter(Boolean).sort().join('|');
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function nullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function validAnnotationKind(value: unknown): value is AnnotationKind {
  return value === 'bookmark' || value === 'highlight' || value === 'note';
}

/** Builds a portable JSON backup of local-library reading data. Book files are not included. */
export function createLocalBackup(): LocalBackup {
  const db = getDb();
  const localItems = [...db.items.values()]
    .filter((item) => item.source === 'local')
    .sort((a, b) => a.sortName.localeCompare(b.sortName));
  const localIds = new Set(localItems.map((item) => item.id));
  const annotationsByItem = new Map<string, LocalBackupAnnotation[]>();

  for (const row of db.annotations.values()) {
    if (row.deleted || !localIds.has(row.itemId)) continue;
    const list = annotationsByItem.get(row.itemId) ?? [];
    list.push({
      id: row.id,
      kind: row.kind,
      location: row.location,
      page: row.page,
      text: row.text,
      note: row.note,
      color: row.color,
      chapter: row.chapter,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
    annotationsByItem.set(row.itemId, list);
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    books: localItems.map((item) => {
      const progress = db.progress.get(item.id);
      return {
        id: item.id,
        name: item.name,
        authors: item.authors,
        format: item.format,
        size: item.size,
        isFavorite: item.isFavorite,
        progress: progress
          ? {
              percent: progress.percent,
              location: progress.location,
              page: progress.page,
              pageCount: progress.pageCount,
              chapter: progress.chapter,
              updatedAt: progress.updatedAt,
            }
          : null,
        annotations: (annotationsByItem.get(item.id) ?? []).sort((a, b) => a.updatedAt - b.updatedAt),
      };
    }),
  };
}

export function downloadLocalBackup(): LocalBackup {
  const backup = createLocalBackup();
  const blob = new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `openbook-local-backup-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return backup;
}

export function parseLocalBackup(text: string): LocalBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Invalid backup file.');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('Invalid backup file.');
  const candidate = parsed as Partial<LocalBackup>;
  if (candidate.format !== BACKUP_FORMAT || candidate.version !== BACKUP_VERSION || !Array.isArray(candidate.books)) {
    throw new Error('Unsupported backup file.');
  }
  return candidate as LocalBackup;
}

function findTargetBook(db: ReturnType<typeof getDb>, book: LocalBackupBook): ItemRow | undefined {
  const localItems = [...db.items.values()].filter((item) => item.source === 'local');
  const exact = localItems.find((item) => item.id === book.id);
  if (exact) return exact;

  const name = normalizeText(book.name);
  const format = book.format;
  const candidates = localItems.filter((item) => item.format === format && normalizeText(item.name) === name);
  if (candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0];

  const authors = authorKey(book.authors);
  const scored = candidates.map((item) => ({
    item,
    score:
      (book.size > 0 && item.size === book.size ? 100 : 0) +
      (authors && authorKey(item.authors) === authors ? 10 : 0) +
      (normalizeText(book.authors?.[0]) && normalizeText(book.authors?.[0]) === normalizeText(item.authors?.[0])
        ? 5
        : 0),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.item;
}

/** Merges exported reading data into matching local books without replacing newer local state. */
export function importLocalBackupText(text: string): ImportLocalBackupResult {
  const backup = parseLocalBackup(text);
  const db = getDb();
  const result: ImportLocalBackupResult = {
    matchedBooks: 0,
    skippedBooks: 0,
    annotations: 0,
    progress: 0,
    favorites: 0,
  };

  for (const book of backup.books) {
    if (!book || typeof book !== 'object' || !stringValue(book.name) || !stringValue(book.format)) continue;
    const target = findTargetBook(db, book);
    if (!target) {
      result.skippedBooks += 1;
      continue;
    }
    result.matchedBooks += 1;

    if (book.isFavorite && !target.isFavorite) {
      db.items.update(target.id, (draft) => {
        draft.isFavorite = true;
        draft.updatedAt = Date.now();
      });
      result.favorites += 1;
    }

    if (book.progress && typeof book.progress === 'object') {
      const incoming = book.progress;
      const updatedAt = Number(incoming.updatedAt) || 0;
      const existing = db.progress.get(target.id);
      if (!existing || updatedAt > existing.updatedAt) {
        const clamped = Math.max(0, Math.min(1, Number(incoming.percent) || 0));
        const row: ProgressRow = {
          itemId: target.id,
          percent: clamped,
          location: stringValue(incoming.location),
          page: nullableNumber(incoming.page),
          pageCount: nullableNumber(incoming.pageCount),
          chapter: nullableString(incoming.chapter),
          updatedAt: updatedAt || Date.now(),
          syncedAt: 0,
        };
        if (existing) {
          db.progress.update(target.id, (draft) => {
            Object.assign(draft, row);
          });
        } else {
          db.progress.insert(row);
        }
        const current = db.items.get(target.id);
        if (current && clamped >= 0.995 !== current.played) {
          db.items.update(target.id, (draft) => {
            draft.played = clamped >= 0.995;
          });
        }
        result.progress += 1;
      }
    }

    const annotations = Array.isArray(book.annotations) ? book.annotations : [];
    for (const annotation of annotations) {
      if (!annotation || typeof annotation !== 'object' || !validAnnotationKind(annotation.kind)) continue;
      const location = stringValue(annotation.location);
      if (!location) continue;
      const updatedAt = Number(annotation.updatedAt) || Date.now();
      const createdAt = Number(annotation.createdAt) || updatedAt;
      const row: AnnotationRow = {
        id: stringValue(annotation.id) || crypto.randomUUID(),
        itemId: target.id,
        kind: annotation.kind,
        location,
        page: nullableNumber(annotation.page),
        text: stringValue(annotation.text),
        note: stringValue(annotation.note),
        color: stringValue(annotation.color),
        chapter: nullableString(annotation.chapter),
        createdAt,
        updatedAt,
        deleted: false,
        syncedAt: 0,
      };

      const existing = db.annotations.get(row.id);
      if (existing) {
        if (existing.itemId === target.id) {
          if (existing.updatedAt >= row.updatedAt) continue;
          db.annotations.update(row.id, (draft) => {
            Object.assign(draft, row);
          });
        } else {
          row.id = crypto.randomUUID();
          while (db.annotations.has(row.id)) row.id = crypto.randomUUID();
          db.annotations.insert(row);
        }
      } else {
        db.annotations.insert(row);
      }
      result.annotations += 1;
    }
  }

  return result;
}
