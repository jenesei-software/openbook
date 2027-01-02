import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookCard } from '../components/book-card';
import { MobileTopBar } from '../components/mobile-top-bar';
import { StateView } from '../components/state-view';
import { Button, Loader } from '../components/ui/core';
import { ArrowLeft, LayoutGrid } from '../components/ui/icon/index';
import { useAuth } from '../lib/app/auth';
import { useSettingsStore } from '../lib/app/settings';
import type { ItemRow } from '../lib/data/db';
import { useCollectionsList, useDownloadsMap, useItems, useProgressMap } from '../lib/data/queries';
import { useI18n } from '../lib/i18n/i18n';

export const Route = createFileRoute('/_app/collection/$collectionId')({
  component: CollectionPage,
});

function CollectionPage() {
  const { collectionId } = Route.useParams();
  const { t } = useI18n();
  const navigate = useNavigate();
  const router = useRouter();
  const { syncing, initialized, refreshLibrary } = useAuth();
  const { gridColumns } = useSettingsStore();
  const collections = useCollectionsList();
  const items = useItems();
  const progressMap = useProgressMap();
  const downloadsMap = useDownloadsMap();
  const collection = collections.find((row) => row.id === collectionId);
  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const books = useMemo(() => {
    const list: ItemRow[] = [];
    if (!collection) return list;
    for (const id of collection.itemIds) {
      const item = itemsById.get(id);
      if (item) list.push(item);
    }
    return list;
  }, [collection, itemsById]);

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
  }, [books.length]);

  const columns = useMemo(() => {
    if (gridColumns !== 'auto') return gridColumns;
    if (!containerWidth) return 2;
    const minColumn = containerWidth < 640 ? 100 : 126;
    const gap = 12;
    return Math.max(1, Math.floor((containerWidth + gap) / (minColumn + gap)));
  }, [gridColumns, containerWidth]);

  const columnWidth = containerWidth ? (containerWidth - 12 * (columns - 1)) / columns : 126;
  const rowHeight = Math.round(columnWidth * 1.5 + 66);

  const rows = useMemo(() => {
    const out: ItemRow[][] = [];
    for (let index = 0; index < books.length; index += columns) {
      out.push(books.slice(index, index + columns));
    }
    return out;
  }, [books, columns]);

  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const update = () => setScrollMargin(element.getBoundingClientRect().top + window.scrollY);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [rows.length, columns, collectionId, containerWidth]);

  const rowVirtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => rowHeight,
    overscan: 4,
    scrollMargin,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, columns, rowVirtualizer]);

  const goBack = () => {
    if (router.history.canGoBack()) router.history.back();
    else void navigate({ to: '/collections', replace: true });
  };

  if (!collection) {
    return (
      <div className='flex flex-col gap-4'>
        <MobileTopBar back={{ label: t('common.back'), onClick: goBack }} />
        <div className='hidden sm:block'>
          <Button variant='light' onClick={goBack}>
            <ArrowLeft size={16} />
            {t('common.back')}
          </Button>
        </div>
        {syncing || !initialized ? (
          <div className='flex min-h-[50vh] items-center justify-center'>
            <Loader size='lg' />
          </div>
        ) : (
          <StateView
            icon={<LayoutGrid size={26} />}
            title={t('errors.notFound')}
            description={t('errors.notFoundHint')}
            actions={
              <Button variant='default' onClick={() => void refreshLibrary()}>
                {t('library.refresh')}
              </Button>
            }
          />
        )}
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-5'>
      <MobileTopBar back={{ label: t('common.back'), onClick: goBack }} />
      <div className='hidden sm:block'>
        <Button variant='light' onClick={goBack}>
          <ArrowLeft size={16} />
          {t('common.back')}
        </Button>
      </div>

      <div className='min-w-0'>
        <h1 className='text-2xl font-bold tracking-tight sm:text-3xl'>{collection.name}</h1>
        <p className='mt-1 text-xs font-medium text-[var(--muted)]'>{t('library.count', { count: books.length })}</p>
        {collection.overview && (
          <p className='mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--foreground)]/90'>
            {collection.overview}
          </p>
        )}
      </div>

      <div ref={wrapperRef} className='w-full'>
        {books.length === 0 ? (
          <StateView icon={<LayoutGrid size={26} />} title={t('collection.empty')} minHeight='40vh' contained={false} />
        ) : (
          <div ref={listRef} style={{ height: rowVirtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              if (!row) return null;
              return (
                <div
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  className='ob-card-grid pb-5'
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start - scrollMargin}px)`,
                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  }}
                >
                  {row.map((item) => (
                    <BookCard
                      key={item.id}
                      item={item}
                      progress={progressMap.get(item.id)}
                      download={downloadsMap.get(item.id)}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
