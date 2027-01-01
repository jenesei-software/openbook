import * as jf from '../jellyfin/client';
import type { MediaSourceInfo } from '../jellyfin/types';
import type { DownloadRow, ItemRow } from './db';
import { readBookFile, readLocalStoredFile } from './opfs';

export class BookSourceError extends Error {
  constructor(
    readonly code: 'offline',
    message = 'Book source is offline',
  ) {
    super(message);
    this.name = 'BookSourceError';
  }
}

export interface LoadBookBytesOptions {
  item: Pick<ItemRow, 'id' | 'etag'> & Partial<Pick<ItemRow, 'source' | 'localFile'>>;
  download?: DownloadRow;
  session: jf.Session | null;
  online: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: jf.FetchBlobProgress) => void;
}

export type BookBytesSource = 'local' | 'memory' | 'network';

const MAX_CACHE_ENTRIES = 3;
const MAX_CACHE_BYTES = 64 * 1024 * 1024;
const memoryCache = new Map<string, ArrayBuffer>();

interface InflightBook {
  promise: Promise<ArrayBuffer>;
  listeners: Set<(progress: jf.FetchBlobProgress) => void>;
  progress: jf.FetchBlobProgress | null;
  controller: AbortController;
}

const inflight = new Map<string, InflightBook>();
const cacheListeners = new Set<() => void>();
let lastProgressNotify = 0;

function cacheKey(item: Pick<ItemRow, 'id' | 'etag'>): string {
  return `${item.id}:${item.etag}`;
}

function notifyCache(force = true): void {
  const now = Date.now();
  if (!force && now - lastProgressNotify < 100) return;
  lastProgressNotify = now;
  for (const listener of cacheListeners) listener();
}

export function subscribeBookCache(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

export type BookCacheState =
  | { status: 'cached'; progress: number }
  | { status: 'loading'; progress: number | null }
  | { status: 'none'; progress: number };

/** Memory-cache state for a book: loaded for this session, loading in the background, or absent. */
export function getBookCacheState(item: Pick<ItemRow, 'id' | 'etag'>): BookCacheState {
  const key = cacheKey(item);
  if (memoryCache.has(key)) return { status: 'cached', progress: 1 };
  const running = inflight.get(key);
  if (running) {
    const total = running.progress?.total;
    const loaded = running.progress?.loaded;
    return {
      status: 'loading',
      progress: total && total > 0 && loaded !== undefined ? Math.min(1, loaded / total) : null,
    };
  }
  return { status: 'none', progress: 0 };
}

function rememberBytes(key: string, data: ArrayBuffer): void {
  if (data.byteLength > MAX_CACHE_BYTES) return;
  memoryCache.delete(key);
  memoryCache.set(key, data);
  let total = 0;
  for (const buffer of memoryCache.values()) total += buffer.byteLength;
  while (memoryCache.size > MAX_CACHE_ENTRIES || (total > MAX_CACHE_BYTES && memoryCache.size > 1)) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = memoryCache.get(oldestKey);
    memoryCache.delete(oldestKey);
    if (oldest) total -= oldest.byteLength;
  }
}

export function clearBookSourceCache(): void {
  memoryCache.clear();
  for (const running of inflight.values()) running.controller.abort();
  inflight.clear();
  notifyCache();
}

/** Drops one book from the session cache (and cancels its background load if needed). */
export function removeBookFromCache(item: Pick<ItemRow, 'id' | 'etag'>): void {
  const key = cacheKey(item);
  const running = inflight.get(key);
  if (running) {
    running.controller.abort();
    inflight.delete(key);
  }
  memoryCache.delete(key);
  notifyCache();
}

