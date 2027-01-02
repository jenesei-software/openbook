import unrarWasmUrl from 'node-unrar-js/dist/js/unrar.wasm?url';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { BookFormat } from '../jellyfin/types';
import { type FolderRow, getDb, type ItemRow } from './db';
import { deleteLocalStoredFile, readLocalStoredFile, writeLocalStoredFile } from './opfs';

const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif|bmp|avif|jxl)$/i;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const FORMAT_BY_EXTENSION: Record<string, BookFormat> = {
  epub: 'epub',
  pdf: 'pdf',
  cbz: 'cbz',
  cbr: 'cbr',
  fb2: 'fb2',
  mobi: 'mobi',
  azw3: 'azw3',
};

export const LOCAL_BOOK_EXTENSIONS = Object.keys(FORMAT_BY_EXTENSION);

function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function localFormatForFile(name: string): BookFormat | null {
  return FORMAT_BY_EXTENSION[extensionOf(name)] ?? null;
}

function baseNameOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  return base.replace(/\.[^.]+$/, '').trim() || 'Book';
}

function isIgnoredEntry(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  const base = normalized.split('/').pop() ?? '';
  return normalized.startsWith('__MACOSX/') || base.startsWith('._') || base.startsWith('.');
}

function naturalSort(names: string[]): string[] {
  return [...names].sort((a, b) => collator.compare(a.replace(/\\/g, '/'), b.replace(/\\/g, '/')));
}

function mimeForName(name: string): string {
  const ext = extensionOf(name);
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'bmp') return 'image/bmp';
  if (ext === 'avif') return 'image/avif';
  if (ext === 'svg') return 'image/svg+xml';
  return 'image/jpeg';
}

function extensionForMime(type: string): string {
  if (type.includes('png')) return 'png';
  if (type.includes('webp')) return 'webp';
  if (type.includes('gif')) return 'gif';
  if (type.includes('svg')) return 'svg';
  return 'jpg';
}

