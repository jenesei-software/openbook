import { createFileRoute, Navigate, useNavigate, useRouter } from '@tanstack/react-router';
import { type MouseEvent as ReactMouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Loader } from '../components/ui/core';
import { AlertTriangle, ArrowLeft, Ellipsis } from '../components/ui/icon/index';
import { useAuth } from '../lib/app/auth';
import { READER_THEMES, type ReaderSettings, useSettingsStore } from '../lib/app/settings';
import { BookSourceError, loadBookBytes } from '../lib/data/book-source';
import type { AnnotationRow } from '../lib/data/db';
import { saveBookBytesOffline } from '../lib/data/downloads';
import { useAnnotationList, useDownloadsMap, useItems, useProgressMap } from '../lib/data/queries';
import { removeAnnotation, saveProgressLocal, upsertAnnotation } from '../lib/data/sync';
import { useI18n } from '../lib/i18n/i18n';
import { ComicView } from '../reader/comic-view';
import { EpubView } from '../reader/epub-view';
import { FoliateView } from '../reader/foliate-view';
import { NoteDraftSheet } from '../reader/note-draft-sheet';
import { PdfView } from '../reader/pdf-view';
import { ReaderAnnotationsSheet } from '../reader/reader-annotations-sheet';
import { ReaderAppearanceSheet } from '../reader/reader-appearance-sheet';
import { ReaderChromeButton } from '../reader/reader-chrome-button';
import { ReaderMenuSheet } from '../reader/reader-menu-sheet';
import { ReaderSearchSheet } from '../reader/reader-search-sheet';
import { ReaderSelectionToolbar } from '../reader/reader-selection-toolbar';
import { ReaderTocSheet } from '../reader/reader-toc-sheet';
import { ReaderTopBar } from '../reader/reader-top-bar';
import type { ReaderLocation, ReaderSelection, ReaderViewHandle, SearchHit, TocItem } from '../reader/types';
import { isReflowableFormat } from '../reader/types';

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
  return format === 'epub' || format === 'pdf' || format === 'cbz' || format === 'cbr' || isReflowableFormat(format);
}

