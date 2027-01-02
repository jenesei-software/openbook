import { Overlayer } from 'foliate-js/overlayer.js';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { applyFoliateContentStyles } from './epub-styles';
import type { ReaderSelection, ReaderViewHandle, ReaderViewProps, SearchHit, TocItem } from './types';

type FoliateFormat = 'fb2' | 'mobi' | 'azw3';

interface FoliateViewProps extends ReaderViewProps {
  format: FoliateFormat;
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

function clampFraction(value: number): number {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

/** Reflowable renderer for FB2, MOBI and AZW3 backed by foliate-js. */
export const FoliateView = forwardRef<ReaderViewHandle, FoliateViewProps>(function FoliateView(
  {
    data,
    format,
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
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewElRef = useRef<any>(null);
  const searchTokenRef = useRef(-1);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const drawnAnnotationsRef = useRef<Map<string, string>>(new Map());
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

  const syncAnnotations = () => {
    const viewEl = viewElRef.current;
    if (!viewEl?.addAnnotation) return;
    const current = (annotationsRef.current ?? []).filter(
      (row) => !row.deleted && (row.kind === 'highlight' || row.kind === 'note'),
    );
    const next = new Map(current.map((row) => [row.id, row]));
    for (const [id, location] of drawnAnnotationsRef.current) {
      const row = next.get(id);
      if (!row || row.location !== location) {
        void Promise.resolve(viewEl.deleteAnnotation({ value: location })).catch(() => undefined);
      }
    }
    drawnAnnotationsRef.current = new Map(current.map((row) => [row.id, row.location]));
    for (const row of current) {
      void Promise.resolve(viewEl.addAnnotation({ value: row.location, color: row.color || '#f2b705' })).catch(
        () => undefined,
      );
    }
  };

  // Open the document and render it.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let viewEl: any = null;
    let tocHandler: ((event: any) => void) | null = null;
    drawnAnnotationsRef.current = new Map();
    searchTokenRef.current = -1;

    const applyStyles = (doc: Document) => {
      const currentSettings = settingsRef.current;
      try {
        doc.documentElement.dir = currentSettings.rtl ? 'rtl' : 'ltr';
      } catch {
        // Ignore detached documents.
      }
      applyFoliateContentStyles(doc, currentSettings, themeRef.current);
    };

    const reportLocation = (detail: any) => {
      const view = viewElRef.current;
      if (!view) return;
      const cfi = String(detail?.cfi ?? '');
      const fraction = clampFraction(Number(detail?.fraction) || 0);
      const tocItem = detail?.tocItem;
      let page: number | null = null;
      let pageCount: number | null = null;
      const renderer = view.renderer;
      if (settingsRef.current.flow !== 'scrolled' && renderer && typeof renderer.page === 'number') {
        const total = Math.max(0, Number(renderer.pages) - 2);
        if (total > 0) {
          page = Math.max(1, Math.min(total, Math.round(renderer.page)));
          pageCount = total;
        }
      }
      callbacksRef.current.onLocation({
        percent: fraction,
        location: cfi,
        chapter: tocItem?.label ?? null,
        tocLocation: tocItem?.href ?? null,
        page,
        pageCount,
      });
    };

    const setupInteraction = (doc: Document, index: number) => {
      const view = viewElRef.current;
      if (!view) return;

      let selectionTimer: number | undefined;
      const readSelection = () => {
        try {
          const win = doc.defaultView;
          const selection = win?.getSelection?.();
          if (!selection || selection.isCollapsed || !selection.rangeCount || !String(selection).trim()) {
            callbacksRef.current.onSelection?.(null);
            return;
          }
          const range = selection.getRangeAt(0);
          const location = view.getCFI(index, range);
          callbacksRef.current.onSelection?.({
            text: String(selection.toString()).trim(),
            location,
          } satisfies ReaderSelection);
        } catch {
          callbacksRef.current.onSelection?.(null);
        }
      };
      const scheduleSelection = () => {
        if (selectionTimer) window.clearTimeout(selectionTimer);
        selectionTimer = window.setTimeout(readSelection, 180);
      };
      doc.addEventListener('selectionchange', scheduleSelection, { passive: true });
      doc.addEventListener('pointerup', () => window.setTimeout(readSelection, 60), {
        capture: true,
        passive: true,
      });

      const handleTap = (clientX: number, target: EventTarget | null): boolean => {
        const element = target as HTMLElement | null;
        if (element?.closest?.('a')) return false;
        try {
          const selected = String(doc.defaultView?.getSelection()?.toString() ?? '').trim();
          if (selected) return false;
        } catch {
          // Ignore selection read failures.
        }
        if (callbacksRef.current.chromeVisible) {
          callbacksRef.current.onToggleChrome?.();
          return true;
        }
        if (settingsRef.current.flow !== 'paged') {
          callbacksRef.current.onToggleChrome?.();
          return true;
        }
        const renderer = view.renderer;
        const pageSize = Number(renderer?.size) || host.getBoundingClientRect().width || 1;
        const x = ((clientX % pageSize) + pageSize) % pageSize;
        const relative = x / pageSize;
        if (relative < 0.28) void view.prev();
        else if (relative > 0.72) void view.next();
        else callbacksRef.current.onToggleChrome?.();
        return true;
      };

      let touchStart: { x: number; y: number; time: number } | null = null;
      let lastTouchHandled = 0;
      const sink = doc.defaultView ?? doc;
      sink.addEventListener(
        'touchstart',
        ((event: TouchEvent) => {
          if (event.touches.length !== 1) {
            touchStart = null;
            return;
          }
          const touch = event.touches[0];
          touchStart = { x: touch.clientX, y: touch.clientY, time: Date.now() };
        }) as EventListener,
        { capture: true, passive: true },
      );
      sink.addEventListener(
        'touchend',
        ((event: TouchEvent) => {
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
        }) as EventListener,
        { capture: true, passive: false },
      );
      sink.addEventListener('touchcancel', () => {
        touchStart = null;
      });
      sink.addEventListener(
        'click',
        ((event: MouseEvent) => {
          if (Date.now() - lastTouchHandled < 500) return;
          handleTap(event.clientX, event.target);
        }) as EventListener,
        true,
      );
    };

    const attachView = async () => {
      try {
        await import('foliate-js/view.js');
        if (disposed) return;
        viewEl = document.createElement('foliate-view') as any;
        viewEl.style.cssText = 'display:block;width:100%;height:100%';
        host.appendChild(viewEl);
        viewElRef.current = viewEl;

        viewEl.addEventListener('load', (event: any) => {
          const { doc, index } = event.detail ?? {};
          if (!doc) return;
          applyStyles(doc);
          setupInteraction(doc, Number(index) || 0);
        });
        viewEl.addEventListener('relocate', (event: any) => {
          reportLocation(event.detail);
        });
        viewEl.addEventListener('draw-annotation', (event: any) => {
          const { draw, annotation } = event.detail ?? {};
          if (typeof draw === 'function') {
            draw(Overlayer.highlight, { color: annotation?.color || '#f2b705' });
          }
        });

        const mime =
          format === 'fb2'
            ? 'application/x-fictionbook+xml'
            : format === 'azw3'
              ? 'application/vnd.amazon.ebook'
              : 'application/x-mobipocket-ebook';
        const file = new File([data], `book.${format}`, { type: mime });
        await viewEl.open(file);
        if (disposed) {
          viewEl.close?.();
          viewEl.book?.destroy?.();
          return;
        }

        const renderer = viewEl.renderer;
        renderer?.setAttribute('max-column-count', '1');
        renderer?.setAttribute('flow', settingsRef.current.flow === 'scrolled' ? 'scrolled' : 'paginated');
        tocHandler = () => syncAnnotations();
        renderer?.addEventListener('create-overlay', tocHandler);

        callbacksRef.current.onToc(flattenToc(viewEl.book?.toc ?? []));

        const saved = typeof initialLocation === 'string' && initialLocation ? initialLocation : null;
        try {
          if (saved && /^epubcfi\(/.test(saved)) await viewEl.init({ lastLocation: saved });
          else {
            await viewEl.init({});
            if ((initialPercent ?? 0) > 0.005) await viewEl.goToFraction(initialPercent);
          }
        } catch {
          try {
            await viewEl.init({});
          } catch {
            // Initial navigation failed; the view may still recover on the next interaction.
          }
        }
        if (disposed) return;
        syncAnnotations();
        callbacksRef.current.onReady?.();
      } catch (error) {
        if (disposed) return;
        callbacksRef.current.onError?.(error instanceof Error ? error.message : 'Could not open this book.');
      }
    };

    void attachView();

    return () => {
      disposed = true;
      searchTokenRef.current = -1;
      const view = viewElRef.current;
      const renderer = view?.renderer;
      if (view && tocHandler) renderer?.removeEventListener?.('create-overlay', tocHandler);
      try {
        view?.close?.();
      } catch {
        // Ignore teardown errors.
      }
      try {
        view?.book?.destroy?.();
      } catch {
        // Ignore teardown errors.
      }
      try {
        view?.remove?.();
      } catch {
        // Ignore teardown errors.
      }
      viewElRef.current = null;
    };
  }, [data, format, initialLocation, initialPercent]);

  // Apply appearance changes and flow mode in place.
  useEffect(() => {
    const view = viewElRef.current;
    if (!view) return;
    const renderer = view.renderer;
    if (renderer) {
      const nextFlow = settings.flow === 'scrolled' ? 'scrolled' : 'paginated';
      if (renderer.getAttribute('flow') !== nextFlow) renderer.setAttribute('flow', nextFlow);
      try {
        const contents = renderer.getContents?.() ?? [];
        for (const entry of contents) {
          if (!entry?.doc) continue;
          entry.doc.documentElement.dir = settings.rtl ? 'rtl' : 'ltr';
          applyFoliateContentStyles(entry.doc, settings, theme);
        }
        renderer.render?.();
      } catch {
        // Renderer may still be initialising.
      }
    }
  }, [settings, theme]);

  useEffect(() => {
    syncAnnotations();
  }, [annotations]);

  useImperativeHandle(
    ref,
    () => ({
      next() {
        void viewElRef.current?.next?.();
      },
      prev() {
        void viewElRef.current?.prev?.();
      },
      goTo(location: string) {
        void viewElRef.current?.goTo?.(location)?.catch?.(() => undefined);
      },
      goToPercent(percent: number) {
        void viewElRef.current?.goToFraction?.(clampFraction(percent))?.catch?.(() => undefined);
      },
      search(query: string, token: number) {
        const view = viewElRef.current;
        if (!view) return;
        searchTokenRef.current = token;
        const text = query.trim();
        if (!text) {
          callbacksRef.current.onSearchResults?.(token, [], true);
          return;
        }
        void (async () => {
          try {
            view.clearSearch?.();
            for await (const result of view.search({ query: text })) {
              if (searchTokenRef.current !== token) {
                view.clearSearch?.();
                return;
              }
              if (result && result !== 'done' && Array.isArray(result.subitems)) {
                const label = result.label || null;
                const hits: SearchHit[] = result.subitems.map((hit: any) => {
                  const excerpt = hit?.excerpt ?? {};
                  return {
                    location: String(hit?.cfi ?? ''),
                    chapter: label,
                    before: String(excerpt.pre ?? '').replace(/\s+/g, ' '),
                    match: String(excerpt.match ?? text),
                    after: String(excerpt.post ?? '').replace(/\s+/g, ' '),
                  };
                });
                if (hits.length > 0) callbacksRef.current.onSearchResults?.(token, hits, false);
              }
            }
            if (searchTokenRef.current === token) callbacksRef.current.onSearchResults?.(token, [], true);
          } catch {
            if (searchTokenRef.current === token) callbacksRef.current.onSearchResults?.(token, [], true);
          }
        })();
      },
      cancelSearch() {
        searchTokenRef.current = -1;
        const view = viewElRef.current;
        if (view?.clearSearch) {
          try {
            view.clearSearch();
          } catch {
            // Ignore.
          }
        }
      },
      clearSelection() {
        try {
          viewElRef.current?.deselect?.();
        } catch {
          // Ignore.
        }
      },
      zoomIn() {
        // Reflowable text scale is controlled through font size.
      },
      zoomOut() {
        // Reflowable text scale is controlled through font size.
      },
      addHighlight(_id: string, location: string, color: string) {
        void Promise.resolve(viewElRef.current?.addAnnotation?.({ value: location, color })).catch(() => undefined);
      },
      removeHighlight(location: string) {
        void Promise.resolve(viewElRef.current?.deleteAnnotation?.({ value: location })).catch(() => undefined);
      },
    }),
    [],
  );

  return <div ref={hostRef} className='ob-foliate h-full w-full' />;
});
