import * as jf from '../jellyfin/client';
import { type BaseItem, formatOf, itemAuthors } from '../jellyfin/types';
import {
  type AnnotationRow,
  type CollectionRow,
  type FolderRow,
  getDb,
  type ItemRow,
  type ProgressRow,
  type QueueKind,
  readSetting,
  writeSetting,
} from './db';

const ANNOTATION_PREFS_KEY = 'openbookAnnotations';
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function now(): number {
  return Date.now();
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => sameValue(value, right[index]));
  }
  if (left && right && typeof left === 'object' && typeof right === 'object') {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  return false;
}

/** Compares synced rows while ignoring bookkeeping timestamps so unchanged rows are not rewritten. */
function sameRowIgnoringTimestamp<T extends { updatedAt: number }>(existing: T, incoming: T): boolean {
  const keys = new Set<string>([...Object.keys(existing), ...Object.keys(incoming)]);
  for (const key of keys) {
    // Collection rows carry virtual `$...` properties and sync bookkeeping timestamps.
    if (key === 'updatedAt' || key.startsWith('$')) continue;
    let left = (existing as Record<string, unknown>)[key];
    let right = (incoming as Record<string, unknown>)[key];
    if (key === 'source') {
      if (left === 'jellyfin') left = undefined;
      if (right === 'jellyfin') right = undefined;
    }
    if (!sameValue(left, right)) return false;
  }
  return true;
}

interface BatchChanges<T extends object> {
  inserts?: T[];
  updates?: Array<{ key: string; apply: (draft: T) => void }>;
  deletes?: string[];
}

interface BatchCollection<T extends object> {
  insert: (rows: T[]) => unknown;
  update: (keys: string[], callback: (drafts: T[]) => void) => unknown;
  delete: (keys: string[]) => unknown;
}

/**
 * Applies all mutations for one collection in at most one insert/update/delete batch.
 * Batching keeps the live-query subscribers from firing once per synced book, which
 * otherwise freezes the UI while a large Jellyfin library is refreshing.
 */
function applyBatch<T extends object>(collection: BatchCollection<T>, changes: BatchChanges<T>): void {
  if (changes.deletes?.length) collection.delete(changes.deletes);
  if (changes.updates?.length) {
    const updates = changes.updates;
    collection.update(
      updates.map((entry) => entry.key),
      (drafts) => {
        updates.forEach((entry, index) => {
          const draft = drafts[index];
          if (draft) entry.apply(draft);
        });
      },
    );
  }
  if (changes.inserts?.length) collection.insert(changes.inserts);
}

export function serverPercentOf(item: BaseItem): number {
  const data = item.UserData;
  if (data?.Played) return 1;
  const ticks = data?.PlaybackPositionTicks ?? 0;
  if (!ticks) return 0;
  return Math.max(0, Math.min(1, ticks / jf.PROGRESS_SCALE_TICKS));
}

export function itemRowFromServer(item: BaseItem, parentIdOverride?: string | null): ItemRow {
  const source = jf.primarySource(item);
  const format = formatOf(item);
  return {
    id: item.Id,
    name: item.Name ?? 'Untitled',
    sortName: (item.SortName || item.Name || '').toLowerCase(),
    authors: itemAuthors(item),
    overview: item.Overview ?? '',
    year: item.ProductionYear ?? null,
    genres: item.Genres ?? [],
    format,
    language: item.PreferredMetadataLanguage || item.Language || null,
    container: source?.Container || item.Container || '',
    path: source?.Path || item.Path || '',
    size: source?.Size ?? 0,
    etag: jf.serverVersionOf(source, item),
    imageTag: item.ImageTags?.Primary ?? null,
    backdropTag: item.BackdropImageTags?.[0] ?? null,
    dateCreated: item.DateCreated ?? '',
    parentId: parentIdOverride !== undefined ? parentIdOverride : (item.ParentId ?? null),
    isFavorite: !!item.UserData?.IsFavorite,
    played: !!item.UserData?.Played,
    serverPercent: serverPercentOf(item),
    serverTicks: item.UserData?.PlaybackPositionTicks ?? 0,
    lastPlayedDate: item.UserData?.LastPlayedDate ?? null,
    seriesName: item.SeriesName ?? null,
    indexNumber: item.IndexNumber ?? null,
    updatedAt: now(),
  };
}

