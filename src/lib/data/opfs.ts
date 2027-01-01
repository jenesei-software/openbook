const ROOT_DIRECTORY = 'openbook-books';

function supportsOpfs(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function';
}

export function opfsAvailable(): boolean {
  return supportsOpfs();
}

async function rootDirectory(): Promise<FileSystemDirectoryHandle> {
  const storage = await navigator.storage.getDirectory();
  return storage.getDirectoryHandle(ROOT_DIRECTORY, { create: true });
}

export function bookFileName(itemId: string, extension: string): string {
  return `${itemId}.${extension}`;
}

export async function hasBookFile(fileName: string): Promise<boolean> {
  if (!supportsOpfs()) return false;
  try {
    const dir = await rootDirectory();
    await dir.getFileHandle(fileName);
    return true;
  } catch {
    return false;
  }
}

export async function bookFileSize(fileName: string): Promise<number | null> {
  if (!supportsOpfs()) return null;
  try {
    const dir = await rootDirectory();
    const handle = await dir.getFileHandle(fileName);
    const file = await handle.getFile();
    return file.size;
  } catch {
    return null;
  }
}

export async function readBookFile(fileName: string): Promise<File | null> {
  if (!supportsOpfs()) return null;
  try {
    const dir = await rootDirectory();
    const handle = await dir.getFileHandle(fileName);
    return await handle.getFile();
  } catch {
    return null;
  }
}

export async function writeBookBytes(fileName: string, bytes: ArrayBuffer | Uint8Array): Promise<void> {
  const dir = await rootDirectory();
  const handle = await dir.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(bytes as unknown as BufferSource);
  } finally {
    await writable.close();
  }
}

export interface OpenWritableResult {
  writable: FileSystemWritableFileStream;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export async function openBookWritable(fileName: string): Promise<OpenWritableResult> {
  const dir = await rootDirectory();
  const handle = await dir.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  let finished = false;
  return {
    writable,
    async close() {
      if (finished) return;
      finished = true;
      await writable.close();
    },
    async abort() {
      if (finished) return;
      finished = true;
      try {
        await writable.abort();
      } catch {
        // Already closed.
      }
      try {
        await dir.removeEntry(fileName);
      } catch {
        // Nothing to remove.
      }
    },
  };
}

export async function deleteBookFile(fileName: string): Promise<void> {
  if (!supportsOpfs()) return;
  try {
    const dir = await rootDirectory();
    await dir.removeEntry(fileName);
  } catch {
    // Already gone.
  }
}

export async function listBookFiles(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!supportsOpfs()) return out;
  try {
    const dir = await rootDirectory();
    const iterator = (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries();
    for await (const [name, handle] of iterator) {
      if (handle.kind !== 'file') continue;
      try {
        const file = await (handle as FileSystemFileHandle).getFile();
        out.set(name, file.size);
      } catch {
        // Unreadable entry, skip.
      }
    }
  } catch {
    // Storage unavailable.
  }
  return out;
}

export async function storageEstimate(): Promise<{ usage: number; quota: number }> {
  try {
    const estimate = await navigator.storage?.estimate?.();
    return { usage: estimate?.usage ?? 0, quota: estimate?.quota ?? 0 };
  } catch {
    return { usage: 0, quota: 0 };
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    // Unsupported.
  }
  return false;
}
