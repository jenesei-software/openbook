import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookCard } from '../components/book-card';
import { FolderCard } from '../components/folder-card';
import { HScroll } from '../components/h-scroll';
import { PageHeader } from '../components/page-header';
import { RefreshButton } from '../components/refresh-button';
import { BookGridSkeleton, LibrarySkeleton } from '../components/skeleton';
import { StateView } from '../components/state-view';
import { Button, cn, SegmentedControl, Select, TextInput } from '../components/ui/core';
import { ChevronRight, Folder, RefreshCw, Search, Upload, X } from '../components/ui/icon/index';
import { UploadBooksModal } from '../components/upload-books-modal';
import { useAuth } from '../lib/app/auth';
import { useSettingsStore } from '../lib/app/settings';
import { getFolderTransitionDirection, type PageTransitionDirection } from '../lib/app/transition-direction';
import type { FolderRow, ItemRow, ProgressRow } from '../lib/data/db';
import { useDownloadsMap, useFoldersList, useItems, useProgressMap } from '../lib/data/queries';
import { deviceStatusOf, isFinished, isReading, readPercent } from '../lib/data/status';
import { useI18n } from '../lib/i18n/i18n';

export type FilterId = 'all' | 'reading' | 'unread' | 'favorites' | 'finished' | 'onDevice' | 'outdated';
export type SortId = 'title' | 'added' | 'year' | 'author' | 'progress';
type GroupId = 'none' | 'genre' | 'author' | 'series' | 'year' | 'format';

const FILTER_IDS: FilterId[] = ['all', 'reading', 'unread', 'favorites', 'finished', 'onDevice', 'outdated'];
const SORT_IDS: SortId[] = ['title', 'added', 'year', 'author', 'progress'];

export const Route = createFileRoute('/_app/library')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { folder?: string; filter?: FilterId; sort?: SortId; view?: 'flat'; source?: 'local' } => ({
    folder: typeof search.folder === 'string' && search.folder ? search.folder : undefined,
    filter: FILTER_IDS.includes(search.filter as FilterId) ? (search.filter as FilterId) : undefined,
    sort: SORT_IDS.includes(search.sort as SortId) ? (search.sort as SortId) : undefined,
    view: search.view === 'flat' ? 'flat' : undefined,
    source: search.source === 'local' ? 'local' : undefined,
  }),
  component: LibraryPage,
  pendingComponent: LibraryPagePending,
});

function LibraryPagePending() {
  return <LibrarySkeleton />;
}

const FILTERS: Array<{ id: FilterId; labelKey: string }> = [
  { id: 'all', labelKey: 'library.filterAll' },
  { id: 'reading', labelKey: 'library.filterReading' },
  { id: 'unread', labelKey: 'library.filterUnread' },
  { id: 'favorites', labelKey: 'library.filterFavorites' },
  { id: 'finished', labelKey: 'library.filterFinished' },
  { id: 'onDevice', labelKey: 'library.filterOnDevice' },
  { id: 'outdated', labelKey: 'library.filterOutdated' },
];

function matchesFilter(
  item: ItemRow,
  filter: FilterId,
  progress: ProgressRow | undefined,
  status: ReturnType<typeof deviceStatusOf>,
): boolean {
  const percent = readPercent(progress, item);
  switch (filter) {
    case 'reading':
      return isReading(percent);
    case 'unread':
      return percent <= 0.005;
    case 'favorites':
      return item.isFavorite;
    case 'finished':
      return isFinished(percent);
    case 'onDevice':
      return status === 'available' || status === 'outdated';
    case 'outdated':
      return status === 'outdated';
    default:
      return true;
  }
}

type GridEntry = { kind: 'folder'; folder: FolderRow } | { kind: 'book'; item: ItemRow };
type GridRow =
  { type: 'header'; key: string; title: string; count: number } | { type: 'items'; key: string; entries: GridEntry[] };

function LibraryPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const {
    folder: folderParam,
    filter: filterParam,
    sort: sortParam,
    view: viewParam,
    source: sourceParam,
  } = Route.useSearch();
  const { online, syncing, initialized, refreshLibrary, localMode } = useAuth();
  const allItems = useItems();
  const allFolders = useFoldersList();
  const progressMap = useProgressMap();
  const downloadsMap = useDownloadsMap();
  const { gridColumns, preserveFolders } = useSettingsStore();
  const [sourceTab, setSourceTab] = useState<'jellyfin' | 'local'>(() =>
    sourceParam === 'local' || localMode ? 'local' : 'jellyfin',
  );
  useEffect(() => {
    if (sourceParam === 'local') setSourceTab('local');
  }, [sourceParam]);
  const items = useMemo(
    () => allItems.filter((item) => (sourceTab === 'local' ? item.source === 'local' : item.source !== 'local')),
    [allItems, sourceTab],
  );
  const folders = useMemo(
    () =>
      allFolders.filter((folder) => (sourceTab === 'local' ? folder.source === 'local' : folder.source !== 'local')),
    [allFolders, sourceTab],
  );
  const hasLocal = useMemo(
    () => allItems.some((item) => item.source === 'local') || allFolders.some((folder) => folder.source === 'local'),
    [allItems, allFolders],
  );

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterId>(filterParam ?? 'all');
  const [sort, setSort] = useState<SortId>(sortParam ?? 'title');
  const [group, setGroup] = useState<GroupId>('none');
  const [uploadOpen, setUploadOpen] = useState(false);
  const mobileActions = [
    {
      id: 'upload',
      label: t('upload.button'),
      icon: <Upload size={20} />,
      onClick: () => setUploadOpen(true),
    },
    ...(!localMode
      ? [
          {
            id: 'refresh',
            label: t('library.refresh'),
            icon: <RefreshCw size={20} />,
            onClick: () => void refreshLibrary(),
            loading: syncing,
          },
        ]
      : []),
  ];

  useEffect(() => {
    if (filterParam) setFilter(filterParam);
  }, [filterParam]);
  useEffect(() => {
    if (sortParam) setSort(sortParam);
  }, [sortParam]);

  const folderById = useMemo(() => new Map(folders.map((row) => [row.id, row])), [folders]);

  const childFoldersMap = useMemo(() => {
    const map = new Map<string, FolderRow[]>();
    for (const row of folders) {
      if (row.parentId && row.parentId !== row.id) {
        const list = map.get(row.parentId) ?? [];
        list.push(row);
        map.set(row.parentId, list);
      }
    }
    return map;
  }, [folders]);

  const rootFolders = useMemo(
    () => folders.filter((row) => !row.parentId).sort((a, b) => a.sortName.localeCompare(b.sortName)),
    [folders],
  );

  const bookCounts = useMemo(() => {
    const direct = new Map<string, number>();
    const uncategorized = { count: 0 };
    for (const item of items) {
      if (item.parentId) direct.set(item.parentId, (direct.get(item.parentId) ?? 0) + 1);
      else uncategorized.count += 1;
    }
    const memo = new Map<string, number>();
    const count = (id: string, seen: Set<string>): number => {
      const cached = memo.get(id);
      if (cached !== undefined) return cached;
      if (seen.has(id)) return 0;
      seen.add(id);
      let total = direct.get(id) ?? 0;
      for (const child of childFoldersMap.get(id) ?? []) total += count(child.id, seen);
      memo.set(id, total);
      return total;
    };
    for (const row of folders) count(row.id, new Set());
    return { byFolder: memo, uncategorized: uncategorized.count };
  }, [items, folders, childFoldersMap]);

  const soleRoot = rootFolders.length === 1 ? rootFolders[0] : null;
  const hasRootItems = items.some((item) => !item.parentId);
  const singleLibrary = soleRoot && !hasRootItems ? soleRoot : null;
  const currentId =
    folderParam === '__root__'
      ? '__root__'
      : folderParam && folderById.has(folderParam)
        ? folderParam
        : (singleLibrary?.id ?? '__root__');
  const isRootView = currentId === '__root__';
  const currentFolder = folderById.get(currentId) ?? null;

  const breadcrumbs = useMemo(() => {
    const chain: FolderRow[] = [];
    let current = currentFolder;
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      chain.unshift(current);
      current = current.parentId ? (folderById.get(current.parentId) ?? null) : null;
    }
    return chain;
  }, [currentFolder, folderById]);

  const grouped = group !== 'none';
  const needle = query.trim().toLowerCase();
  const searching = needle !== '';
  const forceFlat = viewParam === 'flat';
  const flatMode = !preserveFolders || forceFlat;
  const filterActive = filter !== 'all';
  // Folders stay the base view. Filters work inside the current folder (including its
  // subfolders) and keep the breadcrumbs; only a library-wide search hides them.
  const showFolderView = preserveFolders && !flatMode && !searching && !filterActive;

  const visibleFolders = useMemo(() => {
    if (!showFolderView) return [];
    if (isRootView) return rootFolders;
    return [...(childFoldersMap.get(currentId) ?? [])].sort((a, b) => a.sortName.localeCompare(b.sortName));
  }, [showFolderView, isRootView, rootFolders, childFoldersMap, currentId]);

  const filteredBooks = useMemo(() => {
    let scope: ItemRow[];
    if (flatMode || searching) {
      scope = items;
    } else if (filterActive) {
      if (isRootView) {
        scope = items;
      } else {
        const subtree = new Set<string>([currentId]);
        const stack = [currentId];
        while (stack.length > 0) {
          const id = stack.pop()!;
          for (const child of childFoldersMap.get(id) ?? []) {
            if (!subtree.has(child.id)) {
              subtree.add(child.id);
              stack.push(child.id);
            }
          }
        }
        scope = items.filter((item) => item.parentId !== null && subtree.has(item.parentId));
      }
    } else {
      scope = isRootView ? items.filter((item) => !item.parentId) : items.filter((item) => item.parentId === currentId);
    }
    const list = scope.filter((item) => {
      const status = deviceStatusOf(downloadsMap.get(item.id), item);
      if (!matchesFilter(item, filter, progressMap.get(item.id), status)) return false;
      if (!needle) return true;
      const haystack =
        `${item.name} ${item.authors.join(' ')} ${item.genres.join(' ')} ${item.seriesName ?? ''}`.toLowerCase();
      return haystack.includes(needle);
    });
    const percent = (item: ItemRow) => readPercent(progressMap.get(item.id), item);
    list.sort((a, b) => {
      switch (sort) {
        case 'added':
          return (b.dateCreated || '').localeCompare(a.dateCreated || '');
        case 'year':
          return (b.year ?? 0) - (a.year ?? 0);
        case 'author':
          return (a.authors[0] ?? '').localeCompare(b.authors[0] ?? '');
        case 'progress':
          return percent(b) - percent(a);
        default:
          return a.sortName.localeCompare(b.sortName);
      }
    });
    return list;
  }, [
    items,
    flatMode,
    searching,
    filterActive,
    isRootView,
    currentId,
    childFoldersMap,
    needle,
    filter,
    sort,
    progressMap,
    downloadsMap,
  ]);

  // Categories (like Jellyfin): books are grouped by genre, author, series, year or format.
  const groupSections = useMemo(() => {
    if (!grouped) return [];
    const noGenre = t('library.noGenre');
    const noAuthor = t('common.unknownAuthor');
    const noSeries = t('library.noSeries');
    const noYear = t('library.noYear');
    const noFormat = t('library.noFormat');
    const map = new Map<string, ItemRow[]>();
    for (const item of filteredBooks) {
      let keys: string[];
      if (group === 'genre') keys = item.genres.length > 0 ? item.genres : [noGenre];
      else if (group === 'author') keys = [item.authors[0] || noAuthor];
      else if (group === 'series') keys = [item.seriesName || noSeries];
      else if (group === 'year') keys = [item.year ? String(item.year) : noYear];
      else keys = [item.format !== 'unknown' ? item.format.toUpperCase() : noFormat];
      for (const key of keys) {
        const list = map.get(key) ?? [];
        list.push(item);
        map.set(key, list);
      }
    }
    const fallbackNames = new Set([noGenre, noAuthor, noSeries, noYear, noFormat]);
    const sections = [...map.entries()].map(([title, groupItems]) => ({
      title,
      items: groupItems,
      isFallback: fallbackNames.has(title),
    }));
    sections.sort((a, b) => {
      if (a.isFallback !== b.isFallback) return a.isFallback ? 1 : -1;
      if (group === 'year') return Number(b.title) - Number(a.title) || b.title.localeCompare(a.title);
      return a.title.localeCompare(b.title);
    });
    return sections;
  }, [grouped, group, filteredBooks, t]);

  // Responsive column count, derived from the container width.
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  useLayoutEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const update = () =>
      setContainerWidth((previous) => (previous === element.clientWidth ? previous : element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const columns = useMemo(() => {
    if (gridColumns !== 'auto') return gridColumns;
    if (!containerWidth) return 2;
    const minColumn = containerWidth < 640 ? 100 : 126;
    const gap = 12;
    return Math.max(1, Math.floor((containerWidth + gap) / (minColumn + gap)));
  }, [gridColumns, containerWidth]);

  const columnWidth = containerWidth ? (containerWidth - 12 * (columns - 1)) / columns : 126;
  const rowHeight = Math.round(columnWidth * 1.5 + 66);

  const rows = useMemo<GridRow[]>(() => {
    const folderEntries: GridEntry[] = visibleFolders.map((folder) => ({ kind: 'folder', folder }));
    const out: GridRow[] = [];
    if (!grouped) {
      const all: GridEntry[] = [...folderEntries, ...filteredBooks.map((item): GridEntry => ({ kind: 'book', item }))];
      for (let index = 0; index < all.length; index += columns) {
        out.push({ type: 'items', key: `row-${index}`, entries: all.slice(index, index + columns) });
      }
      return out;
    }
    for (let index = 0; index < folderEntries.length; index += columns) {
      out.push({ type: 'items', key: `folders-${index}`, entries: folderEntries.slice(index, index + columns) });
    }
    for (const section of groupSections) {
      out.push({ type: 'header', key: `header-${section.title}`, title: section.title, count: section.items.length });
      for (let index = 0; index < section.items.length; index += columns) {
        const chunk = section.items.slice(index, index + columns);
        out.push({
          type: 'items',
          key: `row-${section.title}-${index}`,
          entries: chunk.map((item) => ({ kind: 'book', item })),
        });
      }
    }
    return out;
  }, [grouped, visibleFolders, filteredBooks, groupSections, columns]);

  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const update = () => setScrollMargin(element.getBoundingClientRect().top + window.scrollY);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [rows.length, containerWidth, columns, searching, filterActive, currentId, sourceTab, group, preserveFolders]);

  const rowVirtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: (index) => (rows[index]?.type === 'header' ? 56 : rowHeight),
    overscan: 4,
    scrollMargin,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, columns, group, rowVirtualizer]);

  const openFolder = (folderId: string | null) => {
    setQuery('');
    setFilter('all');
    const search = {
      folder: folderId ?? '__root__',
      ...(sourceTab === 'local' ? { source: 'local' as const } : {}),
    };
    void navigate({ to: '/library', search });
  };

  const countForFolder = (folderId: string): number => {
    const known = bookCounts.byFolder.get(folderId) ?? 0;
    if (isRootView && folderId === '__root__') return bookCounts.uncategorized;
    return known;
  };

  const totalBooks = filteredBooks.length;
  const emptyTitle =
    sourceTab === 'local' && !flatMode && !searching && !filterActive && breadcrumbs.length === 0
      ? t('library.emptyLocal')
      : flatMode || searching || filterActive || breadcrumbs.length > 0
        ? t('library.empty')
        : t('library.emptyServer');

  // Animate only the grid area when the folder or source tab changes; the library page itself
  // stays put and changing the page/tab in the main navigation is not animated.
  const gridFolderId = currentId === '__root__' ? null : currentId;
  const gridKey = `${sourceTab}:${currentId}`;
  const gridNavRef = useRef<{
    initialised: boolean;
    sourceTab: 'jellyfin' | 'local';
    folderId: string | null;
    key: string;
    direction: PageTransitionDirection | null;
  }>({ initialised: false, sourceTab, folderId: null, key: '', direction: null });
  if (!gridNavRef.current.initialised) {
    gridNavRef.current = { initialised: true, sourceTab, folderId: gridFolderId, key: gridKey, direction: null };
  } else if (gridNavRef.current.key !== gridKey) {
    const previous = gridNavRef.current;
    let nextDirection: PageTransitionDirection | null = null;
    if (previous.sourceTab !== sourceTab) {
      nextDirection = previous.sourceTab === 'local' && sourceTab === 'jellyfin' ? 'forward' : 'back';
    } else if (previous.folderId !== gridFolderId) {
      nextDirection = getFolderTransitionDirection(
        previous.folderId,
        gridFolderId,
        (folderId) => folderById.get(folderId)?.parentId ?? null,
      );
    }
    gridNavRef.current = {
      initialised: true,
      sourceTab,
      folderId: gridFolderId,
      key: gridKey,
      direction: nextDirection,
    };
  }
  const gridDirection = gridNavRef.current.direction;

  return (
    <div className='flex flex-col gap-4'>
      <PageHeader
        title={t('library.title')}
        description={
          <div className='flex flex-wrap items-center gap-1.5'>
            <span className='inline-flex items-center whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)]'>
              {t('library.count', { count: totalBooks })}
            </span>
            <span className='inline-flex items-center whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)]'>
              {t('library.folderCount', { count: visibleFolders.length })}
            </span>
          </div>
        }
        actions={
          <>
            <Button
              variant='default'
              onClick={() => setUploadOpen(true)}
              aria-label={t('upload.button')}
              title={t('upload.button')}
              className='px-2.5 sm:px-3'
            >
              <Upload size={16} />
              <span className='hidden sm:inline'>{t('upload.button')}</span>
            </Button>
            {!localMode && (
              <RefreshButton loading={syncing} onClick={() => void refreshLibrary()} label={t('library.refresh')} />
            )}
          </>
        }
        mobileActions={mobileActions}
      />

      {hasLocal && (
        <div className='w-full sm:max-w-[360px]'>
          <SegmentedControl
            data={[
              { value: 'local', label: t('library.tabLocal') },
              { value: 'jellyfin', label: t('library.tabJellyfin') },
            ]}
            value={sourceTab}
            onChange={(next: 'local' | 'jellyfin') => {
              setSourceTab(next);
              void navigate({ to: '/library', search: next === 'local' ? { source: 'local' } : {} });
            }}
          />
        </div>
      )}

      {preserveFolders && !forceFlat && !searching && breadcrumbs.length > 0 && (
        <nav aria-label='Breadcrumbs' className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm'>
          {!breadcrumbs[0].isLibrary && (
            <span className='flex min-w-0 items-center gap-2'>
              <button
                type='button'
                onClick={() => openFolder(null)}
                className='flex min-w-0 items-center gap-2 text-[var(--muted)] transition hover:text-[var(--accent)]'
              >
                <Folder size={15} className='shrink-0' />
                <span className='max-w-[40vw] truncate'>{t('library.root')}</span>
              </button>
              <ChevronRight size={14} className='shrink-0 text-[var(--muted)]' />
            </span>
          )}
          {breadcrumbs.map((crumb, index) => {
            const last = index === breadcrumbs.length - 1;
            return (
              <span key={crumb.id} className='flex min-w-0 items-center gap-2'>
                {index > 0 && <ChevronRight size={14} className='shrink-0 text-[var(--muted)]' />}
                {last ? (
                  <span className='flex min-w-0 items-center gap-2 font-semibold'>
                    <Folder size={15} className='shrink-0 text-[var(--accent)]' />
                    <span className='max-w-[60vw] truncate'>{crumb.name}</span>
                  </span>
                ) : (
                  <button
                    type='button'
                    onClick={() => openFolder(crumb.id)}
                    className='flex min-w-0 items-center gap-2 text-[var(--muted)] transition hover:text-[var(--accent)]'
                  >
                    <Folder size={15} className='shrink-0' />
                    <span className='max-w-[40vw] truncate'>{crumb.name}</span>
                  </button>
                )}
              </span>
            );
          })}
        </nav>
      )}

      {!online && !localMode && sourceTab !== 'local' && (
        <p className='rounded-xl bg-[var(--default)] px-3 py-2 text-sm text-[var(--muted)]'>
          {t('library.offlineHint')}
        </p>
      )}

      <div className='flex flex-col gap-3'>
        <div className='grid gap-2 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_210px_200px]'>
          <div className='min-w-0 md:col-span-2 lg:col-span-1'>
            <TextInput
              aria-label={t('library.searchPlaceholder')}
              placeholder={t('library.searchPlaceholder')}
              value={query}
              onChange={(event: any) => setQuery(event.currentTarget.value)}
              leftSection={<Search size={16} />}
              rightSection={
                query ? (
                  <button
                    type='button'
                    aria-label={t('common.clear')}
                    onClick={() => setQuery('')}
                    className='text-[var(--muted)]'
                  >
                    <X size={16} />
                  </button>
                ) : undefined
              }
            />
          </div>
          <Select
            aria-label={t('library.sortOrder')}
            value={sort}
            onChange={(value: string | null) => value && setSort(value as SortId)}
            data={[
              { value: 'title', label: `${t('library.sortTitle')} (A–Z)` },
              { value: 'added', label: t('library.sortAdded') },
              { value: 'year', label: t('library.sortYear') },
              { value: 'author', label: t('library.sortAuthor') },
              { value: 'progress', label: t('library.sortProgress') },
            ]}
          />
          <Select
            aria-label={t('library.groupBy')}
            value={group}
            onChange={(value: string | null) => value && setGroup(value as GroupId)}
            data={[
              { value: 'none', label: t('library.groupNone') },
              { value: 'genre', label: t('library.groupGenre') },
              { value: 'author', label: t('library.groupAuthor') },
              { value: 'series', label: t('library.groupSeries') },
              { value: 'year', label: t('library.groupYear') },
              { value: 'format', label: t('library.groupFormat') },
            ]}
          />
        </div>

        <HScroll ariaLabel={t('library.formatFilter')} className='gap-1.5 py-0.5'>
          {FILTERS.map((option) => {
            const active = filter === option.id;
            return (
              <button
                key={option.id}
                type='button'
                onClick={() => setFilter(option.id)}
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition',
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                    : 'bg-[var(--default)] text-[var(--foreground)] hover:bg-[var(--default-hover)]',
                )}
              >
                {t(option.labelKey as any)}
              </button>
            );
          })}
        </HScroll>
      </div>

      <div ref={wrapperRef} className='w-full'>
        <div key={gridKey} className={cn('w-full', gridDirection && `ob-library-grid--${gridDirection}`)}>
          {rows.length === 0 ? (
            (syncing || !initialized) && items.length === 0 ? (
              <BookGridSkeleton columns={columns} rows={2} />
            ) : (
              <StateView
                icon={!grouped && isRootView && showFolderView ? <Folder size={26} /> : <Search size={26} />}
                title={emptyTitle}
                minHeight='calc(100dvh - 290px)'
                contained={false}
              />
            )
          ) : (
            <div ref={listRef} style={{ height: rowVirtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const row = rows[virtualRow.index];
                if (!row) return null;
                const rowStyle: React.CSSProperties = {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualRow.start - scrollMargin}px)`,
                };
                if (row.type === 'header') {
                  return (
                    <div
                      key={virtualRow.key}
                      data-index={virtualRow.index}
                      ref={rowVirtualizer.measureElement}
                      className='flex items-baseline justify-between gap-2 pb-3 pt-2'
                      style={rowStyle}
                    >
                      <h2 className='min-w-0 truncate text-base font-bold sm:text-lg'>{row.title}</h2>
                      <span className='shrink-0 text-xs text-[var(--muted)]'>
                        {t('library.count', { count: row.count })}
                      </span>
                    </div>
                  );
                }
                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    className='ob-card-grid pb-5'
                    style={{ ...rowStyle, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
                  >
                    {row.entries.map((entry) =>
                      entry.kind === 'folder' ? (
                        <FolderCard
                          key={`folder-${entry.folder.id}`}
                          folder={entry.folder}
                          bookCount={countForFolder(entry.folder.id)}
                          onOpen={() => openFolder(entry.folder.id)}
                        />
                      ) : (
                        <BookCard
                          key={entry.item.id}
                          item={entry.item}
                          progress={progressMap.get(entry.item.id)}
                          download={downloadsMap.get(entry.item.id)}
                        />
                      ),
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <UploadBooksModal
        opened={uploadOpen}
        onClose={() => setUploadOpen(false)}
        defaultFolderId={sourceTab === 'local' && currentFolder?.source === 'local' ? currentFolder.id : null}
        onUploaded={() => {
          if (sourceTab !== 'local') {
            setSourceTab('local');
            void navigate({ to: '/library', search: { source: 'local' } });
          }
        }}
      />
    </div>
  );
}
