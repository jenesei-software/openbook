import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { ReaderViewHandle, ReaderViewProps, SearchHit, TocItem } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

async function flattenOutline(doc: any, items: any[] | null, depth = 0, out: TocItem[] = []): Promise<TocItem[]> {
  if (!items) return out;
  for (const item of items) {
    let page: number | null = null;
    try {
      let dest = item.dest;
      if (typeof dest === 'string') dest = await doc.getDestination(dest);
      if (Array.isArray(dest) && dest[0]) {
        const index = await doc.getPageIndex(dest[0]);
        page = index + 1;
      }
    } catch {
      page = null;
    }
    if (item.title) {
      out.push({ label: String(item.title).trim() || '—', location: String(page ?? 1), depth, page });
    }
    if (Array.isArray(item.items) && item.items.length > 0) {
      await flattenOutline(doc, item.items, depth + 1, out);
    }
  }
  return out;
}

function tocEntryForPage(toc: TocItem[], page: number): TocItem | null {
  let best: TocItem | null = null;
  for (const item of toc) {
    if (item.page && item.page <= page && (!best?.page || item.page >= best.page)) best = item;
  }
  return best;
}

function excerptAround(text: string, index: number, length: number): { before: string; match: string; after: string } {
  return {
    before: text.slice(Math.max(0, index - 42), index).replace(/\s+/g, ' '),
    match: text.slice(index, index + length),
    after: text.slice(index + length, index + length + 42).replace(/\s+/g, ' '),
  };
}