async function mergeServerProgress(items: ItemRow[]): Promise<void> {
  const db = getDb();
  const changes: BatchChanges<ProgressRow> = { inserts: [], updates: [] };
  for (const item of items) {
    const existing = db.progress.get(item.id);
    const serverPercent = item.played ? 1 : item.serverPercent;
    const pending = existing ? existing.updatedAt > existing.syncedAt : false;
    if (pending) continue;
    if (!existing) {
      if (serverPercent > 0) {
        changes.inserts!.push({
          itemId: item.id,
          percent: serverPercent,
          location: '',
          page: null,
          pageCount: null,
          chapter: null,
          updatedAt: now(),
          syncedAt: now(),
        });
      }
      continue;
    }
    const serverFinished = serverPercent >= 0.995;
    const localFinished = existing.percent >= 0.995;
    if (Math.abs(existing.percent - serverPercent) > 0.005 || serverFinished !== localFinished) {
      changes.updates!.push({
        key: item.id,
        apply: (draft) => {
          draft.percent = serverPercent;
          draft.location = '';
          draft.page = null;
          draft.pageCount = null;
          draft.chapter = null;
          draft.updatedAt = now();
          draft.syncedAt = now();
        },
      });
    }
  }
  applyBatch(db.progress, changes);
}

function isFolderItem(item: BaseItem): boolean {
  return item.Type === 'Folder' || item.IsFolder === true;
}

/**
 * Syncs the Jellyfin library preserving its folder tree:
 * library roots and sub-folders go into the folders collection, books carry parentId.
 */
let activeLibrarySync: { key: string; promise: Promise<number> } | null = null;

export function syncLibrary(session: jf.Session, signal?: AbortSignal): Promise<number> {
  const key = `${session.serverUrl}\n${session.userId}\n${session.token}`;
  if (activeLibrarySync?.key === key) return activeLibrarySync.promise;
  const promise = runSyncLibrary(session, signal).finally(() => {
    if (activeLibrarySync?.promise === promise) activeLibrarySync = null;
  });
  activeLibrarySync = { key, promise };
  return promise;
}

