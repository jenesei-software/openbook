import ePub from 'epubjs';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { AnnotationRow } from '../lib/db';
import type { ReaderSettings, ReaderThemeColors } from '../lib/settings';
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

function styleCss(settings: ReaderSettings, theme: ReaderThemeColors): string {
  const font =
    settings.font === 'publisher'
      ? null
      : (() => {
          switch (settings.font) {
            case 'serif':
              return "Georgia, 'Iowan Old Style', 'Times New Roman', serif";
            case 'sans':
              return "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
            case 'mono':
              return "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
            default:
              return null;
          }
        })();
  const textAlign = settings.justify ? 'justify' : 'start';
  const textAlignLast = settings.justify ? 'start' : 'auto';
  const hyphens = settings.justify ? 'auto' : 'manual';
  return `
    html, body { background: ${theme.bg} !important; color: ${theme.fg} !important; }
    html { font-size: ${settings.fontSize}% !important; }
    body {
      font-size: 1rem !important;
      line-height: ${settings.lineHeight} !important;
      text-align: start !important;
      padding-left: ${settings.margin}px !important;
      padding-right: ${settings.margin}px !important;
      ${settings.flow === 'scrolled' ? 'max-width: 760px !important; margin-left: auto !important; margin-right: auto !important;' : ''}
      ${theme.bold ? 'font-weight: 600 !important;' : ''}
      box-sizing: border-box;
    }
    body p:not([data-ob-align-preserve]),
    body div:not([data-ob-align-preserve]),
    body li:not([data-ob-align-preserve]),
    body dd:not([data-ob-align-preserve]),
    body dt:not([data-ob-align-preserve]),
    body blockquote:not([data-ob-align-preserve]) {
      text-align: ${textAlign} !important;
      text-align-last: ${textAlignLast} !important;
      -webkit-hyphens: ${hyphens};
      hyphens: ${hyphens};
      word-break: ${settings.justify ? 'break-word' : 'normal'};
    }
    ${font ? `body, body *:not(code):not(pre):not(kbd):not(samp) { font-family: ${font} !important; }` : ''}
    a, a * { color: ${theme.accent} !important; }
    img, svg, video { max-width: 100% !important; height: auto !important; }
    pre, code { white-space: pre-wrap !important; word-break: break-word; }
    ::selection { background: ${theme.accent}55; }
  `;
}

// Remember prose that the publisher centred/right-aligned (titles, captions, verses)
// before our reader styles override text alignment, so justification/ragged-right
// only affects normal paragraphs.
function markPublisherAlignment(contents: any): void {
  try {
    const doc: Document = contents.document;
    const win: Window | undefined = contents.window ?? doc?.defaultView ?? undefined;
    if (!doc?.documentElement || !win || doc.documentElement.dataset.obAlignmentMarked) return;
    for (const element of Array.from(doc.querySelectorAll('p, div, li, dd, dt, blockquote'))) {
      const align = win.getComputedStyle(element).textAlign;
      if (align === 'center' || align === 'right' || align === 'end') {
        element.setAttribute('data-ob-align-preserve', align);
      }
    }
    doc.documentElement.dataset.obAlignmentMarked = '1';
  } catch {
    // Best-effort; alignment overrides still work for everything else.
  }
}

function applyContentStyles(contents: any, settings: ReaderSettings, theme: ReaderThemeColors): void {
  try {
    const doc: Document = contents.document;
    if (!doc?.head) return;
    markPublisherAlignment(contents);
    let style = doc.getElementById('openbook-reader-style') as HTMLStyleElement | null;
    if (!style) {
      style = doc.createElement('style');
      style.id = 'openbook-reader-style';
      doc.head.appendChild(style);
    }
    style.textContent = styleCss(settings, theme);
  } catch {
    // The content document can be detached mid-navigation.
  }
}

const EPUB_CSP =
  "default-src 'none'; script-src 'none'; worker-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; style-src 'unsafe-inline' file: data: blob: https: http:; img-src file: data: blob: https: http:; font-src file: data: blob: https: http:; media-src file: data: blob: https: http:;";