function resolveArchivePath(basePath: string, href: string): string {
  const decodedHref = (() => {
    try {
      return decodeURIComponent(href);
    } catch {
      return href;
    }
  })();
  const parts: string[] = [];
  for (const part of `${basePath}/${decodedHref}`.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

interface LocalImportInfo {
  title?: string;
  authors?: string[];
  language?: string | null;
  overview?: string;
  year?: number | null;
  cover?: Blob;
}

function firstElementText(root: Document | Element, localName: string): string | undefined {
  const nodes = Array.from(root.getElementsByTagName('*'));
  const match = nodes.find((node) => node.localName.toLowerCase() === localName.toLowerCase());
  const text = match?.textContent?.trim();
  return text || undefined;
}

function allElementTexts(root: Document | Element, localName: string): string[] {
  return Array.from(root.getElementsByTagName('*'))
    .filter((node) => node.localName.toLowerCase() === localName.toLowerCase())
    .map((node) => node.textContent?.trim() ?? '')
    .filter(Boolean);
}

async function inspectEpub(file: File): Promise<LocalImportInfo> {
  const { strFromU8, unzipSync } = await import('fflate');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const containerBytes = unzipSync(bytes, {
    filter: (entry) => entry.name === 'META-INF/container.xml',
  })['META-INF/container.xml'];
  if (!containerBytes) return {};
  const parser = new DOMParser();
  const container = parser.parseFromString(strFromU8(containerBytes), 'application/xml');
  const rootfile = Array.from(container.getElementsByTagName('*')).find((el) => el.localName === 'rootfile');
  const opfPath = rootfile?.getAttribute('full-path');
  if (!opfPath) return {};
  const opfBytes = unzipSync(bytes, { filter: (entry) => entry.name === opfPath })[opfPath];
  if (!opfBytes) return {};
  const opf = parser.parseFromString(strFromU8(opfBytes), 'application/xml');
  const metadataNode = Array.from(opf.getElementsByTagName('*')).find((el) => el.localName === 'metadata') ?? opf;
  const title = firstElementText(metadataNode, 'title');
  const authors = allElementTexts(metadataNode, 'creator');
  const language = firstElementText(metadataNode, 'language') ?? null;
  const overview = firstElementText(metadataNode, 'description') ?? undefined;
  const dateText = firstElementText(metadataNode, 'date');
  const yearMatch = dateText?.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
  const year = yearMatch ? Number(yearMatch[1]) : null;

  let coverId: string | undefined;
  for (const el of Array.from(opf.getElementsByTagName('*'))) {
    if (el.localName === 'meta' && el.getAttribute('name')?.toLowerCase() === 'cover') {
      coverId = el.getAttribute('content') ?? undefined;
    }
  }
  const manifestItems = Array.from(opf.getElementsByTagName('*')).filter((el) => el.localName === 'item');
  type ManifestItem = { id: string | null; href: string | null; mediaType: string | null; properties: string };
  const items: ManifestItem[] = manifestItems.map((el) => ({
    id: el.getAttribute('id'),
    href: el.getAttribute('href'),
    mediaType: el.getAttribute('media-type'),
    properties: el.getAttribute('properties') ?? '',
  }));
  const coverItem =
    items.find((item) => coverId && item.id === coverId) ??
    items.find((item) => item.properties.split(/\s+/).includes('cover-image')) ??
    items.find((item) => {
      const href = item.href?.toLowerCase() ?? '';
      return (
        (item.mediaType ?? '').startsWith('image/') && (item.id?.toLowerCase() === 'cover' || href.includes('cover'))
      );
    }) ??
    items.find((item) => (item.mediaType ?? '').startsWith('image/'));

  let cover: Blob | undefined;
  if (coverItem?.href) {
    const path = resolveArchivePath(opfPath.replace(/\/[^/]*$/, ''), coverItem.href);
    const entries = unzipSync(bytes, {
      filter: (entry) => entry.name === path || entry.name === coverItem.href,
    });
    const coverBytes = entries[path] ?? entries[coverItem.href];
    if (coverBytes) {
      const type = coverItem.mediaType || mimeForName(coverItem.href);
      cover = new Blob([coverBytes as unknown as BlobPart], { type });
    }
  }
  return { title, authors, language, overview, year, cover };
}

async function inspectPdf(file: File): Promise<LocalImportInfo> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const meta = await doc.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const rawTitle = typeof info.Title === 'string' ? info.Title.trim() : '';
    const rawAuthor = typeof info.Author === 'string' ? info.Author.trim() : '';
    const title = rawTitle || undefined;
    const authors = rawAuthor ? [rawAuthor] : [];
    let cover: Blob | undefined;
    try {
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(1.4, 420 / Math.max(1, base.width));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext('2d');
      if (context) {
        await page.render({ canvasContext: context, viewport, canvas }).promise;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.84));
        if (blob) cover = blob;
      }
    } catch {
      // Cover is optional.
    }
    return { title, authors, cover };
  } finally {
    try {
      await (doc as any).destroy?.();
    } catch {
      // Ignore.
    }
  }
}

async function inspectCbz(file: File): Promise<LocalImportInfo> {
  const { unzipSync } = await import('fflate');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const names: string[] = [];
  unzipSync(bytes, {
    filter: (entry) => {
      if (IMAGE_EXTENSION.test(entry.name) && !isIgnoredEntry(entry.name)) names.push(entry.name);
      return false;
    },
  });
  const first = naturalSort(names)[0];
  if (!first) return {};
  const coverBytes = unzipSync(bytes, { filter: (entry) => entry.name === first })[first];
  if (!coverBytes) return {};
  return { cover: new Blob([coverBytes as unknown as BlobPart], { type: mimeForName(first) }) };
}

