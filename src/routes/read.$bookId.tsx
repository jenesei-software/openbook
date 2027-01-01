import { createFileRoute, Navigate, useNavigate } from '@tanstack/react-router';
import { Button, cn, Loader, SegmentedControl, Switch, Textarea } from '@ui/core';
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  ListTree,
  LoaderCircle,
  Minus,
  Plus,
  Search,
  StickyNote,
  Type,
} from '../components/ui/icon';
import { VirtualList } from '../components/VirtualList';
import { useAuth } from '../lib/auth';
import type { AnnotationRow } from '../lib/db';
import { openDownloadedFile } from '../lib/downloads';
import { useI18n } from '../lib/i18n';
import { downloadUrl, fetchAuthorizedBlob } from '../lib/jellyfin/client';
import { useAnnotationList, useDownloadsMap, useItems, useProgressMap } from '../lib/queries';
import {
  READER_THEMES,
  type ReaderFontId,
  type ReaderSettings,
  type ReaderThemeId,
  useSettingsStore,
} from '../lib/settings';
import { removeAnnotation, saveProgressLocal, upsertAnnotation } from '../lib/sync';
import { ComicView } from '../reader/ComicView';
import { EpubView } from '../reader/EpubView';
import { PdfView } from '../reader/PdfView';
import { ReaderSheet } from '../reader/ReaderSheet';
import type { ReaderLocation, ReaderSelection, ReaderViewHandle, SearchHit, TocItem } from '../reader/types';

export const Route = createFileRoute('/read/$bookId')({
  validateSearch: (search: Record<string, unknown>): { loc?: string } => ({
    loc: typeof search.loc === 'string' && search.loc ? search.loc : undefined,
  }),
  component: ReadPage,
});

function noteColor(kind: AnnotationRow['kind']): string {
  return kind === 'note' ? '#7dd3fc' : '#f2b705';
}

function isSupportedFormat(format: string): boolean {
  return format === 'epub' || format === 'pdf' || format === 'cbz' || format === 'cbr';
}