export const PdfView = forwardRef<ReaderViewHandle, ReaderViewProps>(function PdfView(
  { data, settings, initialLocation, initialPercent, onReady, onLocation, onToc, onSearchResults, onError },
  ref,
) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const docRef = useRef<any>(null);
  const tocRef = useRef<TocItem[]>([]);
  const callbacksRef = useRef({ onReady, onLocation, onToc, onSearchResults, onError });
  callbacksRef.current = { onReady, onLocation, onToc, onSearchResults, onError };
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const pageRef = useRef(1);
  pageRef.current = page;
  const readyRef = useRef(false);
  const searchTokenRef = useRef(-1);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Open the document.
  useEffect(() => {
    let disposed = false;
    let doc: any = null;
    readyRef.current = false;
    setError(null);
    setNumPages(0);

    (async () => {
      try {
        const loadingTask = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
        doc = await loadingTask.promise;
        if (disposed) {
          void doc.destroy();
          return;
        }
        docRef.current = doc;
        const count: number = doc.numPages;

        // Resolve the starting page before exposing numPages to the renderer, otherwise
        // the first page is painted for a frame before restoring the saved position.
        let startPage = 1;
        const parsed = parseInt(String(initialLocation ?? ''), 10);
        if (Number.isFinite(parsed) && parsed > 0) startPage = parsed;
        else if ((initialPercent ?? 0) > 0.005) startPage = Math.round((initialPercent ?? 0) * count);
        startPage = Math.max(1, Math.min(count, startPage));
        setPage(startPage);
        setNumPages(count);

        const toc = await flattenOutline(doc, await doc.getOutline().catch(() => null));
        if (disposed) return;
        tocRef.current = toc;
        callbacksRef.current.onToc(toc);
      } catch (err) {
        if (disposed) return;
        const message = err instanceof Error ? err.message : 'Could not open this PDF.';
        setError(message);
        callbacksRef.current.onError?.(message);
      }
    })();

    return () => {
      disposed = true;
      searchTokenRef.current = -1;
      docRef.current = null;
      try {
        void doc?.destroy();
      } catch {
        // Ignore.
      }
    };
  }, [data]);

  // Report progress whenever the page changes.
  useEffect(() => {
    if (!numPages) return;
    const activeToc = tocEntryForPage(tocRef.current, page);
    callbacksRef.current.onLocation({
      percent: page / numPages,
      location: String(page),
      chapter: activeToc?.label ?? null,
      tocLocation: activeToc?.location ?? null,
      page,
      pageCount: numPages,
    });
  }, [page, numPages]);

  // Re-render on container resize.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setTick((value) => value + 1));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Render the current page.
  useEffect(() => {
    const doc = docRef.current;
    const canvas = canvasRef.current;
    const container = scrollRef.current;
    if (!doc || !canvas || !container || !numPages) return;
    let cancelled = false;
    let renderTask: any = null;

    (async () => {
      try {
        const pdfPage = await doc.getPage(page);
        if (cancelled) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const availableWidth = Math.max(120, container.clientWidth - 24);
        const availableHeight = Math.max(120, container.clientHeight - 24);
        const current = settingsRef.current;
        const fitScale =
          current.fit === 'width'
            ? availableWidth / base.width
            : Math.min(availableWidth / base.width, availableHeight / base.height);
        const scale = Math.max(0.1, fitScale * zoomRef.current);
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const viewport = pdfPage.getViewport({ scale: scale * dpr });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
        const context = canvas.getContext('2d');
        if (!context) return;
        renderTask = pdfPage.render({ canvasContext: context, viewport, canvas });
        await renderTask.promise;
        if (cancelled) return;
        if (!readyRef.current) {
          readyRef.current = true;
          callbacksRef.current.onReady?.();
        }
      } catch (err: any) {
        if (cancelled || err?.name === 'RenderingCancelledException') return;
        const message = err instanceof Error ? err.message : 'Could not render this page.';
        setError(message);
        if (!readyRef.current) callbacksRef.current.onError?.(message);
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel?.();
      } catch {
        // Ignore.
      }
    };
  }, [page, numPages, settings.fit, zoom, tick]);

  const goToPage = (next: number) => {
    setPage((current) => {
      const clamped = Math.max(1, Math.min(Math.max(1, numPages), next));
      return clamped === current ? current : clamped;
    });
  };

  useImperativeHandle(
    ref,
    () => ({
      next() {
        if (pageRef.current < numPages) setPage(pageRef.current + 1);
      },
      prev() {
        if (pageRef.current > 1) setPage(pageRef.current - 1);
      },
      goTo(location: string) {
        const parsed = parseInt(location, 10);
        if (Number.isFinite(parsed)) goToPage(parsed);
      },
      goToPercent(percent: number) {
        if (!numPages) return;
        goToPage(Math.round(Math.max(0, Math.min(1, percent)) * numPages));
      },
      async search(query: string, token: number) {
        const doc = docRef.current;
        if (!doc) return;
        searchTokenRef.current = token;
        const text = query.trim();
        if (!text) {
          callbacksRef.current.onSearchResults?.(token, [], true);
          return;
        }
        const needle = text.toLowerCase();
        let total = 0;
        for (let index = 1; index <= numPages; index++) {
          if (searchTokenRef.current !== token) return;
          try {
            const pdfPage = await doc.getPage(index);
            const content = await pdfPage.getTextContent();
            const joined = content.items.map((item: any) => item.str ?? '').join(' ');
            const lower = joined.toLowerCase();
            const batch: SearchHit[] = [];
            let from = 0;
            for (;;) {
              const found = lower.indexOf(needle, from);
              if (found < 0) break;
              const excerpt = excerptAround(joined, found, text.length);
              batch.push({
                location: String(index),
                page: index,
                chapter: tocEntryForPage(tocRef.current, index)?.label ?? null,
                ...excerpt,
              });
              total += 1;
              from = found + needle.length;
              if (total >= 80) break;
            }
            if (batch.length > 0) callbacksRef.current.onSearchResults?.(token, batch, false);
            if (total >= 80) break;
          } catch {
            // Skip unreadable pages.
          }
        }
        if (searchTokenRef.current === token) callbacksRef.current.onSearchResults?.(token, [], true);
      },
      cancelSearch() {
        searchTokenRef.current = -1;
      },
      clearSelection() {
        try {
          window.getSelection()?.removeAllRanges();
        } catch {
          // Ignore.
        }
      },
      zoomIn() {
        setZoom((value) => Math.min(4, Math.round(value * 125) / 100));
      },
      zoomOut() {
        setZoom((value) => Math.max(0.5, Math.round((value / 1.25) * 100) / 100));
      },
      addHighlight() {},
      removeHighlight() {},
    }),
    [numPages],
  );

  const canvasStyle = useMemo(
    () => (settings.dim ? { filter: 'brightness(0.8) contrast(1.03)' } : undefined),
    [settings.dim],
  );

  return (
    <div ref={scrollRef} className='ob-pdf-scroll'>
      {error ? (
        <div className='m-auto max-w-md p-6 text-center text-sm'>{error}</div>
      ) : (
        <div className='m-auto flex flex-col items-center justify-center py-2'>
          <canvas ref={canvasRef} className='ob-pdf-page' style={canvasStyle} />
        </div>
      )}
    </div>
  );
});
