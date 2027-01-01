import * as jf from '../jellyfin/client';
import { extensionFor } from '../jellyfin/types';
import { type DownloadRow, getDb, type ItemRow, wait } from './db';
import { bookFileName, deleteBookFile, hasBookFile, listBookFiles, openBookWritable, writeBookBytes } from './opfs';

const active = new Map<string, AbortController>();
const autoSaving = new Set<string>();

function fileNameFor(item: Pick<ItemRow, 'id' | 'format' | 'path'>): string {
  return bookFileName(item.id, extensionFor(item.format, item));
}

function updateRow(itemId: string, patch: Partial<DownloadRow>): void {
  const db = getDb();
  if (!db.downloads.has(itemId)) return;
  db.downloads.update(itemId, (draft) => {
    Object.assign(draft, patch);
  });
}

export function isDownloading(itemId: string): boolean {
  return active.has(itemId);
}

export async function startDownload(session: jf.Session, item: ItemRow): Promise<void> {
  if (active.has(itemIdOf(item))) return;
  const db = getDb();
  const itemId = item.id;
  const fileName = fileNameFor(item);
  const startedAt = Date.now();
  const baseRow: DownloadRow = {
    itemId,
    format: item.format,
    fileName,
    size: item.size || 0,
    bytes: 0,
    progress: 0,
    etag: item.etag,
    mediaSourceId: null,
    downloadedAt: 0,
    status: 'downloading',
    error: null,
    checkedAt: startedAt,
  };
  if (db.downloads.has(itemId)) {
    db.downloads.update(itemId, (draft) => {
      Object.assign(draft, baseRow);
    });
  } else {
    db.downloads.insert(baseRow);
  }

  const controller = new AbortController();
  active.set(itemId, controller);
  let writable: Awaited<ReturnType<typeof openBookWritable>> | null = null;
  try {
    writable = await openBookWritable(fileName);
    const response = await fetch(jf.downloadUrl(session, itemId), {
      headers: jf.authHeaders(session),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new jf.JellyfinError(
        response.status === 401 ? 'Your session expired. Sign in again.' : `Server returned ${response.status}.`,
        response.status,
      );
    }
    const total = Number(response.headers.get('Content-Length') || 0) || item.size || 0;
    let received = 0;
    let lastFlush = 0;
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        await writable.writable.write(value as unknown as BufferSource);
        received += value.byteLength;
        const nowMs = Date.now();
        if (nowMs - lastFlush > 150) {
          lastFlush = nowMs;
          updateRow(itemId, {
            bytes: received,
            size: total || received,
            progress: total > 0 ? Math.min(0.999, received / total) : 0,
          });
          await wait(0);
        }
      }
    } else {
      const buffer = await response.arrayBuffer();
      received = buffer.byteLength;
      await writable.writable.write(buffer);
    }
    await writable.close();
    writable = null;
    if (controller.signal.aborted) throw new Error('Download canceled.');
    if (total && received !== total) {
      // Some servers omit Content-Length; trust the received size in that case.
      if (received === 0) throw new Error('The server returned an empty file.');
    }
    updateRow(itemId, {
      status: 'done',
      bytes: received,
      size: received || total || item.size || 0,
      progress: 1,
      etag: item.etag,
      downloadedAt: Date.now(),
      checkedAt: Date.now(),
      error: null,
    });
    await checkDownloadsIntegrity();
  } catch (error) {
    if (writable) await writable.abort();
    const aborted = controller.signal.aborted;
    if (aborted) {
      // Canceling a download is not a failure: remove the partial file and row entirely.
      await deleteBookFile(fileName);
      if (db.downloads.has(itemId)) db.downloads.delete(itemId);
    } else {
      updateRow(itemId, {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
        checkedAt: Date.now(),
      });
    }
  } finally {
    active.delete(itemId);
  }
}

function itemIdOf(item: { id: string }): string {
  return item.id;
}

export function cancelDownload(itemId: string): void {
  const controller = active.get(itemId);
  if (controller) controller.abort();
}

/**
 * Saves bytes that were already fetched for reading into the persistent offline copy.
 * Used by auto-save so opening a book does not download it a second time.
 */
