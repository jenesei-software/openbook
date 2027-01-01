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