async function inspectCbr(file: File): Promise<LocalImportInfo> {
  const wasmBinary = await fetch(unrarWasmUrl).then((response) => response.arrayBuffer());
  const unrar = await import('node-unrar-js');
  const extractor = await unrar.createExtractorFromData({
    wasmBinary,
    data: (await file.arrayBuffer()) as ArrayBuffer,
  });
  const list = extractor.getFileList();
  const images: string[] = [];
  for (const header of list.fileHeaders) {
    if (header.flags.directory) continue;
    if (!IMAGE_EXTENSION.test(header.name) || isIgnoredEntry(header.name)) continue;
    images.push(header.name);
  }
  const first = naturalSort(images)[0];
  if (!first) return {};
  const extracted = extractor.extract({ files: [first] });
  // Drain the iterator completely so the wasm extractor closes its archive state.
  let bytes: Uint8Array | undefined;
  for (const entry of extracted.files) {
    if (entry.fileHeader.name === first && entry.extraction) {
      bytes = entry.extraction;
    }
  }
  if (!bytes) return {};
  return {
    cover: new Blob([bytes as unknown as BlobPart], { type: mimeForName(first) }),
  };
}

async function archiveKindOfFile(file: File): Promise<'zip' | 'rar' | 'unknown'> {
  const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'zip';
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) return 'rar';
  return 'unknown';
}

function localizedText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (value && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      if (typeof entry === 'string' && entry.trim()) return entry.trim();
    }
  }
  return undefined;
}

function extractAuthors(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map((entry) => {
      if (typeof entry === 'string') return entry.trim();
      if (entry && typeof entry === 'object') return localizedText((entry as { name?: unknown }).name);
      return undefined;
    })
    .filter((name): name is string => Boolean(name));
}

async function inspectFoliateBook(file: File, format: BookFormat): Promise<LocalImportInfo> {
  let book: any = null;
  try {
    if (format === 'fb2') {
      const { makeFB2 } = await import('foliate-js/fb2.js');
      book = await makeFB2(file);
    } else {
      const [{ MOBI }, { unzlibSync }] = await Promise.all([import('foliate-js/mobi.js'), import('fflate')]);
      book = await new MOBI({ unzlib: unzlibSync }).open(file);
    }
    const meta = book?.metadata ?? {};
    const title = localizedText(meta.title);
    const authors = extractAuthors(meta.author);
    const language = localizedText(meta.language) ?? null;
    const description = localizedText(meta.description);
    const published = localizedText(meta.published);
    const yearMatch = published?.match(/\b(1[5-9]\d{2}|20\d{2})\b/);
    const year = yearMatch ? Number(yearMatch[1]) : null;
    let cover: Blob | undefined;
    try {
      const raw = await book?.getCover?.();
      if (raw && typeof raw.size === 'number' && raw.size > 0) {
        cover = raw instanceof Blob && raw.type ? raw : new Blob([raw], { type: raw.type || 'image/jpeg' });
      }
    } catch {
      // Cover is optional.
    }
    return { title, authors, language, overview: description, year, cover };
  } finally {
    try {
      book?.destroy?.();
    } catch {
      // Ignore parser teardown errors.
    }
  }
}

async function inspectLocalBook(file: File, format: BookFormat): Promise<LocalImportInfo> {
  try {
    if (format === 'epub') return await inspectEpub(file);
    if (format === 'pdf') return await inspectPdf(file);
    if (format === 'cbz' || format === 'cbr') {
      const kind = await archiveKindOfFile(file);
      if (kind === 'zip' || (kind === 'unknown' && format === 'cbz')) return await inspectCbz(file);
      return await inspectCbr(file);
    }
    if (format === 'fb2' || format === 'mobi' || format === 'azw3') {
      return await inspectFoliateBook(file, format);
    }
  } catch {
    // Metadata and cover extraction are best-effort.
  }
  return {};
}

