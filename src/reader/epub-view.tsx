import ePub from 'epubjs';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { AnnotationRow } from '../lib/data/db';
import {
  epubSpineSections,
  findInEpubSection,
  forEachEpubContent,
  guardEpubNavigation,
  loadEpubSection,
  registerEpubSanitizer,
  repaginateEpubViews,
  unloadEpubSection,
} from './epub-internals';
import { sanitizeEpubDocument } from './epub-sanitize';
import { applyEpubContentStyles } from './epub-styles';
import { extractEpubTocFallback } from './epub-toc';
import type { ReaderViewHandle, ReaderViewProps, SearchHit, TocItem } from './types';

const HIGHLIGHT_DEFAULT = '#f2b705';

function normalizeHref(href: string): string {
  return decodeURIComponent(href.split('#')[0]).replace(/^\.\//, '').replace(/^\/+/, '');
}

function flattenToc(items: any[], depth = 0, out: TocItem[] = []): TocItem[] {
  for (const item of items ?? []) {
    if (item?.href) {
      out.push({ label: String(item.label || '').trim() || '—', location: String(item.href), depth });
    }
    if (Array.isArray(item?.subitems) && item.subitems.length > 0) {
      flattenToc(item.subitems, depth + 1, out);
    }
  }
  return out;
}

function findTocForHref(toc: TocItem[], href: string | undefined | null): TocItem | null {
  if (!href) return null;
  const target = normalizeHref(href);
  let partial: TocItem | null = null;
  for (const item of toc) {
    const itemHref = normalizeHref(item.location);
    if (itemHref === target) return item;
    if (!partial && (target.endsWith(`/${itemHref}`) || itemHref.endsWith(`/${target}`))) partial = item;
  }
  return partial;
}

/**
 * epub.js never settles `loaded.navigation` when the navigation file is missing or
 * malformed, which also blocks `book.ready` forever. Wait for the book normally, but if
 * only navigation stalls, resolve it so rendering can start and the fallback TOC can load.
 */
function ensureEpubFallbacks(book: any): void {
  if (!book.navigation) book.navigation = { toc: [] };
  // rendition.located() reads pageList even when navigation failed to load.
  if (!book.pageList) book.pageList = { pageFromCfi: () => -1 };
}

interface EpubViewProps extends ReaderViewProps {
  annotations?: AnnotationRow[];
}

export const EpubView = forwardRef<ReaderViewHandle, EpubViewProps>(function EpubView(
  {
    data,
    settings,
    theme,
    initialLocation,
    initialPercent,
    annotations = [],
    onReady,
    onLocation,
    onToc,
    onSelection,
    onSearchResults,
    onError,
    onToggleChrome,
    chromeVisible,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const renditionRef = useRef<any>(null);
  const bookRef = useRef<any>(null);
  const tocRef = useRef<TocItem[]>([]);
  const currentCfiRef = useRef<string | null>(initialLocation ?? null);
  const initialPercentRef = useRef(initialPercent ?? 0);
  initialPercentRef.current = initialPercent ?? 0;
  const locationsReadyRef = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const callbacksRef = useRef({
    onReady,
    onLocation,
    onToc,
    onSelection,
    onSearchResults,
    onError,
    onToggleChrome,
    chromeVisible,
  });
  callbacksRef.current = {
    onReady,
    onLocation,
    onToc,
    onSelection,
    onSearchResults,
    onError,
    onToggleChrome,
    chromeVisible,
  };
  const searchTokenRef = useRef(-1);
  const directionRef = useRef<'ltr' | 'rtl' | null>(null);
  const renderedHighlightsRef = useRef<Map<string, string>>(new Map());
  const pendingLocationRef = useRef<any>(null);
  const [ready, setReady] = useState(false);

  const reportLocation = (location: any) => {
    try {
      const cfi: string = location?.start?.cfi ?? '';
      if (cfi) currentCfiRef.current = cfi;
      const locationsReady = locationsReadyRef.current;
      // A freshly created book has no location map yet. Reporting the spine-index fallback
      // at that point produces wrong percentages (e.g. "70%" for chapter two) and would
      // overwrite real progress after switching reading modes. Keep the saved percentage
      // until the map is ready, but still report the page number right away so the reader
      // does not show a stale "1" while locations are being generated.
      if (!locationsReady) pendingLocationRef.current = location;
      const book = bookRef.current;
      let percent: number | undefined;
      if (locationsReady) {
        if (book?.locations?.length?.() > 0 && cfi) {
          try {
            percent = book.locations.percentageFromCfi(cfi);
          } catch {
            percent = undefined;
          }
        }
        if (percent === undefined) percent = location?.start?.percentage;
        if (percent === undefined && book?.spine) {
          const index = location?.start?.index ?? 0;
          const total = book.spine.length || 1;
          const displayed = location?.start?.displayed;
          const within = displayed?.total ? (displayed.page - 1) / displayed.total : 0;
          percent = Math.max(0, Math.min(1, (index + within) / total));
        }
      } else {
        percent = initialPercentRef.current;
      }
      const scrolled = settingsRef.current.flow === 'scrolled';
      // In continuous scroll mode epub.js can report atEnd for a partially filled window;
      // only the paginated mode treats the final page as the end of the book.
      if (!scrolled && location?.atEnd) percent = 1;
      const href = location?.start?.href;
      const tocEntry = findTocForHref(tocRef.current, href);
      callbacksRef.current.onLocation({
        percent: Math.max(0, Math.min(1, Number(percent) || 0)),
        location: cfi,
        chapter: tocEntry?.label ?? null,
        tocLocation: tocEntry?.location ?? null,
        page: scrolled ? null : (location?.start?.displayed?.page ?? null),
        pageCount: scrolled ? null : (location?.start?.displayed?.total ?? null),
      });
    } catch {
      // Ignore malformed location events.
    }
  };

  // Load the book and render it for the current flow mode.
  useEffect(() => {
    let disposed = false;
    const container = containerRef.current;
    if (!container) return;
    setReady(false);
    renderedHighlightsRef.current.clear();
    locationsReadyRef.current = false;
    pendingLocationRef.current = null;

    const startLocation = currentCfiRef.current || initialLocation || null;

    const book = ePub(data.slice(0));
    guardEpubNavigation(book);
    bookRef.current = book;
    let rendition: any = null;

    (async () => {
      try {
        try {
          await book.ready;
        } catch (error) {
          // A broken navigation document can reject book.ready even though the book itself
          // loaded; keep going when the spine is available and recover the TOC below.
          if (epubSpineSections(book).length === 0) throw error;
          ensureEpubFallbacks(book);
        }
        if (disposed) return;

        registerEpubSanitizer(book, sanitizeEpubDocument);

        let toc: TocItem[] = [];
        try {
          const nav = await book.loaded.navigation;
          toc = flattenToc(nav?.toc ?? []);
        } catch {
          toc = [];
        }
        if (toc.length === 0) {
          toc = await extractEpubTocFallback(data);
          if (disposed) return;
        }
        tocRef.current = toc;
        callbacksRef.current.onToc(tocRef.current);

        rendition = book.renderTo(container, {
          width: '100%',
          height: '100%',
          flow: settingsRef.current.flow === 'scrolled' ? 'scrolled-doc' : 'paginated',
          manager: settingsRef.current.flow === 'scrolled' ? 'continuous' : 'default',
          spread: 'none',
          minSpreadWidth: 100000,
          allowScriptedContent: true,
        });
        renditionRef.current = rendition;

        const direction = settingsRef.current.rtl ? 'rtl' : 'ltr';
        directionRef.current = direction;
        try {
          rendition.direction(direction);
        } catch {
          // Older builds may not expose direction changes before display.
        }

        rendition.hooks.content.register((contents: any) => {
          applyEpubContentStyles(contents, settingsRef.current, themeRef.current);
          try {
            const doc = contents.document as Document;
            // Window-level capture listeners are more reliable in sandboxed iframes on iOS Safari.
            const sink = contents.window ?? doc;
            // epub.js only emits "selected" for a non-empty range, never when the selection
            // collapses or is cleared. Watch the iframe selection so the action bar goes away.
            const notifyIfSelectionEmpty = () => {
              try {
                const selection = contents.window?.getSelection?.();
                if (!selection || selection.isCollapsed || !String(selection.toString()).trim()) {
                  callbacksRef.current.onSelection?.(null);
                }
              } catch {
                callbacksRef.current.onSelection?.(null);
              }
            };
            let selectionTimer: number | undefined;
            const onSelectionChange = () => {
              if (selectionTimer) window.clearTimeout(selectionTimer);
              selectionTimer = window.setTimeout(notifyIfSelectionEmpty, 180);
            };
            doc.addEventListener('selectionchange', onSelectionChange, { passive: true });
            sink.addEventListener(
              'pointerup',
              () => {
                window.setTimeout(notifyIfSelectionEmpty, 60);
              },
              { capture: true, passive: true },
            );
            const handleTap = (clientX: number, target: EventTarget | null): boolean => {
              const element = target as HTMLElement | null;
              if (element?.closest?.('a')) return false;
              try {
                const selected = String(contents.window.getSelection()?.toString() ?? '').trim();
                if (selected) return false;
              } catch {
                // Selection not readable; continue with the tap.
              }
              // While the reader controls are visible, any tap on the page just hides them.
              if (callbacksRef.current.chromeVisible) {
                callbacksRef.current.onToggleChrome?.();
                return true;
              }
              if (settingsRef.current.flow !== 'paged') {
                callbacksRef.current.onToggleChrome?.();
                return true;
              }
              // epub.js sizes a paginated iframe to the width of the whole chapter (several
              // columns), so iframe.innerWidth is not the visible page width, and clientX is
              // local to the iframe rather than the screen. Map the tap back to the on-screen
              // reading column using the iframe's actual position in the host container.
              const host = containerRef.current;
              let relative = 0.5;
              if (host) {
                const hostRect = host.getBoundingClientRect();
                if (hostRect.width > 0) {
                  let frameLeft = hostRect.left;
                  try {
                    const frame = Array.from(host.querySelectorAll('iframe')).find(
                      (candidate) => candidate.contentWindow === contents.window,
                    );
                    if (frame) frameLeft = frame.getBoundingClientRect().left;
                  } catch {
                    // Fall back to the host's left edge.
                  }
                  relative = (frameLeft + clientX - hostRect.left) / hostRect.width;
                }
              }
              if (relative < 0.28) {
                try {
                  rendition.prev?.();
                } catch {
                  // Ignore.
                }
              } else if (relative > 0.72) {
                try {
                  rendition.next?.();
                } catch {
                  // Ignore.
                }
              } else {
                callbacksRef.current.onToggleChrome?.();
              }
              return true;
            };

            // Touch taps must be handled explicitly: iOS Safari does not synthesize click events
            // for taps on non-interactive elements (paragraphs) inside a sandboxed iframe.
            // preventDefault() on touchend suppresses the compatibility click; otherwise that
            // click lands on the chrome catcher inserted by this very tap and hides it again.
            let touchStart: { x: number; y: number; time: number } | null = null;
            let lastTouchHandled = 0;
            sink.addEventListener(
              'touchstart',
              (event: TouchEvent) => {
                if (event.touches.length !== 1) {
                  touchStart = null;
                  return;
                }
                const touch = event.touches[0];
                touchStart = { x: touch.clientX, y: touch.clientY, time: Date.now() };
              },
              { capture: true, passive: true },
            );
            sink.addEventListener(
              'touchend',
              (event: TouchEvent) => {
                if (!touchStart || event.changedTouches.length !== 1) {
                  touchStart = null;
                  return;
                }
                const touch = event.changedTouches[0];
                const dx = Math.abs(touch.clientX - touchStart.x);
                const dy = Math.abs(touch.clientY - touchStart.y);
                const dt = Date.now() - touchStart.time;
                const target = event.target;
                touchStart = null;
                if (dx > 12 || dy > 12 || dt > 600) return;
                if (!handleTap(touch.clientX, target)) return;
                lastTouchHandled = Date.now();
                if (event.cancelable) event.preventDefault();
              },
              { capture: true, passive: false },
            );
            sink.addEventListener(
              'touchcancel',
              () => {
                touchStart = null;
              },
              { capture: true, passive: true },
            );
            // Mouse/pen (desktop) taps arrive as ordinary clicks. Ignore a compatibility click
            // right after a handled touch tap.
            sink.addEventListener(
              'click',
              (event: MouseEvent) => {
                if (Date.now() - lastTouchHandled < 500) return;
                handleTap(event.clientX, event.target);
              },
              true,
            );
          } catch {
            // Ignore listener failures in sandboxed frames.
          }
        });

        rendition.on('relocated', reportLocation);
        rendition.on('selected', (cfiRange: string, contents: any) => {
          try {
            const text = String(contents.window.getSelection()?.toString() ?? '').trim();
            if (text) callbacksRef.current.onSelection?.({ text, location: cfiRange });
          } catch {
            // Selection can vanish between frames.
          }
        });

        if (disposed) return;
        if (startLocation && /^epubcfi\(/.test(startLocation)) {
          await rendition.display(startLocation);
        } else if ((initialPercent ?? 0) > 0.005) {
          try {
            await book.locations.generate(1200);
            locationsReadyRef.current = true;
            const cfi = book.locations.cfiFromPercentage(initialPercent ?? 0);
            await rendition.display(cfi || undefined);
          } catch {
            await rendition.display();
          }
        } else {
          await rendition.display();
        }

        if (disposed) return;
        setReady(true);
        callbacksRef.current.onReady?.();

        if (!book.locations.length?.()) {
          try {
            await book.locations.generate(1200);
          } catch {
            // Percentages then remain approximate.
          }
        }
        if (disposed) return;
        locationsReadyRef.current = true;
        const pending = pendingLocationRef.current;
        pendingLocationRef.current = null;
        let flushed: any = pending;
        try {
          const current = rendition.currentLocation?.();
          if (current?.start) flushed = current;
        } catch {
          // Use the queued location.
        }
        if (flushed) reportLocation(flushed);
      } catch (error) {
        if (disposed) return;
        callbacksRef.current.onError?.(error instanceof Error ? error.message : 'Could not open this EPUB.');
      }
    })();

    return () => {
      disposed = true;
      searchTokenRef.current = -1;
      try {
        rendition?.destroy?.();
      } catch {
        // Ignore teardown errors.
      }
      try {
        book.destroy?.();
      } catch {
        // Ignore teardown errors.
      }
      renditionRef.current = null;
      bookRef.current = null;
      directionRef.current = null;
      setReady(false);
    };
    // Re-initialise only when the file or flow mode changes; other settings are applied in place.
  }, [data, settings.flow]);

  // Apply appearance changes (font, line height, colours, justification) to every open section.
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    forEachEpubContent(rendition, (contents) => applyEpubContentStyles(contents, settings, theme));
    repaginateEpubViews(rendition);
  }, [settings, theme]);

  // Reading direction changes. epub.js clears and re-renders the whole view on every
  // direction() call, so only call it when the direction actually changed after mount.
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    const next = settings.rtl ? 'rtl' : 'ltr';
    if (directionRef.current === next) return;
    directionRef.current = next;
    try {
      rendition.direction(next);
    } catch {
      // Ignore unsupported direction changes.
    }
  }, [settings.rtl, ready]);

  // Draw persisted highlights and notes.
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition || !ready) return;
    try {
      const next = new Map<string, string>();
      for (const annotation of annotations) {
        if (annotation.deleted) continue;
        if (annotation.kind !== 'highlight' && annotation.kind !== 'note') continue;
        if (!annotation.location.startsWith('epubcfi(')) continue;
        next.set(annotation.id, annotation.location);
        const already = renderedHighlightsRef.current.get(annotation.id);
        if (already === annotation.location) continue;
        const color = annotation.color || HIGHLIGHT_DEFAULT;
        try {
          rendition.annotations.highlight(
            annotation.location,
            { id: annotation.id },
            () => undefined,
            `ob-hl-${annotation.id}`,
            {
              fill: color,
              'fill-opacity': theme.dark ? 0.45 : 0.32,
              'mix-blend-mode': theme.dark ? 'screen' : 'multiply',
            },
          );
        } catch {
          // Range can be outside the rendered section; epub.js draws it once loaded.
        }
      }
      for (const [id, location] of renderedHighlightsRef.current) {
        if (next.get(id) !== location) {
          try {
            rendition.annotations.remove(location, 'highlight');
          } catch {
            // Already gone.
          }
        }
      }
      renderedHighlightsRef.current = next;
    } catch {
      // Ignore annotation errors.
    }
  }, [annotations, ready, theme.dark]);

  useImperativeHandle(
    ref,
    () => ({
      next() {
        try {
          renditionRef.current?.next?.();
        } catch {
          // Ignore.
        }
      },
      prev() {
        try {
          renditionRef.current?.prev?.();
        } catch {
          // Ignore.
        }
      },
      goTo(location: string) {
        try {
          void renditionRef.current?.display?.(location);
        } catch {
          // Ignore.
        }
      },
      goToPercent(percent: number) {
        const book = bookRef.current;
        const rendition = renditionRef.current;
        if (!book || !rendition) return;
        try {
          if (book.locations?.length?.() > 0) {
            const cfi = book.locations.cfiFromPercentage(Math.max(0, Math.min(1, percent)));
            if (cfi) void rendition.display(cfi);
          }
        } catch {
          // Ignore.
        }
      },
      async search(query: string, token: number) {
        const book = bookRef.current;
        if (!book) return;
        searchTokenRef.current = token;
        const text = query.trim();
        if (!text) {
          callbacksRef.current.onSearchResults?.(token, [], true);
          return;
        }
        const needle = text.toLowerCase();
        let total = 0;
        try {
          const sections = epubSpineSections(book);
          for (const section of sections) {
            if (searchTokenRef.current !== token) return;
            try {
              await loadEpubSection(book, section);
              if (searchTokenRef.current !== token) {
                unloadEpubSection(section);
                return;
              }
              const found = findInEpubSection(section, text);
              const batch: SearchHit[] = [];
              for (const hit of found) {
                if (total >= 80) break;
                const excerpt = String(hit.excerpt ?? '');
                const index = excerpt.toLowerCase().indexOf(needle);
                const before = index >= 0 ? excerpt.slice(Math.max(0, index - 42), index) : excerpt.slice(0, 42);
                const match = index >= 0 ? excerpt.slice(index, index + text.length) : text;
                const after = index >= 0 ? excerpt.slice(index + text.length, index + text.length + 42) : '';
                batch.push({
                  location: hit.cfi,
                  chapter: findTocForHref(tocRef.current, section.href)?.label ?? null,
                  before: before.replace(/\s+/g, ' '),
                  match,
                  after: after.replace(/\s+/g, ' '),
                });
                total += 1;
              }
              unloadEpubSection(section);
              if (batch.length > 0) callbacksRef.current.onSearchResults?.(token, batch, false);
              if (total >= 80) break;
            } catch {
              unloadEpubSection(section);
            }
          }
          if (searchTokenRef.current === token) callbacksRef.current.onSearchResults?.(token, [], true);
        } catch (error) {
          if (searchTokenRef.current === token) {
            callbacksRef.current.onSearchResults?.(token, [], true);
            callbacksRef.current.onError?.(error instanceof Error ? error.message : 'Search failed.');
          }
        }
      },
      cancelSearch() {
        searchTokenRef.current = -1;
      },
      clearSelection() {
        forEachEpubContent(renditionRef.current, (contents) => {
          try {
            contents.window.getSelection()?.removeAllRanges();
          } catch {
            // Ignore.
          }
        });
      },
      zoomIn() {
        // EPUB text scale is controlled through font size.
      },
      zoomOut() {
        // EPUB text scale is controlled through font size.
      },
      addHighlight(id: string, location: string, color: string) {
        const rendition = renditionRef.current;
        if (!rendition) return;
        try {
          rendition.annotations.highlight(location, { id }, () => undefined, `ob-hl-${id}`, {
            fill: color || HIGHLIGHT_DEFAULT,
            'fill-opacity': themeRef.current.dark ? 0.45 : 0.32,
            'mix-blend-mode': themeRef.current.dark ? 'screen' : 'multiply',
          });
          renderedHighlightsRef.current.set(id, location);
        } catch {
          // Ignore.
        }
      },
      removeHighlight(location: string) {
        try {
          renditionRef.current?.annotations?.remove?.(location, 'highlight');
        } catch {
          // Ignore.
        }
      },
    }),
    [],
  );

  return (
    <div
      ref={containerRef}
      className={`ob-epub h-full w-full${settings.flow === 'scrolled' ? ' ob-epub--scrolled' : ''}`}
      data-ready={ready ? 'true' : 'false'}
    />
  );
});
