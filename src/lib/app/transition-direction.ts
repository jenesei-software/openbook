export type PageTransitionDirection = 'up' | 'forward' | 'back';

function pathSegments(pathname: string): string[] {
  return pathname.split('/').filter(Boolean);
}

function isBookDetail(pathname: string): boolean {
  return pathname.startsWith('/book/');
}

function isCollectionDetail(pathname: string): boolean {
  return pathname.startsWith('/collection/');
}

function folderChain(folderId: string, getFolderParent: (id: string) => string | null): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  let current: string | null = folderId;
  while (current && !seen.has(current)) {
    seen.add(current);
    chain.unshift(current);
    current = getFolderParent(current);
  }
  return chain;
}

function getFolderTransitionDirection(
  fromFolder: string | null,
  toFolder: string | null,
  getFolderParent: (id: string) => string | null,
): PageTransitionDirection | null {
  if (fromFolder === toFolder) return null;
  if (!fromFolder) return toFolder ? 'forward' : null;
  if (!toFolder) return 'back';
  const from = folderChain(fromFolder, getFolderParent);
  const to = folderChain(toFolder, getFolderParent);
  const goingDeeper = from.length < to.length && from.every((segment, index) => to[index] === segment);
  if (goingDeeper) return 'forward';
  const goingBack = to.length < from.length && to.every((segment, index) => from[index] === segment);
  if (goingBack) return 'back';
  return null;
}

export function getTransitionFolder(pathname: string, search: unknown): string | null {
  if (pathname !== '/library' || !search || typeof search !== 'object') return null;
  const folder = (search as { folder?: unknown }).folder;
  return typeof folder === 'string' && folder && folder !== '__root__' ? folder : null;
}

export function getPageTransitionDirection(
  fromPathname: string | null,
  toPathname: string,
  fromFolder: string | null = null,
  toFolder: string | null = null,
  getFolderParent: (id: string) => string | null = () => null,
): PageTransitionDirection | null {
  if (!fromPathname) return null;
  if (fromPathname === toPathname) {
    if (fromPathname !== '/library') return null;
    return getFolderTransitionDirection(fromFolder, toFolder, getFolderParent);
  }

  // Book and collection details are leaves of the navigation tree: entering them goes
  // deeper (slide forward), leaving them returns to the parent (slide back).
  const fromBook = isBookDetail(fromPathname);
  const toBook = isBookDetail(toPathname);
  if (!fromBook && toBook) return 'forward';
  if (fromBook && !toBook) return 'back';

  const fromCollection = isCollectionDetail(fromPathname);
  const toCollection = isCollectionDetail(toPathname);
  if (!fromCollection && toCollection) return 'forward';
  if (fromCollection && !toCollection) return 'back';

  const from = pathSegments(fromPathname);
  const to = pathSegments(toPathname);
  const goingDeeper =
    from.length > 0 && from.length < to.length && from.every((segment, index) => to[index] === segment);
  const goingBack =
    to.length > 0 && to.length < from.length && to.every((_segment, index) => from[index] === to[index]);
  if (goingDeeper) return 'forward';
  if (goingBack) return 'back';
  return 'up';
}
