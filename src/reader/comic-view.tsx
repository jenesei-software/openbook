import unrarWasmUrl from 'node-unrar-js/dist/js/unrar.wasm?url';
import {
  type CSSProperties,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader } from '../components/ui/core';
import type { ReaderViewHandle, ReaderViewProps } from './types';

const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif|bmp|avif|jxl)$/i;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function isIgnoredEntry(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  if (normalized.startsWith('__MACOSX/')) return true;
  const base = normalized.split('/').pop() ?? '';
  if (base.startsWith('._') || base.startsWith('.')) return true;
  return false;
}

function naturalSort(names: string[]): string[] {
  return [...names].sort((a, b) => collator.compare(a.replace(/\\/g, '/'), b.replace(/\\/g, '/')));
}

function archiveKind(data: ArrayBuffer): 'zip' | 'rar' | 'unknown' {
  const bytes = new Uint8Array(data, 0, Math.min(4, data.byteLength));
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'zip';
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) return 'rar';
  return 'unknown';
}

interface ComicViewProps extends ReaderViewProps {
  format: 'cbz' | 'cbr';
}

export const ComicView = forwardRef<ReaderViewHandle, ComicViewProps>(function ComicView(
  { data, format, settings, initialLocation, initialPercent, onReady, onLocation, onError },
  ref,
) {
  const loaderRef = useRef<(index: number) => Promise<Blob>>(async () => new Blob());
  const cacheRef = useRef<Map<number, string>>(new Map());
  const pendingRef = useRef<Set<number>>(new Set());
  const readyReportedRef = useRef(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const totalRef = useRef(0);
  totalRef.current = total;
  const pageRef = useRef(1);
  pageRef.current = page;
  const callbacksRef = useRef({ onReady, onLocation, onError });
  callbacksRef.current = { onReady, onLocation, onError };

  const revokeAll = useCallback(() => {
    for (const url of cacheRef.current.values()) URL.revokeObjectURL(url);
    cacheRef.current.clear();
    pendingRef.current.clear();
  }, []);

  // Open the archive and prepare a page loader.
  useEffect(() => {
    let disposed = false;
    readyReportedRef.current = false;
    setLoading(true);
    setError(null);
    setTotal(0);
    revokeAll();

    (async () => {
      try {
        let names: string[] = [];
        let loader: (index: number) => Promise<Blob>;
        const kind = archiveKind(data);
        const zipArchive = kind === 'zip' || (kind === 'unknown' && format === 'cbz');

        if (zipArchive) {
          const { unzipSync } = await import('fflate');
          const bytes = new Uint8Array(data);
          const collected: string[] = [];
          unzipSync(bytes, {
            filter: (entry) => {
              if (IMAGE_EXTENSION.test(entry.name) && !isIgnoredEntry(entry.name)) collected.push(entry.name);
              return false;
            },
          });
          if (disposed) return;
          names = naturalSort(collected);
          loader = async (index) => {
            const name = names[index];
            const pageBytes = unzipSync(bytes, { filter: (entry) => entry.name === name })[name];
            if (!pageBytes) throw new Error('Page not found in archive.');
            return new Blob([pageBytes as unknown as BlobPart]);
          };
        } else {
          const wasmBinary = await fetch(unrarWasmUrl).then((response) => response.arrayBuffer());
          if (disposed) return;
          const unrar = await import('node-unrar-js');
          const extractor = await unrar.createExtractorFromData({ wasmBinary, data: data.slice(0) });
          if (disposed) return;
          const list = extractor.getFileList();
          const collected: string[] = [];
          for (const header of list.fileHeaders) {
            if (header.flags.directory) continue;
            if (!IMAGE_EXTENSION.test(header.name)) continue;
            if (isIgnoredEntry(header.name)) continue;
            collected.push(header.name);
          }
          names = naturalSort(collected);
          loader = async (index) => {
            const name = names[index];
            const extracted = extractor.extract({ files: [name] });
            // Consume the whole iterator: stopping early leaves unrar's archive state open
            // and breaks every following extraction.
            let bytes: Uint8Array | undefined;
            for (const file of extracted.files) {
              if (file.fileHeader.name === name && file.extraction) {
                bytes = file.extraction;
              }
            }
            if (!bytes) throw new Error('Page not found in archive.');
            return new Blob([bytes as unknown as BlobPart]);
          };
        }

        if (disposed) return;
        if (names.length === 0) throw new Error('This archive has no readable pages.');
        loaderRef.current = loader;

        let startPage = 1;
        const parsed = parseInt(String(initialLocation ?? ''), 10);
        if (Number.isFinite(parsed) && parsed > 0) startPage = parsed;
        else if ((initialPercent ?? 0) > 0.005) startPage = Math.round((initialPercent ?? 0) * names.length);
        startPage = Math.max(1, Math.min(names.length, startPage));

        // Prepare the first page before revealing the viewer, so opening a comic
        // shows the continuous loading screen once instead of a second loader.
        const firstBlob = await loader(startPage - 1);
        if (disposed) return;
        cacheRef.current.set(startPage, URL.createObjectURL(firstBlob));
        setTotal(names.length);
        setPage(startPage);
        setLoading(false);
      } catch (err) {
        if (disposed) return;
        const message = err instanceof Error ? err.message : 'Could not open this comic.';
        setError(message);
        setLoading(false);
        callbacksRef.current.onError?.(message);
      }
    })();

    return () => {
      disposed = true;
      revokeAll();
    };
  }, [data, format, revokeAll]);

  const ensurePage = useCallback(async (target: number) => {
    const count = totalRef.current;
    if (target < 1 || target > count) return;
    if (cacheRef.current.has(target) || pendingRef.current.has(target)) return;
    pendingRef.current.add(target);
    try {
      const blob = await loaderRef.current(target - 1);
      if (totalRef.current !== count) return;
      const url = URL.createObjectURL(blob);
      cacheRef.current.set(target, url);
      setVersion((value) => value + 1);
    } catch (err) {
      if (totalRef.current === count) {
        setError(err instanceof Error ? err.message : 'Could not extract this page.');
      }
    } finally {
      pendingRef.current.delete(target);
    }
  }, []);

  const step = settings.spread ? 2 : 1;

  // Load current and neighbouring pages; release far-away ones.
  useEffect(() => {
    if (!total) return;
    const spread = settings.spread;
    const wanted = [page];
    if (spread) wanted.push(page + 1);
    wanted.push(page + step, page + step + 1, page - step, page - step - 1);
    for (const target of wanted) {
      if (target >= 1 && target <= total) void ensurePage(target);
    }
    for (const [cachedPage, url] of cacheRef.current) {
      if (Math.abs(cachedPage - page) > 8) {
        URL.revokeObjectURL(url);
        cacheRef.current.delete(cachedPage);
      }
    }
    void version;
  }, [page, total, step, settings.spread, ensurePage]);

  // Report reading position.
  useEffect(() => {
    if (!total) return;
    const lastVisible = settings.spread ? Math.min(total, page + 1) : page;
    callbacksRef.current.onLocation({
      percent: Math.min(1, lastVisible / total),
      location: String(page),
      chapter: null,
      page,
      pageCount: total,
    });
  }, [page, total, settings.spread]);

  const goToPage = (next: number) => {
    const count = totalRef.current;
    if (!count) return;
    const clamped = Math.max(1, Math.min(count, next));
    setPage(clamped);
  };

  const settingsLiveRef = useRef(settings);
  settingsLiveRef.current = settings;

  function settingsRefCurrent() {
    return settingsLiveRef.current;
  }

  useImperativeHandle(
    ref,
    () => ({
      next() {
        const count = totalRef.current;
        if (!count) return;
        setPage((current) => Math.min(count, current + (settingsRefCurrent().spread ? 2 : 1)));
      },
      prev() {
        setPage((current) => Math.max(1, current - (settingsRefCurrent().spread ? 2 : 1)));
      },
      goTo(location: string) {
        const parsed = parseInt(location, 10);
        if (Number.isFinite(parsed)) goToPage(parsed);
      },
      goToPercent(percent: number) {
        if (!totalRef.current) return;
        goToPage(Math.round(Math.max(0, Math.min(1, percent)) * totalRef.current));
      },
      search() {},
      cancelSearch() {},
      clearSelection() {},
      zoomIn() {
        setZoom((value) => Math.min(4, Math.round(value * 125) / 100));
      },
      zoomOut() {
        setZoom((value) => Math.max(0.5, Math.round((value / 1.25) * 100) / 100));
      },
      addHighlight() {},
      removeHighlight() {},
    }),
    [],
  );

  const logicalPages = useMemo(() => {
    if (!total) return [];
    const pages = settings.spread ? [page, page + 1].filter((value) => value <= total) : [page];
    return settings.rtl ? [...pages].reverse() : pages;
  }, [page, total, settings.spread, settings.rtl]);

  const imageStyle = (): CSSProperties => {
    const filter = settings.dim ? 'brightness(0.82) contrast(1.02)' : undefined;
    if (settings.fit === 'width') {
      return {
        filter,
        width: settings.spread ? '50%' : '100%',
        maxWidth: 'none',
        height: 'auto',
        flex: 'none',
      };
    }
    return {
      filter,
      maxHeight: `calc((100dvh - 44px) / ${zoom})`,
      maxWidth: settings.spread ? 'calc(50% - 4px)' : '100%',
      width: 'auto',
      height: 'auto',
      flex: 'none',
      objectFit: 'contain',
    };
  };

  return (
    <div className='ob-comic-scroll'>
      {error ? (
        <div className='m-auto max-w-md p-6 text-center text-sm'>{error}</div>
      ) : loading ? (
        <div className='m-auto flex items-center gap-2 p-6 text-sm opacity-80'>
          <Loader size={18} color='current' />
          {String(format).toUpperCase()}
        </div>
      ) : (
        <div
          className='m-auto flex items-center justify-center'
          style={{
            flexDirection: settings.spread ? 'row' : 'column',
            gap: settings.spread ? 8 : 10,
            width: settings.fit === 'width' ? `${zoom * 100}%` : 'auto',
            maxWidth: settings.fit === 'width' ? 'none' : '100%',
            minWidth: settings.fit === 'width' ? '100%' : undefined,
          }}
        >
          {logicalPages.map((value) => {
            const url = cacheRef.current.get(value);
            if (!url) {
              return (
                <div key={value} className='flex items-center justify-center p-12'>
                  <Loader size={22} color='current' className='opacity-60' />
                </div>
              );
            }
            return (
              <img
                key={value}
                src={url}
                alt={`Page ${value}`}
                className='ob-comic-page'
                draggable={false}
                style={imageStyle()}
                onLoad={() => {
                  setVersion((v) => v + 1);
                  if (!readyReportedRef.current) {
                    readyReportedRef.current = true;
                    callbacksRef.current.onReady?.();
                  }
                }}
                onError={() => callbacksRef.current.onError?.('Could not display this comic page.')}
              />
            );
          })}
        </div>
      )}
    </div>
  );
});
