import { createFileRoute, Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { BookCard } from '../components/book-card';
import { CollectionCard } from '../components/collection-card';
import { HScroll } from '../components/h-scroll';
import { PageHeader } from '../components/page-header';
import { RefreshButton } from '../components/refresh-button';
import { HomePageSkeleton, HomeSkeleton } from '../components/skeleton';
import { StateView } from '../components/state-view';
import { Button } from '../components/ui/core';
import { BookOpen, ChevronRight, RefreshCw, WifiOff } from '../components/ui/icon/index';
import { useAuth } from '../lib/app/auth';
import type { ItemRow, ProgressRow } from '../lib/data/db';
import { useDownloadsMap, useItems, useProgressMap, useVisibleCollections } from '../lib/data/queries';
import { isFinished, isReading, readPercent } from '../lib/data/status';
import { useI18n } from '../lib/i18n/i18n';
import type { FilterId, SortId } from './_app.library';

export const Route = createFileRoute('/_app/')({
  component: HomePage,
  pendingComponent: HomePagePending,
});

function HomePagePending() {
  return <HomePageSkeleton />;
}

function ShelfSection({
  title,
  items,
  total,
  search,
  progressMap,
  downloadsMap,
}: {
  title: string;
  items: ItemRow[];
  total?: number;
  search?: { filter?: FilterId; sort?: SortId; view?: 'flat'; source?: 'local' };
  progressMap: Map<string, ProgressRow>;
  downloadsMap: ReturnType<typeof useDownloadsMap>;
}) {
  if (items.length === 0) return null;
  return (
    <section className='min-w-0'>
      <div className='mb-3 flex items-center justify-between gap-2'>
        <h2 className='text-lg font-bold tracking-tight sm:text-xl'>{title}</h2>
        {total !== undefined && (total > items.length || search?.source === 'local') && (
          <Link
            to='/library'
            search={search}
            className='flex items-center gap-0.5 text-sm font-medium text-[var(--accent)]'
          >
            {total}
            <ChevronRight size={16} />
          </Link>
        )}
      </div>
      <HScroll grid ariaLabel={title} className='ob-shelf-grid pb-2'>
        {items.map((item) => (
          <BookCard
            key={item.id}
            item={item}
            progress={progressMap.get(item.id)}
            download={downloadsMap.get(item.id)}
            className='w-[132px] shrink-0 sm:w-[150px]'
          />
        ))}
      </HScroll>
    </section>
  );
}

function HomePage() {
  const { t } = useI18n();
  const { online, syncing, initialized, refreshLibrary, localMode } = useAuth();
  const items = useItems();
  const progressMap = useProgressMap();
  const downloadsMap = useDownloadsMap();
  const visibleCollections = useVisibleCollections();
  const mobileActions = !localMode
    ? [
        {
          id: 'refresh',
          label: t('library.refresh'),
          icon: <RefreshCw size={20} />,
          onClick: () => void refreshLibrary(),
          loading: syncing,
        },
      ]
    : undefined;

  const sections = useMemo(() => {
    const lastActivity = (item: ItemRow): number => {
      const local = progressMap.get(item.id)?.updatedAt ?? 0;
      const remote = item.lastPlayedDate ? Date.parse(item.lastPlayedDate) || 0 : 0;
      return Math.max(local, remote);
    };
    const localItems = items.filter((item) => item.source === 'local');
    const jellyfinItems = items.filter((item) => item.source !== 'local');
    const local = [...localItems].sort((a, b) => {
      const diff = lastActivity(b) - lastActivity(a);
      if (diff !== 0) return diff;
      return (b.dateCreated || '').localeCompare(a.dateCreated || '');
    });
    // Only books that are still being read: finished ("played" on the server or >= 99.5%) are excluded.
    const reading = jellyfinItems
      .filter((item) => !item.played && isReading(readPercent(progressMap.get(item.id), item)))
      .sort((a, b) => lastActivity(b) - lastActivity(a));
    // "Recently read" means recently *finished* books, most recently completed first.
    const recentlyRead = jellyfinItems
      .filter((item) => isFinished(readPercent(progressMap.get(item.id), item)))
      .sort((a, b) => lastActivity(b) - lastActivity(a));
    const recent = [...jellyfinItems].sort((a, b) => (b.dateCreated || '').localeCompare(a.dateCreated || ''));
    const localFavorites = localItems.filter((item) => item.isFavorite);
    const jellyfinFavorites = jellyfinItems.filter((item) => item.isFavorite);
    const favorites = [...localFavorites, ...jellyfinFavorites];
    return { local, reading, recentlyRead, recent, favorites };
  }, [items, progressMap]);

  if (!items.length) {
    return (
      <div className='flex flex-col gap-5'>
        <PageHeader
          title={t('home.greeting')}
          actions={
            !localMode ? (
              <RefreshButton loading={syncing} onClick={() => void refreshLibrary()} label={t('library.refresh')} />
            ) : undefined
          }
          mobileActions={mobileActions}
        />
        {localMode ? (
          <StateView
            icon={<BookOpen size={26} />}
            title={t('library.emptyLocal')}
            minHeight='calc(100dvh - 290px)'
            contained={false}
          />
        ) : !online ? (
          <StateView
            icon={<WifiOff size={26} />}
            title={t('downloads.offline')}
            description={t('library.offlineHint')}
            minHeight='calc(100dvh - 290px)'
            contained={false}
          />
        ) : syncing || !initialized ? (
          <HomeSkeleton />
        ) : (
          <StateView
            icon={<BookOpen size={26} />}
            title={t('library.emptyServer')}
            description={t('home.emptyRecent')}
            actions={
              <Button variant='default' onClick={() => void refreshLibrary()}>
                {t('library.refresh')}
              </Button>
            }
            minHeight='calc(100dvh - 290px)'
            contained={false}
          />
        )}
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-7'>
      <PageHeader
        title={t('home.greeting')}
        actions={
          !localMode ? (
            <RefreshButton loading={syncing} onClick={() => void refreshLibrary()} label={t('library.refresh')} />
          ) : undefined
        }
        mobileActions={mobileActions}
      />

      <ShelfSection
        title={t('home.favorites')}
        items={sections.favorites.slice(0, 12)}
        total={sections.favorites.length}
        search={{ filter: 'favorites' }}
        progressMap={progressMap}
        downloadsMap={downloadsMap}
      />

      {sections.local.length > 0 && (
        <ShelfSection
          title={t('nav.localLibrary')}
          items={sections.local.slice(0, 12)}
          total={sections.local.length}
          search={{ source: 'local' }}
          progressMap={progressMap}
          downloadsMap={downloadsMap}
        />
      )}

      {!localMode && visibleCollections.length > 0 && (
        <section className='min-w-0'>
          <div className='mb-3 flex items-center justify-between gap-2'>
            <h2 className='text-lg font-bold tracking-tight sm:text-xl'>{t('home.collections')}</h2>
            <Link to='/collections' className='flex items-center gap-0.5 text-sm font-medium text-[var(--accent)]'>
              {visibleCollections.length}
              <ChevronRight size={16} />
            </Link>
          </div>
          <HScroll grid ariaLabel={t('home.collections')} className='ob-shelf-grid pb-2'>
            {visibleCollections.map(({ collection, count }) => (
              <CollectionCard
                key={collection.id}
                collection={collection}
                count={count}
                className='w-[132px] shrink-0 sm:w-[150px]'
              />
            ))}
          </HScroll>
        </section>
      )}

      {!localMode && (
        <>
          {sections.reading.length > 0 ? (
            <ShelfSection
              title={t('home.continue')}
              items={sections.reading.slice(0, 12)}
              total={sections.reading.length}
              search={{ filter: 'reading' }}
              progressMap={progressMap}
              downloadsMap={downloadsMap}
            />
          ) : (
            <section>
              <h2 className='mb-2 text-lg font-bold tracking-tight sm:text-xl'>{t('home.continue')}</h2>
              <p className='text-sm text-[var(--muted)]'>{t('home.emptyContinue')}</p>
            </section>
          )}

          <ShelfSection
            title={t('home.recentlyRead')}
            items={sections.recentlyRead.slice(0, 12)}
            total={sections.recentlyRead.length}
            search={{ filter: 'finished' }}
            progressMap={progressMap}
            downloadsMap={downloadsMap}
          />

          <ShelfSection
            title={t('home.recent')}
            items={sections.recent.slice(0, 12)}
            total={sections.recent.length}
            search={{ sort: 'added', view: 'flat' }}
            progressMap={progressMap}
            downloadsMap={downloadsMap}
          />
        </>
      )}
    </div>
  );
}