function ReadPage() {
  const { bookId } = Route.useParams();
  const search = Route.useSearch();
  const { t } = useI18n();
  const navigate = useNavigate();
  const router = useRouter();
  const { session, localMode, online } = useAuth();
  const items = useItems();
  const downloadsMap = useDownloadsMap();
  const progressMap = useProgressMap();
  const annotationsAll = useAnnotationList();
  const { autoSave, getReaderSettings, setReaderSettings } = useSettingsStore();

  const item = items.find((row) => row.id === bookId);
  const download = downloadsMap.get(bookId);
  const settings = useMemo(() => getReaderSettings(bookId), [bookId, getReaderSettings]);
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
  const [sheet, setSheet] = useState<'toc' | 'appearance' | 'annotations' | 'search' | 'menu' | null>(null);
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
  const autoSaveRef = useRef(autoSave);
  autoSaveRef.current = autoSave;

  const format = item?.format ?? 'unknown';
  const printMode = item ? (format === 'pdf' || format === 'cbz' || format === 'cbr' ? 'paged-media' : 'epub') : 'epub';

  // Resolve the book bytes: local OPFS copy first, then the server.
  useEffect(() => {
    if (!item || !isSupportedFormat(item.format)) {
      setSourceLoading(false);
      return;
    }
    let cancelled = false;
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
        // The fetch is intentionally detached from this component: closing the reader
        // lets the book finish loading into the shared cache in the background.
        const { data: buffer, source } = await loadBookBytes({
          item,
          download,
          session: sessionRef.current,
          online,
          onProgress: ({ loaded, total }) => {
            if (!cancelled && total && total > 0) setSourceProgress(Math.min(1, loaded / total));
          },
        });
        if (autoSaveRef.current && source !== 'local') {
          void saveBookBytesOffline(item, buffer);
        }
        if (cancelled) return;
        const savedLocation = search.loc || progressMap.get(bookId)?.location || undefined;
        const savedPercent = progressMap.get(bookId)?.percent ?? item.serverPercent ?? 0;
        startRef.current = { location: savedLocation, percent: savedPercent };
        setData(buffer);
      } catch (error) {
        if (cancelled) return;
        if (error instanceof BookSourceError && error.code === 'offline') {
          setSourceError(t('reader.loadErrorHelp'));
        } else {
          setSourceError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (!cancelled) setSourceLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Download-row changes are intentionally not dependencies: auto-save updates that row
    // right after loading, and re-running this effect would reload the book on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, item?.id, item?.format, reloadKey, online]);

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

  const closeReader = useCallback(() => {
    flushSave();
    if (router.history.canGoBack()) {
      router.history.back();
    } else {
      void navigate({ to: '/book/$bookId', params: { bookId }, replace: true });
    }
  }, [bookId, flushSave, navigate, router]);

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
          if (sheet === 'search') {
            searchTokenRef.current = -1;
            viewRef.current?.cancelSearch();
            setSearching(false);
          }
          setSheet((current) => (current && current !== 'menu' ? 'menu' : null));
          return;
        }
        if (selection) {
          setSelection(null);
          viewRef.current?.clearSelection();
          return;
        }
        if (sourceLoading || sourceError || viewError || !viewReady) {
          closeReader();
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
  }, [sheet, noteDraft, selection, sourceLoading, sourceError, viewError, viewReady, closeReader]);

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

  if (!session && !localMode) return <Navigate to='/sign-in' replace />;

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

  // Sub-sheets are opened from the reader menu, so closing one returns to the menu
  // instead of dismissing the whole overlay; closing the menu itself exits to the reader.
  const closeSheet = () => {
    if (sheet === 'search') {
      searchTokenRef.current = -1;
      viewRef.current?.cancelSearch();
      setSearching(false);
    }
    setSheet(sheet && sheet !== 'menu' ? 'menu' : null);
  };

  const openSheet = (next: 'toc' | 'appearance' | 'annotations' | 'search' | 'menu') => {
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
      const bookRect = stage.querySelector('.ob-epub, .ob-foliate')?.getBoundingClientRect();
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

  const currentPage = loc?.page ?? 1;
  const totalPages = loc?.pageCount ?? null;
  // EPUB pagination is per spine section: with the menu open show pages within the current
  // chapter, and with the menu hidden show whole-book percentage instead of a chapter page.
  const percentLabel = t('reader.percent', { percent: Math.round((loc?.percent ?? 0) * 100) });
  const pageIndicator = isReflowableFormat(format)
    ? chrome
      ? totalPages
        ? t('reader.chapterPages', { current: currentPage, total: totalPages })
        : percentLabel
      : percentLabel
    : chrome && totalPages
      ? `${currentPage} ${t('common.of')} ${totalPages}`
      : String(currentPage);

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
            className='absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 px-6'
            style={{ color: theme.fg, background: theme.bg }}
          >
            <ReaderTopBar theme={theme} onClose={closeReader} />
            <Loader size='lg' color={theme.accent} />
            <span className='text-sm opacity-80'>
              {t('reader.loading')}
              {sourceLoading && sourceProgress !== null ? ` ${Math.round(sourceProgress * 100)}%` : ''}
            </span>
            <span className='max-w-xs text-center text-xs opacity-60'>{t('reader.loadingBackground')}</span>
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
        {showReader && data && (format === 'fb2' || format === 'mobi' || format === 'azw3') && (
          <FoliateView
            ref={viewRef}
            data={data}
            format={format}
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

      {chrome && showReader && viewReady && <ReaderTopBar title={item.name} theme={theme} onClose={closeReader} />}

      {showReader && viewReady && loc && (
        <div
          className='ob-reader-page-indicator'
          data-no-tap
          style={{
            color: theme.fg,
            backgroundColor: `${theme.bg}D9`,
            boxShadow: `inset 0 0 0 0.5px ${theme.fg}1F`,
          }}
        >
          {pageIndicator}
        </div>
      )}

      {chrome && showReader && viewReady && !sheet && !noteDraft && (
        <ReaderChromeButton
          theme={theme}
          label={t('reader.menu')}
          icon={<Ellipsis size={22} />}
          onClick={() => openSheet('menu')}
          className='ob-reader-fab'
        />
      )}

      {selection && !sheet && !noteDraft && (
        <ReaderSelectionToolbar onHighlight={highlightSelection} onAddNote={openNoteDraft} />
      )}

      <ReaderMenuSheet
        open={sheet === 'menu'}
        onClose={() => setSheet(null)}
        hasBookmark={Boolean(currentBookmark)}
        showSearch={isReflowableFormat(format) || format === 'pdf'}
        onToggleBookmark={() => {
          toggleBookmark();
          setSheet(null);
        }}
        onOpenAnnotations={() => openSheet('annotations')}
        onOpenToc={() => openSheet('toc')}
        onOpenSearch={() => openSheet('search')}
        onOpenAppearance={() => openSheet('appearance')}
      />

      <ReaderTocSheet
        open={sheet === 'toc'}
        onClose={closeSheet}
        toc={toc}
        activeIndex={activeTocIndex}
        onSelect={(location) => {
          viewRef.current?.goTo(location);
          setSheet(null);
        }}
      />

      <ReaderSearchSheet
        open={sheet === 'search'}
        onClose={closeSheet}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        searching={searching}
        searchDone={searchDone}
        results={searchResults}
        onSearch={runSearch}
        onSelect={(location) => {
          viewRef.current?.goTo(location);
          setSheet(null);
        }}
      />

      <ReaderAnnotationsSheet
        open={sheet === 'annotations'}
        onClose={closeSheet}
        bookmarks={bookmarks}
        marks={marks}
        showPage={!isReflowableFormat(format)}
        onOpen={(row) => {
          viewRef.current?.goTo(row.location);
          setSheet(null);
        }}
        onDelete={(row) => removeAnnotation(row.id, sessionRef.current)}
      />

      <ReaderAppearanceSheet
        open={sheet === 'appearance'}
        onClose={closeSheet}
        settings={settings}
        format={format}
        onUpdate={updateReader}
        onZoomIn={() => viewRef.current?.zoomIn()}
        onZoomOut={() => viewRef.current?.zoomOut()}
      />

      {noteDraft && (
        <NoteDraftSheet
          draft={noteDraft}
          onChange={(text) => setNoteDraft({ ...noteDraft, text })}
          onCancel={() => setNoteDraft(null)}
          onSave={saveNote}
        />
      )}
    </div>
  );
}
