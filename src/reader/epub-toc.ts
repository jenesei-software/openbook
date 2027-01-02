import type { TocItem } from './types';

interface ManifestItem {
  id: string;
  href: string;
  zipPath: string;
  mediaType: string;
  properties: string[];
}

function localName(element: Element): string {
  return (element.localName || element.tagName || '').toLowerCase();
}

function allElements(root: Document | Element): Element[] {
  if (root.nodeType === 9) {
    const doc = root as Document;
    const documentElement = doc.documentElement;
    if (!documentElement) return [];
    return [documentElement, ...Array.from(documentElement.getElementsByTagName('*'))];
  }
  const element = root as Element;
  return [element, ...Array.from(element.getElementsByTagName('*'))];
}

function elementsByLocalName(root: Document | Element, name: string): Element[] {
  const target = name.toLowerCase();
  return allElements(root).filter((element) => localName(element) === target);
}

function firstByLocalName(root: Document | Element, name: string): Element | null {
  return elementsByLocalName(root, name)[0] ?? null;
}

function cleanText(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseMarkup(source: string): Document {
  const parser = new DOMParser();
  let doc = parser.parseFromString(source, 'application/xml');
  if (
    doc.documentElement?.localName.toLowerCase() === 'parsererror' ||
    elementsByLocalName(doc, 'parsererror').length > 0
  ) {
    doc = parser.parseFromString(source, 'text/html');
  }
  return doc;
}

function normalizeZipPath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(0, index) : '';
}

function decodeHrefPath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

function relativePath(fromDir: string, targetPath: string): string {
  const fromParts = fromDir ? fromDir.split('/') : [];
  const targetParts = targetPath.split('/');
  let shared = 0;
  while (shared < fromParts.length && shared < targetParts.length - 1 && fromParts[shared] === targetParts[shared]) {
    shared += 1;
  }
  const up = fromParts.length - shared;
  return [...Array.from({ length: up }, () => '..'), ...targetParts.slice(shared)].join('/');
}

function resolveHref(sourceZipPath: string, href: string | null | undefined, opfDir: string): string | null {
  const raw = String(href ?? '').trim();
  if (!raw || raw.startsWith('#')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  const hashIndex = raw.indexOf('#');
  const rawPath = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
  const fragment = hashIndex >= 0 ? raw.slice(hashIndex) : '';
  if (!rawPath) return null;
  const zipPath = normalizeZipPath(`${dirname(sourceZipPath)}/${decodeHrefPath(rawPath)}`);
  if (!zipPath) return null;
  return `${relativePath(opfDir, zipPath)}${fragment}`;
}

interface ListContext {
  sourceZipPath: string;
  opfDir: string;
  out: TocItem[];
}

function nestedListsOf(item: Element): Element[] {
  const lists: Element[] = [];
  const visit = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      const name = localName(child);
      if (name === 'ol' || name === 'ul') lists.push(child);
      else visit(child);
    }
  };
  visit(item);
  return lists;
}

function itemLabel(item: Element): { label: string; href: string | null } {
  let href: string | null = null;
  let text = '';
  const visit = (parent: Element) => {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === 3) {
        text += node.nodeValue ?? '';
        continue;
      }
      if (node.nodeType !== 1) continue;
      const element = node as Element;
      const name = localName(element);
      if (name === 'ol' || name === 'ul') continue;
      if (name === 'a' && href === null) href = element.getAttribute('href');
      visit(element);
    }
  };
  visit(item);
  const anchor = Array.from(item.children).find((child) => localName(child) === 'a');
  if (!href && anchor) href = anchor.getAttribute('href');
  return { label: cleanText(text), href };
}

function parseHtmlList(list: Element, depth: number, context: ListContext): void {
  for (const child of Array.from(list.children)) {
    if (localName(child) !== 'li') continue;
    const { label, href } = itemLabel(child);
    if (href && label) {
      const location = resolveHref(context.sourceZipPath, href, context.opfDir);
      if (location) context.out.push({ label, location, depth });
    } else if (href) {
      const location = resolveHref(context.sourceZipPath, href, context.opfDir);
      if (location) context.out.push({ label: label || '—', location, depth });
    }
    for (const nested of nestedListsOf(child)) parseHtmlList(nested, depth + 1, context);
  }
}