// We enable the sandbox's allow-scripts flag solely so WebKit/iOS delivers events to
// listeners attached to the iframe window (without it, sandboxed content is isolated from
// parent-attached listeners and taps stop working after the first one). To keep EPUB content
// unable to run code, strip anything executable and inject a restrictive CSP.
function sanitizeEpubDocument(doc: Document): void {
  try {
    if (!doc?.documentElement) return;
    for (const element of Array.from(doc.querySelectorAll('script, iframe, frame, object, embed, applet'))) {
      element.remove();
    }
    for (const meta of Array.from(doc.querySelectorAll('meta[http-equiv]'))) {
      if (/refresh/i.test(meta.getAttribute('http-equiv') ?? '')) meta.remove();
    }
    for (const element of Array.from(doc.querySelectorAll('*'))) {
      for (const attr of Array.from(element.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on')) {
          element.removeAttributeNode(attr);
        } else if (
          /^(?:href|src|xlink:href|poster|action|formaction|data|codebase)$/.test(name) &&
          /^\s*(?:javascript|vbscript|data:text\/html)/i.test(attr.value)
        ) {
          element.removeAttributeNode(attr);
        }
      }
    }
    const head = doc.head ?? doc.getElementsByTagName('head')[0] ?? doc.documentElement;
    const csp = doc.createElement('meta');
    csp.setAttribute('http-equiv', 'Content-Security-Policy');
    csp.setAttribute('content', EPUB_CSP);
    head.insertBefore(csp, head.firstChild);
  } catch {
    // Sanitising is best-effort; the CSP still blocks scripts in the rendered document.
  }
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
  const renderedHighlightsRef = useRef<Map<string, string>>(new Map());
  const pendingLocationRef = useRef<any>(null);
  const [ready, setReady] = useState(false);

  const reportLocation = (location: any) => {
    try {
      const cfi: string = location?.start?.cfi ?? '';
      if (cfi) currentCfiRef.current = cfi;
      // A freshly created book has no location map yet. Reporting the spine-index fallback
      // at that point produces wrong percentages (e.g. "70%" for chapter two) and would
      // overwrite real progress after switching reading modes. Wait for the map instead.
      if (!locationsReadyRef.current) {
        pendingLocationRef.current = location;
        return;
      }
      const book = bookRef.current;
      let percent: number | undefined;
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
    bookRef.current = book;
    let rendition: any = null;

    (async () => {
      try {
        await book.ready;
        if (disposed) return;

        try {
          book.spine?.hooks?.content?.register(sanitizeEpubDocument);
        } catch {
          // Older epub.js builds may expose hooks differently.
        }

        const nav = await book.loaded.navigation;
        tocRef.current = flattenToc(nav?.toc ?? []);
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

        try {
          rendition.direction(settingsRef.current.rtl ? 'rtl' : 'ltr');
        } catch {
          // Older builds may not expose direction changes before display.
        }

        rendition.hooks.content.register((contents: any) => {
          applyContentStyles(contents, settingsRef.current, themeRef.current);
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
      setReady(false);
    };
    // Re-initialise only when the file or flow mode changes; other settings are applied in place.
  }, [data, settings.flow]);

  // Apply appearance changes (font, line height, colours, justification) to every open section.
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    try {
      rendition.getContents().forEach((contents: any) => {
        applyContentStyles(contents, settings, theme);
      });
      const manager = (rendition as any).manager;
      const views = manager?.views?._views ?? manager?.views;
      if (Array.isArray(views)) {
        for (const view of views) {
          try {
            view?.expand?.();
          } catch {
            // Ignore a view that is mid-teardown.
          }
        }
      }
    } catch {
      // No sections mounted yet.
    }
  }, [settings, theme, ready]);

  // Reading direction changes.
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;
    try {
      rendition.direction(settings.rtl ? 'rtl' : 'ltr');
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
          const sections = book.spine?.spineItems ?? [];
          for (const section of sections) {
            if (searchTokenRef.current !== token) return;
            try {
              await section.load(book.load.bind(book));
              if (searchTokenRef.current !== token) {
                section.unload();
                return;
              }
              const found: Array<{ cfi: string; excerpt: string }> = section.find(text) ?? [];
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
              section.unload();
              if (batch.length > 0) callbacksRef.current.onSearchResults?.(token, batch, false);
              if (total >= 80) break;
            } catch {
              try {
                section.unload();
              } catch {
                // Ignore.
              }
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
        try {
          renditionRef.current?.getContents?.().forEach((contents: any) => {
            contents.window.getSelection()?.removeAllRanges();
          });
        } catch {
          // Ignore.
        }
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