function ReadPage() {
  const { bookId } = Route.useParams();
  const search = Route.useSearch();
  const { t } = useI18n();
  const navigate = useNavigate();
  const { session, online } = useAuth();
  const items = useItems();
  const downloadsMap = useDownloadsMap();
  const progressMap = useProgressMap();
  const annotationsAll = useAnnotationList();
  const { getReaderSettings, setReaderSettings } = useSettingsStore();

  const item = items.find((row) => row.id === bookId);
  const download = downloadsMap.get(bookId);
  const settings = getReaderSettings(bookId);
  const theme = READER_THEMES[settings.theme];
  const annotations = useMemo(
    () =>
      annotationsAll
        .filter((row) => row.itemId === bookId && !row.deleted && (row.kind === 'highlight' || row.kind === 'note'))
        .sort((a, b) => a.updatedAt - b.updatedAt),
    [annotationsAll, bookId],
  );

  const viewRef = useRef<ReaderViewHandle | null>(null);
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [sourceLoading, setSourceLoading] = useState(true);
  const [sourceProgress, setSourceProgress] = useState<number | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [viewReady, setViewReady] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [loc, setLoc] = useState<ReaderLocation | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [chrome, setChrome] = useState(true);
  const [sheet, setSheet] = useState<'toc' | 'appearance' | 'annotations' | 'search' | null>(null);
  const [selection, setSelection] = useState<ReaderSelection | null>(null);
  const [noteDraft, setNoteDraft] = useState<{ selection: ReaderSelection; text: string } | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchDone, setSearchDone] = useState(false);
  const searchTokenRef = useRef(0);
  const startRef = useRef<{ location?: string; percent: number }>({ percent: 0 });
  const lastLocRef = useRef<ReaderLocation | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const format = item?.format ?? 'unknown';
  const printMode = item ? (format === 'pdf' || format === 'cbz' || format === 'cbr' ? 'paged-media' : 'epub') : 'epub';

  // Resolve the book bytes: local OPFS copy first, then the server.
  useEffect(() => {
    if (!item || !isSupportedFormat(item.format)) {
      setSourceLoading(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setSourceLoading(true);
    setSourceError(null);
    setSourceProgress(null);
    setViewReady(false);
    setData(null);
    setLoc(null);
    setToc([]);
    setViewError(null);
    setSelection(null);

    (async () => {
      try {
        let buffer: ArrayBuffer | null = null;
        if (download && download.status === 'done') {
          const file = await openDownloadedFile(download);
          if (file) buffer = await file.arrayBuffer();
        }
        if (!buffer) {
          if (!online || !sessionRef.current) {
            throw new Error(`OFFLINE:${t('reader.loadErrorHelp')}`);
          }
          const blob = await fetchAuthorizedBlob(sessionRef.current, downloadUrl(sessionRef.current, item.id), {
            signal: controller.signal,
            onProgress: ({ loaded, total }) => {
              if (!cancelled && total && total > 0) setSourceProgress(Math.min(1, loaded / total));
            },
          });
          buffer = await blob.arrayBuffer();
        }
        if (cancelled) return;
        const savedLocation = search.loc || progressMap.get(bookId)?.location || undefined;
        const savedPercent = progressMap.get(bookId)?.percent ?? item.serverPercent ?? 0;
        startRef.current = { location: savedLocation, percent: savedPercent };
        setData(buffer);
      } catch (error) {
        if (cancelled) return;
        const raw = error instanceof Error ? error.message : String(error);
        setSourceError(raw.startsWith('OFFLINE:') ? raw.slice('OFFLINE:'.length) : raw);
      } finally {
        if (!cancelled) setSourceLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, item?.id, item?.format, download?.status, download?.fileName, download?.etag, reloadKey, online]);

  const flushSave = useCallback(() => {
    const latest = lastLocRef.current;
    if (!latest) return;
    saveProgressLocal(
      bookId,
      {
        percent: latest.percent,
        location: latest.location,
        page: latest.page,
        pageCount: latest.pageCount,
        chapter: latest.chapter,
      },
      sessionRef.current,
    );
  }, [bookId]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      flushSave();
    };
  }, [flushSave]);

  const handleLocation = useCallback(
    (next: ReaderLocation) => {
      setLoc(next);
      lastLocRef.current = next;
      setSelection(null);
      viewRef.current?.clearSelection();
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(flushSave, 600);
    },
    [flushSave],
  );

  const handleSelection = useCallback((next: ReaderSelection | null) => {
    setSelection(next);
  }, []);

  const handleViewReady = useCallback(() => {
    setViewReady(true);
  }, []);

  const handleSearchResults = useCallback((token: number, hits: SearchHit[], done: boolean) => {
    if (token !== searchTokenRef.current) return;
    if (hits.length > 0) setSearchResults((previous) => [...previous, ...hits]);
    if (done) {
      setSearching(false);
      setSearchDone(true);
    }
  }, []);

  const handleToggleChrome = useCallback(() => {
    setChrome((value) => !value);
  }, []);

  const handleViewError = useCallback((message: string) => {
    setViewError(message);
  }, []);

  const closeReader = () => {
    flushSave();
    void navigate({ to: '/book/$bookId', params: { bookId } });
  };

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.key === 'Escape') {
        if (noteDraft) {
          setNoteDraft(null);
          return;
        }
        if (sheet) {
          setSheet(null);
          return;
        }
        if (selection) {
          setSelection(null);
          viewRef.current?.clearSelection();
          return;
        }
        return;
      }
      if (sheet || noteDraft) return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || (event.key === ' ' && !event.shiftKey)) {
        event.preventDefault();
        viewRef.current?.next();
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp' || (event.key === ' ' && event.shiftKey)) {
        event.preventDefault();
        viewRef.current?.prev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, noteDraft, selection]);

  // Keep the screen awake while reading.
  useEffect(() => {
    let sentinel: any = null;
    let cancelled = false;
    const request = async () => {
      try {
        const wakeLock = (navigator as any).wakeLock;
        if (!wakeLock || document.visibilityState !== 'visible') return;
        sentinel = await wakeLock.request('screen');
        if (cancelled) void sentinel?.release?.();
      } catch {
        // Wake lock is a progressive enhancement.
      }
    };
    void request();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void request();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      try {
        void sentinel?.release?.();
      } catch {
        // Ignore.
      }
    };
  }, []);

  // If the reader unmounts while a search is running, stop it.
  useEffect(() => {
    return () => {
      searchTokenRef.current = -1;
      viewRef.current?.cancelSearch();
    };
  }, []);

  // Match the system/browser chrome to the reader theme while reading and restore it on exit.
  useEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const created = !meta;
    const previousColor = meta?.getAttribute('content') ?? null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', theme.bg);

    const root = document.documentElement;
    const previousColorScheme = root.style.colorScheme;
    root.style.colorScheme = theme.dark ? 'dark' : 'light';

    return () => {
      if (created) meta.remove();
      else if (previousColor === null) meta.removeAttribute('content');
      else meta.setAttribute('content', previousColor);
      root.style.colorScheme = previousColorScheme;
    };
  }, [theme.bg, theme.dark]);

  const activeTocIndex = useMemo(() => {
    if (!loc || toc.length === 0) return -1;
    const exact = toc.findIndex(
      (entry) => entry.location === (loc.tocLocation ?? '') && entry.label === (loc.chapter ?? ''),
    );
    if (exact >= 0) return exact;
    if (!loc.chapter) return -1;
    return toc.findIndex((entry) => entry.label === loc.chapter);
  }, [toc, loc]);

  if (!session) return <Navigate to='/sign-in' replace />;

  if (!item) {
    return (
      <div className='ob-reader items-center justify-center bg-[var(--background)] p-6 text-[var(--foreground)]'>
        <div className='flex max-w-sm flex-col items-center gap-3 text-center'>
          <Loader size='lg' color='current' />
          <Button variant='default' onClick={() => void navigate({ to: '/library' })}>
            <ArrowLeft size={16} />
            {t('library.title')}
          </Button>
        </div>
      </div>
    );
  }

  if (!isSupportedFormat(item.format)) {
    return (
      <div className='ob-reader items-center justify-center bg-[var(--background)] p-6 text-[var(--foreground)]'>
        <div className='flex max-w-sm flex-col items-center gap-3 text-center'>
          <AlertTriangle size={28} className='text-[var(--warning,#b45309)]' />
          <p className='text-sm'>{t('reader.unsupported', { format: item.format.toUpperCase() })}</p>
          <Button variant='default' onClick={closeReader}>
            <ArrowLeft size={16} />
            {t('common.back')}
          </Button>
        </div>
      </div>
    );
  }

  const showReader = Boolean(data) && !sourceLoading && !sourceError;

  const updateReader = (patch: Partial<ReaderSettings>) => {
    setReaderSettings(bookId, { ...settings, ...patch });
  };

  const bookmarks = annotationsAll
    .filter((row) => row.itemId === bookId && !row.deleted && row.kind === 'bookmark')
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const marks = annotationsAll
    .filter((row) => row.itemId === bookId && !row.deleted && (row.kind === 'highlight' || row.kind === 'note'))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const currentBookmark = loc ? bookmarks.find((row) => row.location === loc.location) : undefined;

  const toggleBookmark = () => {
    if (!loc?.location) return;
    if (currentBookmark) {
      removeAnnotation(currentBookmark.id, sessionRef.current);
      return;
    }
    const timestamp = Date.now();
    upsertAnnotation({
      id: crypto.randomUUID(),
      itemId: bookId,
      kind: 'bookmark',
      location: loc.location,
      page: loc.page,
      text: loc.chapter ?? '',
      note: '',
      color: '',
      chapter: loc.chapter,
      createdAt: timestamp,
      deleted: false,
    });
  };

  const highlightSelection = () => {
    if (!selection) return;
    const timestamp = Date.now();
    const id = crypto.randomUUID();
    upsertAnnotation({
      id,
      itemId: bookId,
      kind: 'highlight',
      location: selection.location,
      page: loc?.page ?? null,
      text: selection.text,
      note: '',
      color: noteColor('highlight'),
      chapter: loc?.chapter ?? null,
      createdAt: timestamp,
      deleted: false,
    });
    viewRef.current?.clearSelection();
    setSelection(null);
  };

  const openNoteDraft = () => {
    if (!selection) return;
    setNoteDraft({ selection, text: '' });
  };

  const saveNote = () => {
    if (!noteDraft) return;
    const timestamp = Date.now();
    const id = crypto.randomUUID();
    upsertAnnotation({
      id,
      itemId: bookId,
      kind: 'note',
      location: noteDraft.selection.location,
      page: loc?.page ?? null,
      text: noteDraft.selection.text,
      note: noteDraft.text.trim(),
      color: noteColor('note'),
      chapter: loc?.chapter ?? null,
      createdAt: timestamp,
      deleted: false,
    });
    viewRef.current?.clearSelection();
    setSelection(null);
    setNoteDraft(null);
  };

  const runSearch = () => {
    const query = searchQuery.trim();
    if (!query) return;
    const token = ++searchTokenRef.current;
    setSearchResults([]);
    setSearchDone(false);
    setSearching(true);
    viewRef.current?.search(query, token);
  };

  const closeSearch = () => {
    searchTokenRef.current = -1;
    viewRef.current?.cancelSearch();
    setSearching(false);
    setSheet(null);
  };

  const openSheet = (next: 'toc' | 'appearance' | 'annotations' | 'search') => {
    setChrome(true);
    setSelection(null);
    viewRef.current?.clearSelection();
    if (next === 'search') {
      setSearchResults([]);
      setSearchDone(false);
      setSearching(false);
      searchTokenRef.current = -1;
    }
    setSheet(next);
  };

  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (sheet || noteDraft) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'BUTTON' || target.tagName === 'INPUT' || target.closest('button'))) return;
    const stage = event.currentTarget;
    const rect = stage.getBoundingClientRect();
    const relative = (event.clientX - rect.left) / Math.max(1, rect.width);
    // Controls visible: a tap on the page only hides them. Hidden: edges turn pages, middle shows controls.
    if (chrome) {
      handleToggleChrome();
      return;
    }
    // EPUB clicks inside the book iframe are handled by EpubView itself; here we only see
    // clicks on the margins around the book (e.g. the desktop gutters next to the 860px column).
    if (printMode === 'epub') {
      if (settings.flow !== 'paged') {
        handleToggleChrome();
        return;
      }
      const bookRect = stage.querySelector('.ob-epub')?.getBoundingClientRect();
      if (bookRect) {
        if (event.clientX < bookRect.left) {
          viewRef.current?.prev();
          return;
        }
        if (event.clientX > bookRect.right) {
          viewRef.current?.next();
          return;
        }
      }
    } else {
      // For PDF/comics, clicks on the page itself bubble here too; a click in the empty
      // margin beside the page should always turn the page, regardless of the 75% threshold.
      const pages = stage.querySelectorAll<HTMLElement>('.ob-pdf-page, .ob-comic-page');
      let pageLeft = Number.POSITIVE_INFINITY;
      let pageRight = Number.NEGATIVE_INFINITY;
      for (const page of pages) {
        const box = page.getBoundingClientRect();
        if (box.width <= 0 || box.height <= 0) continue;
        pageLeft = Math.min(pageLeft, box.left);
        pageRight = Math.max(pageRight, box.right);
      }
      if (Number.isFinite(pageLeft)) {
        if (event.clientX < pageLeft) {
          viewRef.current?.prev();
          return;
        }
        if (event.clientX > pageRight) {
          viewRef.current?.next();
          return;
        }
      }
    }
    if (relative < 0.25) viewRef.current?.prev();
    else if (relative > 0.75) viewRef.current?.next();
    else handleToggleChrome();
  };

  const sliderValue = Math.round((loc?.percent ?? 0) * 1000);
  const pageLabel = (() => {
    if (!loc) return '';
    if (format === 'epub') {
      if (loc.chapter && loc.page && loc.pageCount) return `${loc.chapter} · ${loc.page} / ${loc.pageCount}`;
      if (loc.chapter) return loc.chapter;
      return t('reader.percent', { percent: Math.round(loc.percent * 100) });
    }
    if (loc.page && loc.pageCount) return t('reader.pageOf', { page: loc.page, total: loc.pageCount });
    return t('reader.percent', { percent: Math.round(loc.percent * 100) });
  })();

  return (
    <div
      className='ob-reader'
      style={{ background: theme.bg, color: theme.fg }}
      onPointerDown={(event) => {
        if (!selection) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-ob-selection-toolbar]')) return;
        viewRef.current?.clearSelection();
        setSelection(null);
      }}
    >
      <div key={theme.bg} className='ob-status-tint' style={{ backgroundColor: theme.bg }} aria-hidden='true' />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: tap zones turn pages and toggle reader chrome */}
      <div className='ob-reader-stage' style={{ background: theme.bg }} onClick={handleStageClick}>
        {(sourceLoading || (showReader && !viewReady && !viewError)) && (
          <div
            className='absolute inset-0 z-40 flex flex-col items-center justify-center gap-3'
            style={{ color: theme.fg, background: theme.bg }}
          >
            <Loader size='lg' color='current' />
            <span className='text-sm opacity-80'>
              {t('reader.loading')}
              {sourceLoading && sourceProgress !== null ? ` ${Math.round(sourceProgress * 100)}%` : ''}
            </span>
          </div>
        )}

        {!sourceLoading && sourceError && (
          <div
            className='flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center'
            style={{ color: theme.fg }}
          >
            <AlertTriangle size={28} />
            <div className='text-base font-semibold'>{t('reader.error')}</div>
            <div className='max-w-md text-sm opacity-75'>
              {sourceError === t('reader.loadErrorHelp') ? sourceError : `${sourceError}`}
            </div>
            <div className='max-w-md text-xs opacity-60'>{t('reader.loadErrorHelp')}</div>
            <div className='mt-2 flex gap-2'>
              <button
                type='button'
                className='rounded-xl px-4 py-2 text-sm font-semibold'
                style={{ background: theme.accent, color: '#fff' }}
                onClick={() => setReloadKey((value) => value + 1)}
              >
                {t('reader.retry')}
              </button>
              <button
                type='button'
                className='rounded-xl border px-4 py-2 text-sm font-semibold'
                style={{ borderColor: `${theme.fg}44` }}
                onClick={closeReader}
              >
                {t('common.back')}
              </button>
            </div>
          </div>
        )}

        {showReader && data && viewError && (
          <div
            className='absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 px-6 text-center'
            style={{ background: theme.bg, color: theme.fg }}
          >
            <AlertTriangle size={28} />
            <div className='text-base font-semibold'>{t('reader.error')}</div>
            <div className='max-w-md text-sm opacity-75'>{viewError}</div>
            <div className='mt-2 flex gap-2'>
              <button
                type='button'
                className='rounded-xl px-4 py-2 text-sm font-semibold'
                style={{ background: theme.accent, color: '#fff' }}
                onClick={() => {
                  setViewError(null);
                  setReloadKey((value) => value + 1);
                }}
              >
                {t('reader.retry')}
              </button>
              <button
                type='button'
                className='rounded-xl border px-4 py-2 text-sm font-semibold'
                style={{ borderColor: `${theme.fg}44` }}
                onClick={closeReader}
              >
                {t('common.back')}
              </button>
            </div>
          </div>
        )}

        {showReader && data && format === 'epub' && (
          <EpubView
            ref={viewRef}
            data={data}
            settings={settings}
            theme={theme}
            initialLocation={startRef.current.location}
            initialPercent={startRef.current.percent}
            annotations={annotations}
            onReady={handleViewReady}
            onLocation={handleLocation}
            onToc={setToc}
            onSelection={handleSelection}
            onSearchResults={handleSearchResults}
            onError={handleViewError}
            onToggleChrome={handleToggleChrome}
            chromeVisible={chrome}
          />
        )}
        {showReader && data && format === 'pdf' && (
          <PdfView
            ref={viewRef}
            data={data}
            settings={settings}
            theme={theme}
            initialLocation={startRef.current.location}
            initialPercent={startRef.current.percent}
            onReady={handleViewReady}
            onLocation={handleLocation}
            onToc={setToc}
            onSearchResults={handleSearchResults}
            onError={handleViewError}
            onToggleChrome={handleToggleChrome}
          />
        )}
        {showReader && data && (format === 'cbz' || format === 'cbr') && (
          <ComicView
            ref={viewRef}
            data={data}
            format={format}
            settings={settings}
            theme={theme}
            initialLocation={startRef.current.location}
            initialPercent={startRef.current.percent}
            onReady={handleViewReady}
            onLocation={handleLocation}
            onToc={setToc}
            onError={handleViewError}
            onToggleChrome={handleToggleChrome}
          />
        )}
      </div>

      {chrome && showReader && viewReady && !sheet && !noteDraft && (
        <button
          type='button'
          aria-label={t('reader.close')}
          tabIndex={-1}
          className='ob-chrome-catcher absolute inset-0 z-[15] cursor-default bg-transparent'
          onClick={() => setChrome(false)}
        />
      )}

      {chrome && showReader && viewReady && (
        <>
          <div
            className='ob-reader-top'
            data-no-tap
            style={{
              background: `linear-gradient(to bottom, ${theme.bg} 0%, ${theme.bg} 72%, transparent 100%)`,
              color: theme.fg,
            }}
          >
            <button type='button' className='ob-reader-btn' aria-label={t('reader.close')} onClick={closeReader}>
              <ArrowLeft size={22} />
            </button>
            <span className='ob-reader-title'>{item.name}</span>
            <button
              type='button'
              className={cn('ob-reader-btn', currentBookmark && 'text-[#f2b705]')}
              aria-label={currentBookmark ? t('reader.bookmarkRemove') : t('reader.bookmarkAdd')}
              title={currentBookmark ? t('reader.bookmarkRemove') : t('reader.bookmarkAdd')}
              onClick={toggleBookmark}
            >
              {currentBookmark ? <BookmarkCheck size={21} /> : <Bookmark size={21} />}
            </button>
            <button
              type='button'
              className='ob-reader-btn'
              aria-label={t('reader.toc')}
              title={t('reader.toc')}
              onClick={() => openSheet('toc')}
            >
              <ListTree size={21} />
            </button>
            {(format === 'epub' || format === 'pdf') && (
              <button
                type='button'
                className='ob-reader-btn'
                aria-label={t('reader.search')}
                title={t('reader.search')}
                onClick={() => openSheet('search')}
              >
                <Search size={21} />
              </button>
            )}
            <button
              type='button'
              className='ob-reader-btn'
              aria-label={t('reader.appearance')}
              title={t('reader.appearance')}
              onClick={() => openSheet('appearance')}
            >
              <Type size={21} />
            </button>
          </div>

          <div
            className='ob-reader-bottom'
            data-no-tap
            style={{
              background: `linear-gradient(to top, ${theme.bg} 0%, ${theme.bg} 72%, transparent 100%)`,
              color: theme.fg,
            }}
          >
            <div className='flex items-center gap-2'>
              <button
                type='button'
                className='ob-reader-btn'
                aria-label={t('reader.prev')}
                onClick={() => viewRef.current?.prev()}
              >
                <ChevronLeft size={22} />
              </button>
              <input
                type='range'
                min={0}
                max={1000}
                value={sliderValue}
                aria-label={t('reader.jump')}
                onChange={(event) => viewRef.current?.goToPercent(Number(event.currentTarget.value) / 1000)}
                className='h-1.5 flex-1 cursor-pointer'
                style={{ accentColor: theme.accent }}
              />
              <button
                type='button'
                className='ob-reader-btn'
                aria-label={t('reader.next')}
                onClick={() => viewRef.current?.next()}
              >
                <ChevronRight size={22} />
              </button>
            </div>
            <div className='flex items-center justify-between gap-3 px-1 text-xs opacity-90'>
              <span className='min-w-0 truncate'>{pageLabel}</span>
              <span className='shrink-0'>
                {t('reader.percent', { percent: Math.round((loc?.percent ?? 0) * 100) })}
              </span>
            </div>
          </div>
        </>
      )}

      {selection && !sheet && !noteDraft && (
        <div
          data-ob-selection-toolbar
          className='absolute bottom-[92px] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-2xl bg-[#1c1c1e]/95 px-1.5 py-1.5 text-white shadow-xl'
        >
          <button
            type='button'
            className='flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold hover:bg-white/10'
            onClick={highlightSelection}
          >
            <Highlighter size={16} />
            {t('reader.highlight')}
          </button>
          <button
            type='button'
            className='flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold hover:bg-white/10'
            onClick={openNoteDraft}
          >
            <StickyNote size={16} />
            {t('reader.addNote')}
          </button>
        </div>
      )}

      <ReaderSheet open={sheet === 'toc'} title={t('reader.toc')} onClose={() => setSheet(null)}>
        {toc.length === 0 ? (
          <p className='py-4 text-sm text-[var(--muted)]'>{t('reader.tocEmpty')}</p>
        ) : (
          <VirtualList
            items={toc}
            estimateSize={42}
            getKey={(entry, index) => `${entry.location}-${entry.depth}-${index}`}
            className='max-h-[55dvh]'
            scrollToIndex={sheet === 'toc' ? activeTocIndex : null}
            renderItem={(entry, index) => {
              const active = index === activeTocIndex;
              return (
                <button
                  type='button'
                  aria-current={active ? 'true' : undefined}
                  className={cn(
                    'flex w-full items-start gap-2 rounded-lg py-2 pr-2 text-left text-sm transition',
                    active ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]' : 'hover:bg-[var(--default)]',
                    entry.depth > 0 && !active && 'text-[var(--foreground)]/85',
                  )}
                  style={{ paddingLeft: 8 + entry.depth * 16 }}
                  onClick={() => {
                    viewRef.current?.goTo(entry.location);
                    setSheet(null);
                  }}
                >
                  <span
                    className={cn(
                      'mt-0.5 w-7 shrink-0 text-right text-xs tabular-nums',
                      active ? 'text-[var(--accent)]' : 'text-[var(--muted)]',
                    )}
                  >
                    {entry.page ?? ''}
                  </span>
                  {entry.depth > 0 && (
                    <span className='mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-35' />
                  )}
                  <span className='min-w-0 flex-1 break-words'>{entry.label}</span>
                </button>
              );
            }}
          />
        )}
      </ReaderSheet>

      <ReaderSheet open={sheet === 'search'} title={t('reader.search')} onClose={closeSearch}>
        <div className='flex gap-2'>
          <input
            type='search'
            value={searchQuery}
            placeholder={t('reader.searchPlaceholder')}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') runSearch();
            }}
            className='h-10 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--field-background)] px-3 text-base outline-none focus:border-[var(--accent)]'
          />
          <Button onClick={runSearch} loading={searching}>
            {t('common.search')}
          </Button>
        </div>
        <div className='mt-3 flex flex-col gap-1'>
          {searching && (
            <p className='flex items-center gap-2 py-2 text-sm text-[var(--muted)]'>
              <LoaderCircle size={15} className='ob-spin' />
              {t('reader.searching')}
            </p>
          )}
          {searchDone && searchResults.length === 0 && !searching && (
            <p className='py-2 text-sm text-[var(--muted)]'>{t('reader.searchEmpty')}</p>
          )}
          {searchResults.length > 0 && (
            <p className='pb-1 text-xs text-[var(--muted)]'>
              {t('reader.searchResults', { count: searchResults.length })}
            </p>
          )}
          {searchResults.length > 0 && (
            <VirtualList
              items={searchResults}
              estimateSize={86}
              getKey={(hit, index) => `${hit.location}-${index}`}
              className='max-h-[50dvh]'
              renderItem={(hit) => (
                <button
                  type='button'
                  className='w-full rounded-xl px-2.5 py-2 text-left hover:bg-[var(--default)]'
                  onClick={() => {
                    viewRef.current?.goTo(hit.location);
                    setSheet(null);
                  }}
                >
                  <div className='mb-1 text-[11px] font-semibold text-[var(--muted)]'>
                    {hit.chapter ?? ''}
                    {hit.page ? ` · ${t('book.pageLabel', { page: hit.page })}` : ''}
                  </div>
                  <div className='text-sm leading-snug'>
                    {hit.before}
                    <mark className='rounded bg-[var(--accent-soft)] px-0.5 font-semibold text-[var(--accent)]'>
                      {hit.match}
                    </mark>
                    {hit.after}
                  </div>
                </button>
              )}
            />
          )}
        </div>
      </ReaderSheet>

      <ReaderSheet open={sheet === 'annotations'} title={t('book.annotations')} onClose={() => setSheet(null)}>
        {bookmarks.length === 0 && marks.length === 0 ? (
          <p className='py-4 text-sm text-[var(--muted)]'>{t('book.noAnnotations')}</p>
        ) : (
          <div className='flex flex-col gap-4'>
            <div>
              <h3 className='mb-1 text-xs font-bold uppercase tracking-wide text-[var(--muted)]'>
                {t('reader.bookmarks')}
              </h3>
              {bookmarks.length === 0 ? (
                <p className='text-sm text-[var(--muted)]'>{t('reader.noBookmarks')}</p>
              ) : (
                <VirtualList
                  items={bookmarks}
                  estimateSize={58}
                  getKey={(row) => row.id}
                  className='max-h-[26dvh]'
                  renderItem={(row) => (
                    <div className='flex items-center gap-2 rounded-lg px-1 py-1.5 hover:bg-[var(--default)]'>
                      <button
                        type='button'
                        className='min-w-0 flex-1 text-left'
                        onClick={() => {
                          viewRef.current?.goTo(row.location);
                          setSheet(null);
                        }}
                      >
                        <div className='flex items-center gap-1.5 text-sm'>
                          <Bookmark size={15} className='text-[#f2b705]' />
                          <span className='truncate'>{row.chapter || row.text || t('book.bookmarkAt')}</span>
                        </div>
                        {row.page ? (
                          <div className='text-xs text-[var(--muted)]'>{t('book.pageLabel', { page: row.page })}</div>
                        ) : null}
                      </button>
                      <button
                        type='button'
                        aria-label={t('common.delete')}
                        className='flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--danger)]'
                        onClick={() => removeAnnotation(row.id, sessionRef.current)}
                      >
                        <AlertTriangle size={14} />
                      </button>
                    </div>
                  )}
                />
              )}
            </div>
            <div>
              <h3 className='mb-1 text-xs font-bold uppercase tracking-wide text-[var(--muted)]'>
                {t('reader.highlights')}
              </h3>
              {marks.length === 0 ? (
                <p className='text-sm text-[var(--muted)]'>{t('reader.noHighlights')}</p>
              ) : (
                <VirtualList
                  items={marks}
                  estimateSize={92}
                  getKey={(row) => row.id}
                  className='max-h-[32dvh]'
                  renderItem={(row) => (
                    <div className='flex items-start gap-2 rounded-lg px-1 py-1.5 hover:bg-[var(--default)]'>
                      <button
                        type='button'
                        className='min-w-0 flex-1 text-left'
                        onClick={() => {
                          viewRef.current?.goTo(row.location);
                          setSheet(null);
                        }}
                      >
                        <div className='flex items-center gap-1.5 text-xs text-[var(--muted)]'>
                          <span
                            className='inline-block h-2.5 w-2.5 rounded-full'
                            style={{ background: row.color || noteColor(row.kind) }}
                          />
                          {row.kind === 'note' ? t('book.note') : t('book.highlight')}
                          {row.chapter ? <span>· {row.chapter}</span> : null}
                        </div>
                        {row.text && <div className='mt-1 line-clamp-2 text-sm'>{row.text}</div>}
                        {row.note && <div className='mt-0.5 text-xs italic text-[var(--muted)]'>{row.note}</div>}
                      </button>
                      <button
                        type='button'
                        aria-label={t('common.delete')}
                        className='mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--danger)]'
                        onClick={() => removeAnnotation(row.id, sessionRef.current)}
                      >
                        <AlertTriangle size={14} />
                      </button>
                    </div>
                  )}
                />
              )}
            </div>
          </div>
        )}
      </ReaderSheet>

      <ReaderSheet open={sheet === 'appearance'} title={t('reader.appearance')} onClose={() => setSheet(null)} wide>
        <div className='flex flex-col gap-4'>
          <div>
            <div className='mb-2 text-xs font-bold uppercase tracking-wide text-[var(--muted)]'>
              {t('reader.theme')}
            </div>
            <div className='grid grid-cols-3 gap-2 sm:grid-cols-6'>
              {(Object.keys(READER_THEMES) as ReaderThemeId[]).map((id) => {
                const colors = READER_THEMES[id];
                const label = t(
                  id === 'original'
                    ? 'reader.themeOriginal'
                    : id === 'paper'
                      ? 'reader.themePaper'
                      : id === 'sepia'
                        ? 'reader.themeSepia'
                        : id === 'bold'
                          ? 'reader.themeBold'
                          : id === 'quiet'
                            ? 'reader.themeQuiet'
                            : 'reader.themeNight',
                );
                return (
                  <button
                    key={id}
                    type='button'
                    onClick={() => updateReader({ theme: id })}
                    className={cn(
                      'flex flex-col items-center gap-1.5 rounded-xl border-2 p-2 text-xs font-medium transition',
                      settings.theme === id
                        ? 'border-[var(--accent)]'
                        : 'border-transparent hover:border-[var(--border)]',
                    )}
                  >
                    <span
                      className='flex h-12 w-full items-center justify-center rounded-lg text-sm font-semibold'
                      style={{ background: colors.bg, color: colors.fg }}
                    >
                      Aa
                    </span>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {format === 'epub' && (
            <>
              <div>
                <div className='mb-2 text-xs font-bold uppercase tracking-wide text-[var(--muted)]'>
                  {t('reader.font')}
                </div>
                <SegmentedControl
                  data={[
                    { value: 'publisher', label: t('reader.fontPublisher') },
                    { value: 'serif', label: t('reader.fontSerif') },
                    { value: 'sans', label: t('reader.fontSans') },
                    { value: 'mono', label: t('reader.fontMono') },
                  ]}
                  value={settings.font}
                  onChange={(value: ReaderFontId) => updateReader({ font: value })}
                />
              </div>
              <RangeRow label={`${t('reader.fontSize')} · ${settings.fontSize}%`}>
                <input
                  type='range'
                  min={80}
                  max={180}
                  step={5}
                  value={settings.fontSize}
                  onChange={(event) => updateReader({ fontSize: Number(event.currentTarget.value) })}
                  className='h-2 w-full cursor-pointer accent-[var(--accent)]'
                />
              </RangeRow>
              <RangeRow label={`${t('reader.lineHeight')} · ${settings.lineHeight.toFixed(2)}`}>
                <input
                  type='range'
                  min={1.2}
                  max={2.2}
                  step={0.05}
                  value={settings.lineHeight}
                  onChange={(event) => updateReader({ lineHeight: Number(event.currentTarget.value) })}
                  className='h-2 w-full cursor-pointer accent-[var(--accent)]'
                />
              </RangeRow>
              <RangeRow label={`${t('reader.margin')} · ${settings.margin}px`}>
                <input
                  type='range'
                  min={8}
                  max={64}
                  step={4}
                  value={settings.margin}
                  onChange={(event) => updateReader({ margin: Number(event.currentTarget.value) })}
                  className='h-2 w-full cursor-pointer accent-[var(--accent)]'
                />
              </RangeRow>
              <div className='flex items-center justify-between gap-4'>
                <span className='text-sm font-medium'>{t('reader.flow')}</span>
                <SegmentedControl
                  className='w-[220px]'
                  data={[
                    { value: 'paged', label: t('reader.flowPaged') },
                    { value: 'scrolled', label: t('reader.flowScrolled') },
                  ]}
                  value={settings.flow}
                  onChange={(value: 'paged' | 'scrolled') => updateReader({ flow: value })}
                />
              </div>
              <div className='flex items-center justify-between gap-4'>
                <span className='text-sm font-medium'>{t('reader.justify')}</span>
                <Switch
                  aria-label={t('reader.justify')}
                  checked={settings.justify}
                  onChange={(value: boolean) => updateReader({ justify: value })}
                />
              </div>
            </>
          )}

          {(format === 'pdf' || format === 'cbz' || format === 'cbr') && (
            <>
              <div className='flex items-center justify-between gap-4'>
                <span className='text-sm font-medium'>{t('reader.fit')}</span>
                <SegmentedControl
                  className='w-[220px]'
                  data={[
                    { value: 'page', label: t('reader.fitPage') },
                    { value: 'width', label: t('reader.fitWidth') },
                  ]}
                  value={settings.fit}
                  onChange={(value: 'page' | 'width') => updateReader({ fit: value })}
                />
              </div>
              <div className='flex items-center justify-between gap-4'>
                <span className='text-sm font-medium'>{t('reader.zoomIn')}</span>
                <div className='flex gap-2'>
                  <Button variant='default' onClick={() => viewRef.current?.zoomOut()} aria-label={t('reader.zoomOut')}>
                    <Minus size={16} />
                  </Button>
                  <Button variant='default' onClick={() => viewRef.current?.zoomIn()} aria-label={t('reader.zoomIn')}>
                    <Plus size={16} />
                  </Button>
                </div>
              </div>
            </>
          )}

          {format === 'cbz' || format === 'cbr' ? (
            <>
              <div className='flex items-center justify-between gap-4'>
                <span className='text-sm font-medium'>{t('reader.spread')}</span>
                <Switch
                  aria-label={t('reader.spread')}
                  checked={settings.spread}
                  onChange={(value: boolean) => updateReader({ spread: value })}
                />
              </div>
              <div className='flex items-center justify-between gap-4'>
                <span className='text-sm font-medium'>{t('reader.rtl')}</span>
                <Switch
                  aria-label={t('reader.rtl')}
                  checked={settings.rtl}
                  onChange={(value: boolean) => updateReader({ rtl: value })}
                />
              </div>
            </>
          ) : (
            <div className='flex items-center justify-between gap-4'>
              <span className='text-sm font-medium'>{t('reader.dim')}</span>
              <Switch
                aria-label={t('reader.dim')}
                checked={settings.dim}
                onChange={(value: boolean) => updateReader({ dim: value })}
              />
            </div>
          )}
        </div>
      </ReaderSheet>

      {noteDraft && (
        <div className='fixed inset-0 z-[90] flex items-end justify-center sm:items-center'>
          <button
            type='button'
            aria-label={t('common.close')}
            className='absolute inset-0 bg-black/50'
            onClick={() => setNoteDraft(null)}
          />
          <div className='ob-sheet-panel relative z-10 w-full rounded-b-none rounded-t-[22px] p-4 sm:max-w-[480px] sm:rounded-[22px]'>
            <h2 className='text-base font-bold'>{t('reader.addNote')}</h2>
            <p className='mt-2 line-clamp-4 rounded-xl bg-[var(--default)] px-3 py-2 text-sm'>
              {noteDraft.selection.text}
            </p>
            <Textarea
              className='mt-3'
              minRows={3}
              placeholder={t('reader.notePlaceholder')}
              value={noteDraft.text}
              autoFocus
              onChange={(event: any) => setNoteDraft({ ...noteDraft, text: event.currentTarget.value })}
            />
            <div className='mt-3 flex justify-end gap-2'>
              <Button variant='default' onClick={() => setNoteDraft(null)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={saveNote}>{t('common.save')}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RangeRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='flex flex-col gap-2'>
      <span className='text-sm font-medium'>{label}</span>
      {children}
    </div>
  );
}
