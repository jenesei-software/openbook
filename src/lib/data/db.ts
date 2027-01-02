import {
  createCollection,
  createIndexedDB,
  indexedDBCollectionOptions,
  localStorageCollectionOptions,
} from '@tanstack/db';
import type { BookFormat } from '../jellyfin/types';

export type ItemSource = 'jellyfin' | 'local';

export interface ItemRow {
  id: string;
  source?: ItemSource;
  localFile?: string;
  localCoverFile?: string;
  name: string;
  sortName: string;
  authors: string[];
  overview: string;
  year: number | null;
  genres: string[];
  format: BookFormat;
  language: string | null;
  container: string;
  path: string;
  size: number;
  etag: string;
  imageTag: string | null;
  backdropTag: string | null;
  dateCreated: string;
  parentId: string | null;
  isFavorite: boolean;
  played: boolean;
  serverPercent: number;
  serverTicks: number;
  lastPlayedDate: string | null;
  seriesName: string | null;
  indexNumber: number | null;
  updatedAt: number;
}

export interface FolderRow {
  id: string;
  source?: ItemSource;
  name: string;
  sortName: string;
  parentId: string | null;
  isLibrary: boolean;
  childCount: number;
  imageTag: string | null;
  collectionType: string | null;
  updatedAt: number;
}

export type ProgressLocation = string;

export interface ProgressRow {
  itemId: string;
  percent: number;
  location: ProgressLocation;
  page: number | null;
  pageCount: number | null;
  chapter: string | null;
  updatedAt: number;
  syncedAt: number;
}

export type AnnotationKind = 'bookmark' | 'highlight' | 'note';

export interface AnnotationRow {
  id: string;
  itemId: string;
  kind: AnnotationKind;
  location: string;
  page: number | null;
  text: string;
  note: string;
  color: string;
  chapter: string | null;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
  syncedAt: number;
}

export type DownloadStatus = 'queued' | 'downloading' | 'done' | 'error' | 'missing';

export interface CollectionRow {
  id: string;
  name: string;
  sortName: string;
  overview: string;
  imageTag: string | null;
  itemIds: string[];
  updatedAt: number;
}

export interface DownloadRow {
  itemId: string;
  format: BookFormat;
  fileName: string;
  size: number;
  bytes: number;
  progress: number;
  etag: string;
  mediaSourceId: string | null;
  downloadedAt: number;
  status: DownloadStatus;
  error: string | null;
  checkedAt: number;
}

export type QueueKind = 'favorite' | 'played' | 'progress' | 'prefs';

export interface QueueRow {
  id: string;
  kind: QueueKind;
  itemId: string;
  payload: string;
  createdAt: number;
  attempts: number;
  lastError: string | null;
  nextAttemptAt: number;
}

export interface SettingRow {
  key: string;
  value: string;
}

async function buildDb() {
  const idb = await createIndexedDB({
    name: 'openbook',
    version: 3,
    stores: ['items', 'folders', 'progress', 'annotations', 'downloads', 'collections', 'queue'],
  });

  const items = createCollection(
    indexedDBCollectionOptions<ItemRow>({
      id: 'items',
      db: idb,
      name: 'items',
      getKey: (row) => row.id,
    }),
  );

  const folders = createCollection(
    indexedDBCollectionOptions<FolderRow>({
      id: 'folders',
      db: idb,
      name: 'folders',
      getKey: (row) => row.id,
    }),
  );

  const progress = createCollection(
    indexedDBCollectionOptions<ProgressRow>({
      id: 'progress',
      db: idb,
      name: 'progress',
      getKey: (row) => row.itemId,
    }),
  );

  const annotations = createCollection(
    indexedDBCollectionOptions<AnnotationRow>({
      id: 'annotations',
      db: idb,
      name: 'annotations',
      getKey: (row) => row.id,
    }),
  );

  const downloads = createCollection(
    indexedDBCollectionOptions<DownloadRow>({
      id: 'downloads',
      db: idb,
      name: 'downloads',
      getKey: (row) => row.itemId,
    }),
  );

  const collections = createCollection(
    indexedDBCollectionOptions<CollectionRow>({
      id: 'collections',
      db: idb,
      name: 'collections',
      getKey: (row) => row.id,
    }),
  );

  const queue = createCollection(
    indexedDBCollectionOptions<QueueRow>({
      id: 'queue',
      db: idb,
      name: 'queue',
      getKey: (row) => row.id,
    }),
  );

  const settings = createCollection(
    localStorageCollectionOptions<SettingRow>({
      id: 'settings',
      storageKey: 'openbook_settings',
      getKey: (row) => row.key,
    }),
  );

  await Promise.all([
    items.preload(),
    folders.preload(),
    progress.preload(),
    annotations.preload(),
    downloads.preload(),
    collections.preload(),
    queue.preload(),
    settings.preload(),
  ]);

  return { idb, items, folders, progress, annotations, downloads, collections, queue, settings };
}

export type AppDb = Awaited<ReturnType<typeof buildDb>>;

let dbPromise: Promise<AppDb> | null = null;

export function initDb(): Promise<AppDb> {
  if (!dbPromise) dbPromise = buildDb();
  return dbPromise;
}

let current: AppDb | null = null;

export function setDb(db: AppDb): void {
  current = db;
}

export function getDb(): AppDb {
  if (!current) throw new Error('Database is not initialised yet');
  return current;
}

export function readSetting<T>(db: AppDb, key: string, fallback: T): T {
  const row = db.settings.get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function writeSetting(db: AppDb, key: string, value: unknown): void {
  const serialized = JSON.stringify(value);
  if (db.settings.has(key)) {
    db.settings.update(key, (draft) => {
      draft.value = serialized;
    });
  } else {
    db.settings.insert({ key, value: serialized });
  }
}

export async function wipeLocalData(db: AppDb): Promise<void> {
  for (const table of [
    db.items,
    db.folders,
    db.progress,
    db.annotations,
    db.downloads,
    db.collections,
    db.queue,
  ] as const) {
    for (const key of [...table.keys()]) table.delete(key);
  }
}

/** Clears Jellyfin-derived data and sync state while keeping locally imported books. */
export async function wipeJellyfinData(db: AppDb): Promise<void> {
  const localItemIds = new Set<string>();
  for (const row of [...db.items.values()]) {
    if (row.source === 'local') localItemIds.add(row.id);
    else db.items.delete(row.id);
  }
  for (const row of [...db.folders.values()]) {
    if (row.source !== 'local') db.folders.delete(row.id);
  }
  for (const row of [...db.progress.values()]) {
    if (!localItemIds.has(row.itemId)) db.progress.delete(row.itemId);
  }
  for (const row of [...db.annotations.values()]) {
    if (!localItemIds.has(row.itemId)) db.annotations.delete(row.id);
  }
  for (const row of [...db.downloads.values()]) db.downloads.delete(row.itemId);
  for (const row of [...db.collections.values()]) db.collections.delete(row.id);
  for (const row of [...db.queue.values()]) db.queue.delete(row.id);
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
