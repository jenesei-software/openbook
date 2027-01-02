/**
 * Isolated access to epub.js internals that aren't part of its documented API.
 * Keeping these in one file makes upgrades of epubjs easier to audit.
 */

export function registerEpubSanitizer(book: any, sanitize: (doc: Document) => void): void {
  try {
    book?.spine?.hooks?.content?.register(sanitize);
  } catch {
    // Older epub.js builds may expose hooks differently.
  }
}

/**
 * epub.js leaves `loading.navigation` unresolved (and emits an unhandled rejection) when
 * the navigation file is missing or malformed, which blocks `book.ready` forever.
 * Resolve navigation with an empty fallback so the book can render and OpenBook can
 * recover the table of contents directly from the EPUB archive.
 */
export function guardEpubNavigation(book: any): void {
  if (!book || typeof book.loadNavigation !== 'function' || book.__obNavigationGuarded) return;
  const original = book.loadNavigation.bind(book);
  book.loadNavigation = async (packaging: any) => {
    try {
      return await original(packaging);
    } catch {
      if (!book.navigation) book.navigation = { toc: [] };
      // rendition.located() reads pageList even when navigation failed to load.
      if (!book.pageList) book.pageList = { pageFromCfi: () => -1 };
      return book.navigation;
    }
  };
  book.__obNavigationGuarded = true;
}

export function epubSpineSections(book: any): any[] {
  try {
    const sections = book?.spine?.spineItems;
    return Array.isArray(sections) ? sections : [];
  } catch {
    return [];
  }
}

export async function loadEpubSection(book: any, section: any): Promise<void> {
  await section?.load?.(book?.load?.bind(book));
}

export function unloadEpubSection(section: any): void {
  try {
    section?.unload?.();
  } catch {
    // Ignore teardown errors.
  }
}

export function findInEpubSection(section: any, text: string): Array<{ cfi: string; excerpt?: string }> {
  try {
    return section?.find?.(text) ?? [];
  } catch {
    return [];
  }
}

export function forEachEpubContent(rendition: any, callback: (contents: any) => void): void {
  try {
    const contents = rendition?.getContents?.();
    if (Array.isArray(contents)) contents.forEach(callback);
  } catch {
    // No sections mounted yet or rendition is being torn down.
  }
}

/** epub.js stores mounted views in a private manager array; re-run layout after CSS changes. */
export function repaginateEpubViews(rendition: any): void {
  try {
    const manager = rendition?.manager;
    const views = manager?.views?._views ?? manager?.views;
    if (!Array.isArray(views)) return;
    for (const view of views) {
      try {
        view?.expand?.();
      } catch {
        // Ignore a view that is mid-teardown.
      }
    }
  } catch {
    // Ignore unavailable internals.
  }
}
