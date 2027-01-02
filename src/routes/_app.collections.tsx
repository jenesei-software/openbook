import { createFileRoute } from '@tanstack/react-router';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CollectionCard } from '../components/collection-card';
import { PageHeader } from '../components/page-header';
import { RefreshButton } from '../components/refresh-button';
import { BookGridSkeleton } from '../components/skeleton';
import { StateView } from '../components/state-view';
import { Button } from '../components/ui/core';
import { LayoutGrid, RefreshCw } from '../components/ui/icon/index';
import { useAuth } from '../lib/app/auth';
import { useSettingsStore } from '../lib/app/settings';
import { useVisibleCollections } from '../lib/data/queries';
import { useI18n } from '../lib/i18n/i18n';

export const Route = createFileRoute('/_app/collections')({
  component: CollectionsPage,
});

function CollectionsPage() {
  const { t } = useI18n();
  const { syncing, initialized, refreshLibrary, localMode } = useAuth();
  const { gridColumns } = useSettingsStore();
  const visibleCollections = useVisibleCollections();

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

  const rows = useMemo(() => {
    const out: (typeof visibleCollections)[] = [];
    for (let index = 0; index < visibleCollections.length; index += columns) {
      out.push(visibleCollections.slice(index, index + columns));
    }
    return out;
  }, [visibleCollections, columns]);

  const loading = (syncing || !initialized) && visibleCollections.length === 0;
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

  return (
    <div className='flex flex-col gap-5'>
      <PageHeader
        title={t('nav.collections')}
        description={
          visibleCollections.length > 0 ? (
            <span className='inline-flex items-center whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)]'>
              {t('collections.count', { count: visibleCollections.length })}
            </span>
          ) : undefined
        }
        actions={
          !localMode ? (
            <RefreshButton loading={syncing} onClick={() => void refreshLibrary()} label={t('library.refresh')} />
          ) : undefined
        }
        mobileActions={mobileActions}
      />

      <div ref={wrapperRef} className='w-full'>
        {loading ? (
          <BookGridSkeleton columns={columns} rows={2} />
        ) : visibleCollections.length === 0 ? (
          <StateView
            icon={<LayoutGrid size={26} />}
            title={t('collections.empty')}
            description={localMode ? undefined : t('collections.emptyHint')}
            actions={
              !localMode ? (
                <Button variant='default' onClick={() => void refreshLibrary()}>
                  {t('library.refresh')}
                </Button>
              ) : undefined
            }
            minHeight='calc(100dvh - 290px)'
            contained={false}
          />
        ) : (
          rows.map((row, rowIndex) => (
            <div
              key={rowIndex}
              className='ob-card-grid pb-5'
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            >
              {row.map(({ collection, count }) => (
                <CollectionCard key={collection.id} collection={collection} count={count} />
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