/** Opens a book once for the whole app: local OPFS copy first, then an in-memory LRU, then Jellyfin. */
export async function loadBookBytes(
  options: LoadBookBytesOptions,
): Promise<{ data: ArrayBuffer; source: BookBytesSource }> {
  const { item, download, session, online, signal, onProgress } = options;

  if (item.source === 'local') {
    const file = item.localFile ? await readLocalStoredFile(item.localFile) : null;
    if (!file) throw new Error('The local book file is missing.');
    return { data: await file.arrayBuffer(), source: 'local' };
  }

  if (download?.status === 'done') {
    const file = await readBookFile(download.fileName);
    if (file) return { data: await file.arrayBuffer(), source: 'local' };
  }

  const key = cacheKey(item);
  const cached = memoryCache.get(key);
  if (cached) {
    memoryCache.delete(key);
    memoryCache.set(key, cached);
    return { data: cached, source: 'memory' };
  }

  if (!online || !session) throw new BookSourceError('offline');

  const running = inflight.get(key);
  if (running) {
    if (running.progress) onProgress?.(running.progress);
    if (!onProgress) return { data: await running.promise, source: 'memory' };
    running.listeners.add(onProgress);
    try {
      return { data: await running.promise, source: 'memory' };
    } finally {
      running.listeners.delete(onProgress);
    }
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', onExternalAbort, { once: true });

  const entry: InflightBook = {
    promise: Promise.resolve(new ArrayBuffer(0)),
    listeners: new Set(),
    progress: null,
    controller,
  };
  entry.promise = (async () => {
    try {
      const blob = await jf.fetchAuthorizedBlob(session, jf.downloadUrl(session, item.id), {
        signal: controller.signal,
        onProgress: (progress) => {
          entry.progress = progress;
          onProgress?.(progress);
          for (const listener of entry.listeners) listener(progress);
          notifyCache(false);
        },
      });
      return blob.arrayBuffer();
    } finally {
      signal?.removeEventListener('abort', onExternalAbort);
    }
  })();
  inflight.set(key, entry);
  notifyCache();
  try {
    const data = await entry.promise;
    rememberBytes(key, data);
    return { data, source: 'network' };
  } finally {
    if (inflight.get(key) === entry) inflight.delete(key);
    notifyCache();
  }
}

/** Read the file size from the download response headers without keeping the body. */
async function probeSizeFromDownload(
  session: jf.Session,
  itemId: string,
  signal?: AbortSignal,
): Promise<number | null> {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    // "bytes=0-" asks for the whole file as a single range; the response still carries the
    // full Content-Length (a CORS-safelisted header), and we cancel the body right away.
    const response = await fetch(jf.downloadUrl(session, itemId), {
      headers: { ...jf.authHeaders(session), Range: 'bytes=0-' },
      signal: controller.signal,
    });
    let size: number | null = null;
    const contentRange = response.headers.get('Content-Range');
    if (contentRange) {
      const total = Number(contentRange.split('/').pop()?.trim());
      if (Number.isFinite(total) && total > 0) size = total;
    }
    if (size === null && response.ok) {
      const length = Number(response.headers.get('Content-Length') ?? '');
      if (Number.isFinite(length) && length > 0) size = length;
    }
    try {
      await response.body?.cancel();
    } catch {
      // Body may already be closed.
    }
    return size;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

/** Library listings sometimes omit MediaSources; ask item endpoints and download headers as fallbacks. */
export async function probeBookFileInfo(
  session: jf.Session,
  itemId: string,
  signal?: AbortSignal,
): Promise<{ size: number | null; path: string | null }> {
  let size: number | null = null;
  let path: string | null = null;
  const take = (source?: MediaSourceInfo, fallbackPath?: string) => {
    if (source?.Size && Number.isFinite(source.Size) && source.Size > 0) size = source.Size;
    const nextPath = source?.Path || fallbackPath;
    if (!path && nextPath) path = nextPath;
  };
  try {
    const details = await jf.getItemDetails(session, itemId, signal);
    take(jf.primarySource(details), details.Path);
  } catch {
    // Fall through to playback info.
  }
  if ((size === null || !path) && !signal?.aborted) {
    try {
      const info = await jf.getItemPlaybackInfo(session, itemId, signal);
      take(info.MediaSources?.[0]);
    } catch {
      // Fall through to the download headers.
    }
  }
  if (size === null && !signal?.aborted) {
    size = await probeSizeFromDownload(session, itemId, signal);
  }
  return { size, path };
}