async function runSyncLibrary(session: jf.Session, signal?: AbortSignal): Promise<number> {
  const db = getDb();
  const views = await jf.getUserViews(session, signal);
  const bookLibraries = views.filter((view) => view.CollectionType === 'books');
  const roots = bookLibraries.length > 0 ? bookLibraries : views;

  let entries: BaseItem[] = [];
  if (roots.length > 0) {
    entries = await jf.getAllLibraryEntries(session, roots, signal);
  } else {
    entries = await jf.getAllBooks(session, signal);
  }

  const folderRows: FolderRow[] = [];
  for (const root of roots) {
    folderRows.push({
      id: root.Id,
      name: root.Name || 'Library',
      sortName: (root.SortName || root.Name || '').toLowerCase(),
      parentId: null,
      isLibrary: true,
      childCount: root.ChildCount ?? 0,
      imageTag: root.ImageTags?.Primary ?? null,
      collectionType: root.CollectionType ?? null,
      updatedAt: now(),
    });
  }

  const rootIds = new Set(roots.map((root) => root.Id));
  const folderEntries: BaseItem[] = [];
  const bookEntries: BaseItem[] = [];
  for (const entry of entries) {
    if (isFolderItem(entry)) folderEntries.push(entry);
    else if (entry.Type === 'Book' || entry.Type === undefined || formatOf(entry) !== 'unknown')
      bookEntries.push(entry);
  }

  const knownFolderIds = new Set<string>(rootIds);
  for (const entry of folderEntries) knownFolderIds.add(entry.Id);

  for (const entry of folderEntries) {
    const parentId = entry.ParentId && knownFolderIds.has(entry.ParentId) ? entry.ParentId : null;
    folderRows.push({
      id: entry.Id,
      name: entry.Name || 'Folder',
      sortName: (entry.SortName || entry.Name || '').toLowerCase(),
      parentId: parentId === entry.Id ? null : parentId,
      isLibrary: false,
      childCount: entry.ChildCount ?? 0,
      imageTag: entry.ImageTags?.Primary ?? null,
      collectionType: null,
      updatedAt: now(),
    });
  }

  const rows: ItemRow[] = [];
  for (const entry of bookEntries) {
    const parentId = entry.ParentId && knownFolderIds.has(entry.ParentId) ? entry.ParentId : null;
    rows.push(itemRowFromServer(entry, parentId));
  }

  // Jellyfin's library view id does not always match the ParentId of its top-level items.
  // When a library root is never referenced as a parent, its real top-level folders/books
  // appear as orphans (parentId = null). Drop such unused synthetic library rows and use the
  // discovered top-level folders instead, otherwise the library shows duplicate "Books" roots.
  const referencedParentIds = new Set<string>();
  for (const row of folderRows) {
    if (!row.isLibrary && row.parentId) referencedParentIds.add(row.parentId);
  }
  for (const row of rows) {
    if (row.parentId) referencedParentIds.add(row.parentId);
  }
  const hasDiscoveredContent = folderRows.some((row) => !row.isLibrary) || rows.length > 0;
  let finalFolders = hasDiscoveredContent
    ? folderRows.filter((row) => !row.isLibrary || referencedParentIds.has(row.id))
    : folderRows;

  const finalFolderIds = new Set(finalFolders.map((row) => row.id));
  for (const row of finalFolders) {
    if (row.parentId && !finalFolderIds.has(row.parentId)) row.parentId = null;
  }
  finalFolders = finalFolders.filter((row) => row.parentId !== row.id);

  // If there is a single visible root, adopt rootless books into it so nothing is hidden.
  const topLevelFolders = finalFolders.filter((row) => row.parentId === null);
  if (topLevelFolders.length === 1) {
    const onlyRoot = topLevelFolders[0].id;
    for (const row of rows) {
      if (!row.parentId) row.parentId = onlyRoot;
    }
  }

  const aliveFolders = new Set(finalFolders.map((row) => row.id));
  const folderChanges: BatchChanges<FolderRow> = { inserts: [], updates: [], deletes: [] };
  for (const row of finalFolders) {
    const existing = db.folders.get(row.id);
    if (!existing) {
      folderChanges.inserts!.push(row);
    } else if (!sameRowIgnoringTimestamp(existing, row)) {
      folderChanges.updates!.push({
        key: row.id,
        apply: (draft) => {
          Object.assign(draft, row);
        },
      });
    }
  }
  for (const existing of [...db.folders.values()]) {
    if (existing.source === 'local') continue;
    if (!aliveFolders.has(existing.id)) folderChanges.deletes!.push(existing.id);
  }
  applyBatch(db.folders, folderChanges);

  const alive = new Set(rows.map((row) => row.id));
  const itemChanges: BatchChanges<ItemRow> = { inserts: [], updates: [], deletes: [] };
  for (const row of rows) {
    const existing = db.items.get(row.id);
    if (!existing) {
      itemChanges.inserts!.push(row);
    } else if (!sameRowIgnoringTimestamp(existing, row)) {
      itemChanges.updates!.push({
        key: row.id,
        apply: (draft) => {
          Object.assign(draft, row);
          draft.updatedAt = now();
        },
      });
    }
  }
  for (const existing of [...db.items.values()]) {
    if (existing.source === 'local') continue;
    if (!alive.has(existing.id)) itemChanges.deletes!.push(existing.id);
  }
  applyBatch(db.items, itemChanges);
  await mergeServerProgress(rows);
  try {
    await syncCollections(session, signal);
  } catch {
    // Collections are optional; keep the last synced list if the request fails.
  }
  writeSetting(db, 'lastLibrarySync', now());
  return rows.length;
}