function parseHtmlToc(source: string, sourceZipPath: string, opfDir: string): TocItem[] {
  let doc: Document;
  try {
    doc = parseMarkup(source);
  } catch {
    return [];
  }
  const navs = elementsByLocalName(doc, 'nav');
  let root: Element | null = null;
  if (navs.length > 0) {
    root =
      navs.find((nav) => {
        const type =
          nav.getAttribute('epub:type') ??
          nav.getAttribute('type') ??
          nav.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type') ??
          '';
        return /(^|\s)toc(\s|$)/i.test(type);
      }) ?? navs[0];
  }
  if (!root) {
    const candidates = allElements(doc);
    root =
      candidates.find((element) => {
        const marker = `${element.getAttribute('id') ?? ''} ${element.getAttribute('class') ?? ''}`;
        return /(^|[\s_-])(toc|contents|table-of-contents)([\s_-]|$)/i.test(marker);
      }) ??
      candidates.find((element) => localName(element) === 'body') ??
      doc.documentElement;
  }
  if (!root) return [];
  const context: ListContext = { sourceZipPath, opfDir, out: [] };
  const list =
    localName(root) === 'ol' || localName(root) === 'ul'
      ? root
      : (elementsByLocalName(root, 'ol')[0] ?? elementsByLocalName(root, 'ul')[0] ?? null);
  if (list) {
    parseHtmlList(list, 0, context);
    return context.out;
  }
  for (const anchor of elementsByLocalName(root, 'a')) {
    const label = cleanText(anchor.textContent);
    const location = resolveHref(sourceZipPath, anchor.getAttribute('href'), opfDir);
    if (label && location) context.out.push({ label, location, depth: 0 });
  }
  return context.out;
}

function parseNcxPoints(parent: Element, depth: number, context: ListContext): void {
  const points = Array.from(parent.children).filter((child) => localName(child) === 'navpoint');
  for (const point of points) {
    const labelElement = Array.from(point.children).find((child) => localName(child) === 'navlabel');
    const contentElement = Array.from(point.children).find((child) => localName(child) === 'content');
    const label = cleanText(labelElement?.textContent) || cleanText(contentElement?.textContent) || '—';
    const location = resolveHref(context.sourceZipPath, contentElement?.getAttribute('src'), context.opfDir);
    if (location) context.out.push({ label, location, depth });
    parseNcxPoints(point, depth + 1, context);
  }
}

function parseNcxToc(source: string, sourceZipPath: string, opfDir: string): TocItem[] {
  let doc: Document;
  try {
    doc = parseMarkup(source);
  } catch {
    return [];
  }
  const context: ListContext = { sourceZipPath, opfDir, out: [] };
  const navMap = firstByLocalName(doc, 'navmap');
  if (navMap) parseNcxPoints(navMap, 0, context);
  if (context.out.length === 0) {
    // Some malformed NCX files nest navPoint entries outside a navMap; walk roots.
    const roots = elementsByLocalName(doc, 'navpoint').filter(
      (point) => localName(point.parentElement ?? point) !== 'navpoint',
    );
    for (const point of roots) {
      const labelElement = Array.from(point.children).find((child) => localName(child) === 'navlabel');
      const contentElement = Array.from(point.children).find((child) => localName(child) === 'content');
      const location = resolveHref(sourceZipPath, contentElement?.getAttribute('src'), opfDir);
      if (location) context.out.push({ label: cleanText(labelElement?.textContent) || '—', location, depth: 0 });
      parseNcxPoints(point, 1, context);
    }
  }
  return context.out;
}

/**
 * Fallback table-of-contents reader for EPUBs whose navigation confuses epub.js.
 * It understands EPUB 3 nav documents (even when the nav item lacks valid EPUB 3 markup),
 * EPUB 2 NCX files (case-insensitive) and legacy HTML contents pages referenced by the guide.
 */
