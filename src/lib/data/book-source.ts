import * as jf from '../jellyfin/client';
import type { MediaSourceInfo } from '../jellyfin/types';
import type { DownloadRow, ItemRow } from './db';
import { readBookFile } from './opfs';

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
  item: Pick<ItemRow, 'id' | 'etag'>;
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
const inflight = new Map<string, Promise<ArrayBuffer>>();

function cacheKey(item: Pick<ItemRow, 'id' | 'etag'>): string {
  return `${item.id}:${item.etag}`;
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
}

/** Opens a book once for the whole app: local OPFS copy first, then an in-memory LRU, then Jellyfin. */
export async function loadBookBytes(
  options: LoadBookBytesOptions,
): Promise<{ data: ArrayBuffer; source: BookBytesSource }> {
  const { item, download, session, online, signal, onProgress } = options;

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
  if (running) return { data: await running, source: 'memory' };

  const request = (async () => {
    const blob = await jf.fetchAuthorizedBlob(session, jf.downloadUrl(session, item.id), { signal, onProgress });
    return blob.arrayBuffer();
  })();
  inflight.set(key, request);
  try {
    const data = await request;
    rememberBytes(key, data);
    return { data, source: 'network' };
  } finally {
    inflight.delete(key);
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