export async function saveBookBytesOffline(item: ItemRow, data: ArrayBuffer): Promise<boolean> {
  const db = getDb();
  const itemId = item.id;
  if (!data.byteLength || active.has(itemId) || autoSaving.has(itemId)) return false;
  const existing = db.downloads.get(itemId);
  if (existing?.status === 'done' && existing.etag === item.etag && existing.format === item.format) {
    return false;
  }

  const fileName = fileNameFor(item);
  autoSaving.add(itemId);
  try {
    await writeBookBytes(fileName, data);
    if (existing?.fileName && existing.fileName !== fileName) {
      await deleteBookFile(existing.fileName);
    }
    const now = Date.now();
    const bytes = data.byteLength;
    const row: DownloadRow = {
      itemId,
      format: item.format,
      fileName,
      size: item.size || bytes,
      bytes,
      progress: 1,
      etag: item.etag,
      mediaSourceId: existing?.mediaSourceId ?? null,
      downloadedAt: now,
      status: 'done',
      error: null,
      checkedAt: now,
    };
    if (db.downloads.has(itemId)) {
      db.downloads.update(itemId, (draft) => {
        Object.assign(draft, row);
      });
    } else {
      db.downloads.insert(row);
    }
    return true;
  } catch {
    // Auto-save is best-effort: reading continues even if storage is full or unavailable.
    return false;
  } finally {
    autoSaving.delete(itemId);
  }
}

export async function deleteDownload(itemId: string): Promise<void> {
  cancelDownload(itemId);
  const db = getDb();
  const row = db.downloads.get(itemId);
  if (row) await deleteBookFile(row.fileName);
  if (db.downloads.has(itemId)) db.downloads.delete(itemId);
}

export async function checkDownloadsIntegrity(): Promise<void> {
  const db = getDb();
  const files = await listBookFiles();
  for (const row of [...db.downloads.values()]) {
    if (active.has(row.itemId)) continue;
    const size = files.get(row.fileName);
    if (size === undefined) {
      if (row.status === 'done' || row.status === 'queued' || row.status === 'downloading') {
        updateRow(row.itemId, { status: 'missing', checkedAt: Date.now() });
      }
      continue;
    }
    if (row.status === 'missing') {
      updateRow(row.itemId, {
        status: 'done',
        bytes: size,
        progress: 1,
        checkedAt: Date.now(),
      });
    } else if (row.status === 'done' && row.bytes !== size) {
      updateRow(row.itemId, { bytes: size, size, checkedAt: Date.now() });
    } else if (row.status === 'downloading' || row.status === 'queued') {
      updateRow(row.itemId, {
        status: 'error',
        error: 'The download was interrupted. Try again.',
        checkedAt: Date.now(),
      });
    } else if (row.status === 'done') {
      updateRow(row.itemId, { checkedAt: Date.now() });
    }
  }
}

export async function downloadIsOutdated(row: DownloadRow, item: ItemRow | undefined): Promise<boolean> {
  if (!item) return false;
  if (!row.etag) return false;
  return item.etag !== row.etag;
}

export type SaveOutcome = 'saved' | 'canceled';

interface SaveProgress {
  loaded: number;
  total: number | null;
}

type SaveProgressFn = (progress: SaveProgress) => void;

interface SavePickerWindow extends Window {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandle>;
}

function readableSize(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

export { readableSize };

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Saves the original book file to the user's device through the browser. */
export async function saveFileToDevice(
  session: jf.Session,
  item: Pick<ItemRow, 'id' | 'name' | 'format' | 'path'>,
  onProgress?: SaveProgressFn,
): Promise<SaveOutcome> {
  const fileName = `${sanitizeFileName(item.name)}.${extensionFor(item.format, item)}`;
  const url = jf.downloadUrl(session, item.id);
  const picker = (window as SavePickerWindow).showSaveFilePicker;

  if (typeof picker === 'function') {
    let handle: FileSystemFileHandle;
    try {
      handle = await picker({
        suggestedName: fileName,
        types: [
          { description: 'Book file', accept: { 'application/octet-stream': [`.${extensionFor(item.format, item)}`] } },
        ],
      });
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return 'canceled';
      throw error;
    }
    const writable = await handle.createWritable();
    try {
      const response = await fetch(url, { headers: jf.authHeaders(session) });
      if (!response.ok) throw new jf.JellyfinError(`Server returned ${response.status}.`, response.status);
      const total = Number(response.headers.get('Content-Length') || 0) || null;
      let loaded = 0;
      if (response.body) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          await writable.write(value as unknown as BufferSource);
          loaded += value.byteLength;
          onProgress?.({ loaded, total });
        }
      }
      await writable.close();
      return 'saved';
    } catch (error) {
      try {
        await writable.abort();
      } catch {
        // Ignore.
      }
      throw error;
    }
  }

  const blob = await jf.fetchAuthorizedBlob(session, url, {
    onProgress: (progress) => onProgress?.({ loaded: progress.loaded, total: progress.total }),
  });
  if (blob.size === 0) throw new Error('The server returned an empty file.');
  triggerBlobDownload(blob, fileName);
  return 'saved';
}

export function sanitizeFileName(name: string): string {
  return (
    (name || 'book')
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'book'
  );
}

export { hasBookFile };