async function syncCollections(session: jf.Session, signal?: AbortSignal): Promise<void> {
  const db = getDb();
  const collections = await jf.getAllCollections(session, signal);
  const seen = new Set<string>();
  const changes: BatchChanges<CollectionRow> = { inserts: [], updates: [], deletes: [] };
  for (const collection of collections) {
    if (signal?.aborted) return;
    const existing = db.collections.get(collection.Id);
    let itemIds: string[];
    try {
      const members = await jf.getCollectionItems(session, collection.Id, signal);
      itemIds = members.map((member) => member.Id);
    } catch {
      if (!existing) continue;
      itemIds = existing.itemIds;
    }
    seen.add(collection.Id);
    const name = collection.Name || 'Collection';
    const row: CollectionRow = {
      id: collection.Id,
      name,
      sortName: (collection.SortName || name).toLowerCase(),
      overview: collection.Overview ?? '',
      imageTag: collection.ImageTags?.Primary ?? null,
      itemIds,
      updatedAt: now(),
    };
    if (!existing) {
      changes.inserts!.push(row);
    } else if (!sameRowIgnoringTimestamp(existing, row)) {
      changes.updates!.push({
        key: row.id,
        apply: (draft) => {
          Object.assign(draft, row);
        },
      });
    }
  }
  for (const existing of [...db.collections.values()]) {
    if (!seen.has(existing.id)) changes.deletes!.push(existing.id);
  }
  applyBatch(db.collections, changes);
}

/* --------------------------------- Queue --------------------------------- */

function queueId(kind: QueueKind, itemId: string): string {
  return `${kind}:${itemId}`;
}

function isLocalItem(itemId: string): boolean {
  try {
    return getDb().items.get(itemId)?.source === 'local';
  } catch {
    return false;
  }
}

function enqueue(kind: QueueKind, itemId: string, payload: unknown): void {
  const db = getDb();
  const id = queueId(kind, itemId);
  const createdAt = now();
  const serialized = JSON.stringify(payload);
  if (db.queue.has(id)) {
    db.queue.update(id, (draft) => {
      draft.payload = serialized;
      draft.attempts = 0;
      draft.lastError = null;
      draft.nextAttemptAt = 0;
      draft.createdAt = createdAt;
    });
  } else {
    db.queue.insert({
      id,
      kind,
      itemId,
      payload: serialized,
      createdAt,
      attempts: 0,
      lastError: null,
      nextAttemptAt: 0,
    });
  }
}

export function enqueueFavorite(itemId: string, favorite: boolean): void {
  enqueue('favorite', itemId, { favorite });
}

export function enqueuePlayed(itemId: string, played: boolean): void {
  enqueue('played', itemId, { played });
}

export function enqueueProgress(itemId: string, percent: number): void {
  enqueue('progress', itemId, { percent });
}

export function enqueuePrefs(itemId: string): void {
  enqueue('prefs', itemId, {});
}

export function pendingQueueCount(): number {
  try {
    return getDb().queue.size;
  } catch {
    return 0;
  }
}

let flushing: Promise<void> | null = null;

export function flushQueue(session: jf.Session): Promise<void> {
  if (flushing) return flushing;
  flushing = runFlush(session).finally(() => {
    flushing = null;
  });
  return flushing;
}