export function createLocalFolder(name: string, parentId: string | null): FolderRow {
  const db = getDb();
  const normalized = name.trim();
  if (!normalized) throw new Error('Folder name is required.');
  const parent = parentId ? db.folders.get(parentId) : undefined;
  const validParentId = parent?.source === 'local' ? parent.id : null;
  const row: FolderRow = {
    id: `local-folder-${crypto.randomUUID()}`,
    source: 'local',
    name: normalized,
    sortName: normalized.toLowerCase(),
    parentId: validParentId,
    isLibrary: false,
    childCount: 0,
    imageTag: null,
    collectionType: null,
    updatedAt: Date.now(),
  };
  db.folders.insert(row);
  return row;
}

export async function importLocalBook(
  file: File,
  parentId: string | null,
  onProgress?: (loaded: number, total: number) => void,
): Promise<ItemRow> {
  const db = getDb();
  const format = localFormatForFile(file.name);
  if (!format) throw new Error('Unsupported book format.');
  const ext = extensionOf(file.name);
  const id = `local-${crypto.randomUUID()}`;
  const fileName = `${id}.${ext}`;
  const parent = parentId ? db.folders.get(parentId) : undefined;
  const validParentId = parent?.source === 'local' ? parent.id : null;

  await writeLocalStoredFile(fileName, file, onProgress);
  let coverFile: string | undefined;
  let info: LocalImportInfo = {};
  try {
    info = await inspectLocalBook(file, format);
    if (info.cover && info.cover.size > 0) {
      const coverExt = extensionForMime(info.cover.type || 'image/jpeg');
      coverFile = `${id}.cover.${coverExt}`;
      await writeLocalStoredFile(coverFile, info.cover);
    }
  } catch {
    if (coverFile) await deleteLocalStoredFile(coverFile);
    coverFile = undefined;
  }

  const name = info.title?.trim() || baseNameOf(file.name);
  const now = Date.now();
  const row: ItemRow = {
    id,
    source: 'local',
    localFile: fileName,
    localCoverFile: coverFile,
    name,
    sortName: name.toLowerCase(),
    authors: info.authors?.filter(Boolean) ?? [],
    overview: info.overview ?? '',
    year: info.year ?? null,
    genres: [],
    format,
    language: info.language ?? null,
    container: ext,
    path: '',
    size: file.size,
    etag: `${file.size}:${file.lastModified}`,
    imageTag: null,
    backdropTag: null,
    dateCreated: new Date(now).toISOString(),
    parentId: validParentId,
    isFavorite: false,
    played: false,
    serverPercent: 0,
    serverTicks: 0,
    lastPlayedDate: null,
    seriesName: null,
    indexNumber: null,
    updatedAt: now,
  };
  try {
    db.items.insert(row);
  } catch (error) {
    await deleteLocalStoredFile(fileName);
    if (coverFile) await deleteLocalStoredFile(coverFile);
    throw error;
  }
  return row;
}

export async function deleteLocalBook(itemId: string): Promise<void> {
  const db = getDb();
  const item = db.items.get(itemId);
  if (item?.source !== 'local') return;
  if (item.localFile) await deleteLocalStoredFile(item.localFile);
  if (item.localCoverFile) await deleteLocalStoredFile(item.localCoverFile);
  if (db.items.has(itemId)) db.items.delete(itemId);
  if (db.progress.has(itemId)) db.progress.delete(itemId);
  for (const row of [...db.annotations.values()]) {
    if (row.itemId === itemId) db.annotations.delete(row.id);
  }
  for (const row of [...db.queue.values()]) {
    if (row.itemId === itemId) db.queue.delete(row.id);
  }
}

export async function saveLocalBookToDevice(item: Pick<ItemRow, 'name' | 'localFile'>): Promise<boolean> {
  if (!item.localFile) return false;
  const file = await readLocalStoredFile(item.localFile);
  if (!file) throw new Error('The local book file is missing.');
  const ext = extensionOf(item.localFile) || 'bin';
  const safeName =
    (item.name || 'book')
      .replace(/[\\/:*?"<>|]+/g, '')
      .trim()
      .slice(0, 120) || 'book';
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${safeName}.${ext}`;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