export async function extractEpubTocFallback(data: ArrayBuffer): Promise<TocItem[]> {
  try {
    const { unzipSync, strFromU8 } = await import('fflate');
    const archiveBytes = new Uint8Array(data);
    const toText = (bytes: Uint8Array | undefined): string | null => {
      if (!bytes) return null;
      try {
        return strFromU8(bytes);
      } catch {
        return null;
      }
    };

    // Only inflate the package metadata first; TOC documents are read in a second pass.
    const metadataEntries = unzipSync(archiveBytes, {
      filter: (entry) => {
        const name = normalizeZipPath(entry.name).toLowerCase();
        return name === 'meta-inf/container.xml' || name.endsWith('.opf');
      },
    });
    const metadataFiles = new Map<string, Uint8Array>();
    for (const [name, bytes] of Object.entries(metadataEntries)) {
      metadataFiles.set(normalizeZipPath(name), bytes);
    }
    const readMetadata = (path: string): string | null =>
      toText(metadataFiles.get(normalizeZipPath(path))) ??
      toText(metadataFiles.get(normalizeZipPath(decodeHrefPath(path))) ?? undefined);

    const containerXml = readMetadata('META-INF/container.xml');
    let opfPath = '';
    if (containerXml) {
      try {
        const rootfile = firstByLocalName(parseMarkup(containerXml), 'rootfile');
        opfPath = normalizeZipPath(rootfile?.getAttribute('full-path') ?? '');
      } catch {
        opfPath = '';
      }
    }
    if (!opfPath) {
      opfPath = [...metadataFiles.keys()].find((name) => name.toLowerCase().endsWith('.opf')) ?? '';
    }
    const opfXml = opfPath ? readMetadata(opfPath) : null;
    if (!opfXml) return [];
    let opf: Document;
    try {
      opf = parseMarkup(opfXml);
    } catch {
      return [];
    }
    const opfDir = dirname(opfPath);
    const manifestNode = firstByLocalName(opf, 'manifest') ?? opf;
    const manifest = new Map<string, ManifestItem>();
    const manifestItems: ManifestItem[] = [];
    for (const item of elementsByLocalName(manifestNode, 'item')) {
      const id = item.getAttribute('id') ?? '';
      const rawHref = item.getAttribute('href') ?? '';
      if (!id || !rawHref) continue;
      const href = decodeHrefPath(rawHref.split('#')[0]);
      const entry: ManifestItem = {
        id,
        href,
        zipPath: normalizeZipPath(`${opfDir}/${href}`),
        mediaType: (item.getAttribute('media-type') ?? '').toLowerCase(),
        properties: (item.getAttribute('properties') ?? '').toLowerCase().split(/\s+/).filter(Boolean),
      };
      manifest.set(id, entry);
      manifestItems.push(entry);
    }

    const spineNode = firstByLocalName(opf, 'spine');
    const spineTocId = spineNode?.getAttribute('toc') ?? '';
    const guideToc = elementsByLocalName(opf, 'reference').find(
      (reference) => (reference.getAttribute('type') ?? '').toLowerCase() === 'toc',
    );
    const guideHref = guideToc?.getAttribute('href') ?? '';
    const guideZipPath = guideHref ? normalizeZipPath(`${opfDir}/${decodeHrefPath(guideHref.split('#')[0])}`) : '';

    interface Candidate {
      zipPath: string;
      kind: 'html' | 'ncx';
    }
    const candidates: Candidate[] = [];
    const addCandidate = (item: ManifestItem | undefined) => {
      if (!item) return;
      const kind: 'html' | 'ncx' =
        item.mediaType === 'application/x-dtbncx+xml' || item.href.toLowerCase().endsWith('.ncx') ? 'ncx' : 'html';
      if (!candidates.some((candidate) => candidate.zipPath === item.zipPath && candidate.kind === kind)) {
        candidates.push({ zipPath: item.zipPath, kind });
      }
    };

    // Priority: official EPUB 3 nav, NCX, guide contents page, named nav/toc documents.
    for (const item of manifestItems) {
      if (item.properties.includes('nav')) addCandidate(item);
    }
    if (spineTocId && manifest.has(spineTocId)) addCandidate(manifest.get(spineTocId));
    for (const item of manifestItems) {
      if (item.mediaType === 'application/x-dtbncx+xml') addCandidate(item);
    }
    if (guideZipPath) {
      const guideItem = manifestItems.find((item) => item.zipPath === guideZipPath);
      if (guideItem) addCandidate(guideItem);
      else candidates.push({ zipPath: guideZipPath, kind: 'html' });
    }
    for (const item of manifestItems) {
      if (/(^|\/)(nav|toc|contents)\.x?html?$/i.test(item.zipPath)) addCandidate(item);
    }
    const ncxById = manifest.get(spineTocId);
    if (ncxById) addCandidate(ncxById);
    if (candidates.length === 0) return [];

    const candidatePaths = new Set(candidates.map((candidate) => candidate.zipPath));
    const tocEntries = unzipSync(archiveBytes, {
      filter: (entry) => candidatePaths.has(normalizeZipPath(entry.name)),
    });
    const tocFiles = new Map<string, Uint8Array>();
    for (const [name, bytes] of Object.entries(tocEntries)) {
      tocFiles.set(normalizeZipPath(name), bytes);
    }
    const readToc = (path: string): string | null =>
      toText(tocFiles.get(normalizeZipPath(path))) ?? toText(tocFiles.get(normalizeZipPath(decodeHrefPath(path))));

    for (const candidate of candidates) {
      const source = readToc(candidate.zipPath);
      if (!source) continue;
      const items =
        candidate.kind === 'ncx'
          ? parseNcxToc(source, candidate.zipPath, opfDir)
          : parseHtmlToc(source, candidate.zipPath, opfDir);
      if (items.length > 0) return items;
    }
    return [];
  } catch {
    return [];
  }
}