async function runFlush(session: jf.Session): Promise<void> {
  const db = getDb();
  const rows = [...db.queue.values()].sort((a, b) => a.createdAt - b.createdAt);
  for (const row of rows) {
    if (!db.queue.has(row.id)) continue;
    if (row.nextAttemptAt > now()) continue;
    try {
      const payload = JSON.parse(row.payload || '{}') as Record<string, unknown>;
      if (row.kind === 'favorite') {
        await jf.setFavorite(session, row.itemId, !!payload.favorite);
      } else if (row.kind === 'played') {
        await jf.setPlayed(session, row.itemId, !!payload.played);
      } else if (row.kind === 'progress') {
        const percent = typeof payload.percent === 'number' ? payload.percent : 0;
        await jf.pushProgress(session, row.itemId, percent);
        const progress = db.progress.get(row.itemId);
        if (progress) {
          db.progress.update(row.itemId, (draft) => {
            draft.syncedAt = now();
          });
        }
      } else if (row.kind === 'prefs') {
        await pushAnnotations(session, row.itemId);
      }
      if (db.queue.has(row.id)) db.queue.delete(row.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const status = error instanceof jf.JellyfinError ? error.status : undefined;
      if (status === 401) {
        // Session expired: stop flushing; rows stay for the next session.
        break;
      }
      if (status === 404 || status === 400) {
        // Permanently rejected by the server; drop to avoid a stuck queue.
        if (db.queue.has(row.id)) db.queue.delete(row.id);
        continue;
      }
      const attempts = row.attempts + 1;
      const delay = Math.min(5 * 60_000, 3000 * 2 ** Math.min(attempts, 7));
      if (db.queue.has(row.id)) {
        db.queue.update(row.id, (draft) => {
          draft.attempts = attempts;
          draft.lastError = message;
          draft.nextAttemptAt = now() + delay;
        });
      }
    }
  }
}

/* ------------------------------ Local mutations ------------------------------ */

export function setFavoriteLocal(itemId: string, favorite: boolean, session: jf.Session | null): void {
  const db = getDb();
  if (db.items.has(itemId)) {
    db.items.update(itemId, (draft) => {
      draft.isFavorite = favorite;
      draft.updatedAt = now();
    });
  }
  if (session && !isLocalItem(itemId)) {
    enqueueFavorite(itemId, favorite);
    void flushQueue(session);
  }
}

export function setPlayedLocal(itemId: string, played: boolean, session: jf.Session | null): void {
  const db = getDb();
  if (db.items.has(itemId)) {
    db.items.update(itemId, (draft) => {
      draft.played = played;
      draft.updatedAt = now();
    });
  }
  if (played) {
    saveProgressLocal(itemId, { percent: 1 }, session);
  }
  if (session && !isLocalItem(itemId)) {
    enqueuePlayed(itemId, played);
    void flushQueue(session);
  }
}

export interface ProgressUpdate {
  percent: number;
  location?: string;
  page?: number | null;
  pageCount?: number | null;
  chapter?: string | null;
}

export function saveProgressLocal(itemId: string, update: ProgressUpdate, session: jf.Session | null): void {
  const db = getDb();
  const existing = db.progress.get(itemId);
  const timestamp = now();
  const clamped = Math.max(0, Math.min(1, update.percent));
  if (existing) {
    db.progress.update(itemId, (draft) => {
      draft.percent = clamped;
      if (update.location !== undefined) draft.location = update.location;
      if (update.page !== undefined) draft.page = update.page;
      if (update.pageCount !== undefined) draft.pageCount = update.pageCount;
      if (update.chapter !== undefined) draft.chapter = update.chapter;
      draft.updatedAt = timestamp;
    });
  } else {
    db.progress.insert({
      itemId,
      percent: clamped,
      location: update.location ?? '',
      page: update.page ?? null,
      pageCount: update.pageCount ?? null,
      chapter: update.chapter ?? null,
      updatedAt: timestamp,
      syncedAt: 0,
    });
  }

  // Keep the finished flag in step with the reading position:
  // going back in a finished book returns it to "in progress" right away (and the
  // progress push tells Jellyfin Played=false), while reaching the end marks it finished.
  const item = db.items.get(itemId);
  if (clamped < 0.995) {
    if (item?.played) {
      db.items.update(itemId, (draft) => {
        draft.played = false;
        draft.updatedAt = timestamp;
      });
    }
    const pendingPlayed = db.queue.get(`played:${itemId}`);
    if (pendingPlayed) {
      try {
        const payload = JSON.parse(pendingPlayed.payload || '{}') as { played?: boolean };
        if (payload.played) db.queue.delete(pendingPlayed.id);
      } catch {
        // Ignore malformed queue payloads.
      }
    }
  } else if (item && !item.played) {
    db.items.update(itemId, (draft) => {
      draft.played = true;
      draft.updatedAt = timestamp;
    });
  }

  if (session && item?.source !== 'local') {
    enqueueProgress(itemId, clamped);
    void flushQueue(session);
  }
}

export function resetProgressLocal(itemId: string, session: jf.Session | null): void {
  saveProgressLocal(itemId, { percent: 0, location: '', page: 1, chapter: null }, session);
}

/* ------------------------------- Annotations ------------------------------- */

export function listItemAnnotations(itemId: string): AnnotationRow[] {
  return [...getDb().annotations.values()].filter((row) => row.itemId === itemId);
}

export function upsertAnnotation(row: Omit<AnnotationRow, 'updatedAt' | 'syncedAt'> & { updatedAt?: number }): void {
  const db = getDb();
  const updatedAt = row.updatedAt ?? now();
  const full: AnnotationRow = { ...row, updatedAt, syncedAt: 0 };
  if (db.annotations.has(row.id)) {
    db.annotations.update(row.id, (draft) => {
      Object.assign(draft, full);
      draft.updatedAt = updatedAt;
      draft.syncedAt = 0;
    });
  } else {
    db.annotations.insert(full);
  }
  if (!isLocalItem(row.itemId)) enqueuePrefs(row.itemId);
}

export function removeAnnotation(id: string, session: jf.Session | null): void {
  const db = getDb();
  const row = db.annotations.get(id);
  if (!row) return;
  db.annotations.update(id, (draft) => {
    draft.deleted = true;
    draft.updatedAt = now();
    draft.syncedAt = 0;
  });
  if (!isLocalItem(row.itemId)) {
    enqueuePrefs(row.itemId);
    if (session) void flushQueue(session);
  }
}

function mergeAnnotationRows(serverRows: AnnotationRow[]): void {
  const db = getDb();
  for (const incoming of serverRows) {
    if (!incoming?.id) continue;
    const local = db.annotations.get(incoming.id);
    if (!local) {
      if (incoming.deleted && now() - incoming.updatedAt > TOMBSTONE_TTL_MS) continue;
      db.annotations.insert({ ...incoming, syncedAt: now() });
    } else if (incoming.updatedAt > local.updatedAt && local.updatedAt <= local.syncedAt) {
      db.annotations.update(incoming.id, (draft) => {
        Object.assign(draft, incoming);
        draft.syncedAt = now();
      });
    }
  }
}

export async function pullAnnotations(session: jf.Session, itemId: string, signal?: AbortSignal): Promise<void> {
  try {
    const prefs = await jf.getItemPrefs(session, itemId, signal);
    const raw = prefs?.CustomPrefs?.[ANNOTATION_PREFS_KEY];
    if (!raw) return;
    const parsed = JSON.parse(raw) as { rows?: AnnotationRow[] };
    if (Array.isArray(parsed?.rows)) {
      mergeAnnotationRows(parsed.rows);
    }
  } catch {
    // Pulling annotations is best-effort; local data stays usable offline.
  }
}

export async function pushAnnotations(session: jf.Session, itemId: string): Promise<void> {
  const db = getDb();
  const started = now();
  const prefs = await jf.getItemPrefs(session, itemId);
  const rows = listItemAnnotations(itemId).filter((row) => !row.deleted || started - row.updatedAt < TOMBSTONE_TTL_MS);
  const next = {
    ...prefs,
    CustomPrefs: {
      ...(prefs?.CustomPrefs ?? {}),
      [ANNOTATION_PREFS_KEY]: JSON.stringify({ version: 1, rows }),
    },
  };
  await jf.setItemPrefs(session, itemId, next);
  for (const row of rows) {
    const local = db.annotations.get(row.id);
    if (local && local.updatedAt <= started) {
      db.annotations.update(row.id, (draft) => {
        draft.syncedAt = started;
      });
      if (row.deleted) db.annotations.delete(row.id);
    }
  }
}

export function lastLibrarySync(): number {
  try {
    return readSetting(getDb(), 'lastLibrarySync', 0);
  } catch {
    return 0;
  }
}
