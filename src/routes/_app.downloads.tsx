import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookCover } from '../components/book-cover';
import { PageHeader } from '../components/page-header';
import { RefreshButton } from '../components/refresh-button';
import { StateView } from '../components/state-view';
import { StorageMeter } from '../components/storage-meter';
import { Button, Card, cn, Loader, Progress } from '../components/ui/core';
import {
  AlertTriangle,
  CircleCheck,
  CloudUpload,
  Database,
  Download,
  RefreshCw,
  Trash2,
  X,
} from '../components/ui/icon/index';
import { modals } from '../components/ui/modals';
import { notifications } from '../components/ui/notifications';
import { VirtualList } from '../components/virtual-list';
import { useAuth } from '../lib/app/auth';
import { removeBookFromCache } from '../lib/data/book-source';
import type { DownloadRow, ItemRow, QueueRow } from '../lib/data/db';
import { cancelDownload, deleteDownload, startDownload } from '../lib/data/downloads';
import { deleteLocalBook } from '../lib/data/local-library';
import { storageEstimate } from '../lib/data/opfs';
import { useDownloadsList, useItems, useQueueList } from '../lib/data/queries';
import { deviceStatusOf, formatBytes } from '../lib/data/status';
import { flushQueue } from '../lib/data/sync';
import { useBookCacheStates } from '../lib/data/use-book-cache';
import { useI18n } from '../lib/i18n/i18n';

export const Route = createFileRoute('/_app/downloads')({
  component: DownloadsPage,
});

function queueLabel(row: QueueRow, t: ReturnType<typeof useI18n>['t']): string {
  if (row.kind === 'favorite') return t('book.favorite');
  if (row.kind === 'played') return t('book.finished');
  if (row.kind === 'progress') {
    return t('book.percentRead', { percent: Math.round((JSON.parse(row.payload || '{}').percent || 0) * 100) });
  }
  return t('book.annotations');
}

type GridEntry =
  | { kind: 'download'; row: DownloadRow; item: ItemRow; outdated: boolean }
  | { kind: 'issue'; row: DownloadRow; item: ItemRow | undefined }
  | { kind: 'cache'; item: ItemRow }
  | { kind: 'local'; item: ItemRow };

type GridRow =
  { type: 'header'; key: string; title: string; count: number } | { type: 'items'; key: string; entries: GridEntry[] };

function itemMeta(item: ItemRow): string {
  return [item.authors[0], item.year ? String(item.year) : ''].filter(Boolean).join(' · ');
}

function DownloadsPage() {
  const { t } = useI18n();
  const { session, localMode, online, syncing, refreshLibrary, syncError } = useAuth();
  const downloads = useDownloadsList();
  const items = useItems();
  const queue = useQueueList();
  const cacheStates = useBookCacheStates(items);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const localBooks = useMemo(
    () => items.filter((item) => item.source === 'local').sort((a, b) => a.sortName.localeCompare(b.sortName)),
    [items],
  );

  useEffect(() => {
    let cancelled = false;
    void storageEstimate().then((next) => {
      if (!cancelled) setUsage(next);
    });
    return () => {
      cancelled = true;
    };
  }, [downloads.length]);

  const { outdated, onDevice, active, issues } = useMemo(() => {
    const outdatedRows: Array<{ row: DownloadRow; item: ItemRow }> = [];
    const onDeviceRows: Array<{ row: DownloadRow; item: ItemRow }> = [];
    const activeRows: DownloadRow[] = [];
    const issueRows: DownloadRow[] = [];
    for (const row of downloads) {
      const item = itemsById.get(row.itemId);
      const status = deviceStatusOf(row, item);
      if (row.status === 'downloading' || row.status === 'queued') activeRows.push(row);
      else if (status === 'outdated' && item) outdatedRows.push({ row, item });
      else if (status === 'available' && item) onDeviceRows.push({ row, item });
      else if (row.status === 'error' || row.status === 'missing') issueRows.push(row);
    }
    return { outdated: outdatedRows, onDevice: onDeviceRows, active: activeRows, issues: issueRows };
  }, [downloads, itemsById]);

  const cacheLoading = useMemo(() => {
    const activeIds = new Set(active.map((row) => row.itemId));
    const out: Array<{ item: ItemRow; progress: number | null }> = [];
    for (const item of items) {
      const state = cacheStates.get(item.id);
      if (state?.status === 'loading' && !activeIds.has(item.id)) {
        out.push({ item, progress: state.progress });
      }
    }
    return out;
  }, [items, cacheStates, active]);

  const cacheBooks = useMemo(() => {
    const blocked = new Set<string>();
    for (const entry of onDevice) blocked.add(entry.item.id);
    for (const entry of outdated) blocked.add(entry.item.id);
    for (const row of active) blocked.add(row.itemId);
    return items.filter((item) => cacheStates.get(item.id)?.status === 'cached' && !blocked.has(item.id));
  }, [items, cacheStates, onDevice, outdated, active]);

  const syncNow = async () => {
    if (!session) return;
    setSyncingNow(true);
    try {
      await flushQueue(session);
      await refreshLibrary();
    } finally {
      setSyncingNow(false);
    }
  };

  const mobileActions = !localMode
    ? [
        {
          id: 'refresh',
          label: t('downloads.syncNow'),
          icon: <RefreshCw size={20} />,
          onClick: () => void syncNow(),
          loading: syncing || syncingNow,
        },
      ]
    : undefined;

  const confirmRemove = (row: DownloadRow) => {
    modals.openConfirmModal({
      title: t('book.removeConfirmTitle'),
      children: <p className='text-sm text-[var(--muted)]'>{t('book.removeConfirmBody')}</p>,
      labels: { confirm: t('downloads.remove'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        void deleteDownload(row.itemId);
      },
    });
  };

  const startUpdate = async (row: DownloadRow) => {
    if (!session || !online) return;
    const item = itemsById.get(row.itemId);
    if (!item) return;
    try {
      await startDownload(session, item);
    } catch (error) {
      notifications.show({
        title: t('common.error'),
        message: error instanceof Error ? error.message : String(error),
        color: 'red',
      });
    }
  };

  const removeOne = (row: DownloadRow) => {
    void deleteDownload(row.itemId);
  };

  const confirmRemoveLocal = (item: ItemRow) => {
    modals.openConfirmModal({
      title: t('book.deleteLocalConfirmTitle'),
      children: <p className='text-sm text-[var(--muted)]'>{t('book.deleteLocalConfirmBody')}</p>,
      labels: { confirm: t('book.deleteLocal'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        void deleteLocalBook(item.id);
      },
    });
  };

  // Responsive grid of downloaded books.
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const hasAny =
    downloads.length > 0 ||
    active.length > 0 ||
    cacheLoading.length > 0 ||
    cacheBooks.length > 0 ||
    localBooks.length > 0;
  // Only our downloaded books count here; navigator.storage.estimate() reports the whole origin
  // (dev cache, other local apps, cover cache) and fluctuates wildly on mobile.
  const localUsedBytes = useMemo(() => localBooks.reduce((total, item) => total + (item.size || 0), 0), [localBooks]);
  const usedBytes = useMemo(
    () => [...onDevice, ...outdated].reduce((total, entry) => total + entry.row.bytes, 0) + localUsedBytes,
    [onDevice, outdated, localUsedBytes],
  );
  useLayoutEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const update = () =>
      setContainerWidth((previous) => (previous === element.clientWidth ? previous : element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasAny]);

  const columns = useMemo(() => {
    if (!containerWidth) return 3;
    const minColumn = containerWidth < 640 ? 104 : 126;
    const gap = 12;
    return Math.max(1, Math.floor((containerWidth + gap) / (minColumn + gap)));
  }, [containerWidth]);

  const rows = useMemo<GridRow[]>(() => {
    const sections: Array<{ title?: string; entries: GridEntry[] }> = [];
    if (onDevice.length > 0) {
      // When local books are present the page has two lists: Jellyfin downloads and local books.
      sections.push({
        title: localBooks.length > 0 ? 'Jellyfin' : undefined,
        entries: onDevice.map(({ row, item }) => ({ kind: 'download', row, item, outdated: false })),
      });
    }
    if (outdated.length > 0) {
      sections.push({
        title: t('downloads.outdated'),
        entries: outdated.map(({ row, item }) => ({ kind: 'download', row, item, outdated: true })),
      });
    }
    if (issues.length > 0) {
      sections.push({
        title: t('downloads.issues'),
        entries: issues.map((row) => ({ kind: 'issue', row, item: itemsById.get(row.itemId) })),
      });
    }
    if (cacheBooks.length > 0) {
      sections.push({
        title: t('downloads.cacheTitle'),
        entries: cacheBooks.map((item) => ({ kind: 'cache', item })),
      });
    }
    if (localBooks.length > 0) {
      sections.push({
        title: t('downloads.localTitle'),
        entries: localBooks.map((item) => ({ kind: 'local', item })),
      });
    }
    const out: GridRow[] = [];
    for (const section of sections) {
      if (section.title) {
        out.push({
          type: 'header',
          key: `header-${section.title}`,
          title: section.title,
          count: section.entries.length,
        });
      }
      for (let index = 0; index < section.entries.length; index += columns) {
        out.push({
          type: 'items',
          key: `row-${section.title ?? 'on-device'}-${index}`,
          entries: section.entries.slice(index, index + columns),
        });
      }
    }
    return out;
  }, [onDevice, outdated, issues, cacheBooks, localBooks, itemsById, columns, t]);

  const pending = queue.length;
  const statusIcon = !online ? (
    <AlertTriangle size={18} />
  ) : pending > 0 ? (
    <CloudUpload size={18} />
  ) : (
    <CircleCheck size={18} />
  );
  const statusTitle = !online
    ? t('downloads.offline')
    : pending > 0
      ? t('downloads.pending', { count: pending })
      : t('downloads.synced');

  return (
    <div className='flex flex-col gap-4'>
      <PageHeader
        title={t('downloads.title')}
        actions={
          !localMode ? (
            <RefreshButton
              loading={syncing || syncingNow}
              onClick={() => void syncNow()}
              label={t('downloads.syncNow')}
            />
          ) : undefined
        }
        mobileActions={mobileActions}
      />

      {localMode ? (
        <Card withBorder p='md' radius='md'>
          <div className='flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6'>
            <div className='flex min-w-0 flex-1 items-center gap-3'>
              <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]'>
                <Database size={18} />
              </span>
              <div className='min-w-0 flex-1'>
                <div className='truncate text-sm font-semibold leading-tight'>{t('downloads.localTitle')}</div>
                <p className='mt-1 text-xs text-[var(--muted)]'>{t('downloads.localHint')}</p>
              </div>
            </div>
            <StorageMeter used={localUsedBytes} quota={usage?.quota ?? 0} className='sm:w-[260px] sm:shrink-0' />
          </div>
        </Card>
      ) : (
        <Card withBorder p='md' radius='md'>
          <div className='flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6'>
            <div className='flex min-w-0 flex-1 items-center gap-3'>
              <span
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                  !online
                    ? 'bg-[var(--warning-soft,rgba(217,119,6,0.14))] text-[var(--warning,#b45309)]'
                    : 'bg-[var(--accent-soft)] text-[var(--accent)]',
                )}
              >
                {statusIcon}
              </span>
              <div className='min-w-0 flex-1'>
                <div className='truncate text-sm font-semibold leading-tight'>{statusTitle}</div>
                {!online && <p className='mt-1 text-xs text-[var(--muted)]'>{t('downloads.offlineHint')}</p>}
              </div>
            </div>
            <StorageMeter used={usedBytes} quota={usage?.quota ?? 0} className='sm:w-[260px] sm:shrink-0' />
          </div>
          {syncError && (
            <div className='mt-3 text-xs text-[var(--danger)]'>{t('downloads.syncError', { message: syncError })}</div>
          )}
        </Card>
      )}

      {!hasAny ? (
        <StateView
          icon={localMode ? <Database size={26} /> : <Download size={26} />}
          title={localMode ? t('downloads.localEmpty') : t('downloads.empty')}
          minHeight='calc(100dvh - 290px)'
          contained={false}
        />
      ) : (
        <>
          {(active.length > 0 || cacheLoading.length > 0) && (
            <Card withBorder p='md' radius='md'>
              <div className='flex flex-col divide-y divide-[var(--separator)]'>
                {active.map((row) => {
                  const item = itemsById.get(row.itemId);
                  return (
                    <div key={row.itemId} className='flex items-center gap-3 py-2.5 first:pt-0 last:pb-0'>
                      {item ? (
                        <Link to='/book/$bookId' params={{ bookId: item.id }} className='w-9 shrink-0'>
                          <BookCover item={item} width={90} className='ob-cover-thumb' />
                        </Link>
                      ) : null}
                      <div className='min-w-0 flex-1'>
                        <div className='truncate text-sm font-semibold'>{item?.name ?? row.fileName}</div>
                        <div className='mt-1.5 flex items-center gap-2'>
                          <Progress value={Math.round(row.progress * 100)} className='flex-1' />
                          <span className='text-xs tabular-nums text-[var(--muted)]'>
                            {Math.round(row.progress * 100)}%
                          </span>
                        </div>
                      </div>
                      <Button
                        variant='light'
                        color='red'
                        onClick={() => cancelDownload(row.itemId)}
                        aria-label={t('common.cancel')}
                        title={t('common.cancel')}
                      >
                        <X size={16} />
                      </Button>
                    </div>
                  );
                })}
                {cacheLoading.map(({ item, progress }) => (
                  <div key={`cache-${item.id}`} className='flex items-center gap-3 py-2.5 first:pt-0 last:pb-0'>
                    <Link to='/book/$bookId' params={{ bookId: item.id }} className='w-9 shrink-0'>
                      <BookCover item={item} width={90} className='ob-cover-thumb' />
                    </Link>
                    <div className='min-w-0 flex-1'>
                      <div className='truncate text-sm font-semibold'>{item.name}</div>
                      <div className='mt-1.5 flex items-center gap-2'>
                        <Progress value={progress !== null ? Math.round(progress * 100) : 0} className='flex-1' />
                        <span className='text-xs tabular-nums text-[var(--muted)]'>
                          {t('downloads.cacheLabel')}
                          {progress !== null ? ` ${Math.round(progress * 100)}%` : '…'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <div ref={wrapperRef} className='w-full'>
            {rows.map((row) =>
              row.type === 'header' ? (
                <div key={row.key} className='flex items-center gap-2 pb-3 pt-2'>
                  <h2
                    className={cn(
                      'min-w-0 truncate text-base font-bold sm:text-lg',
                      row.title === t('downloads.outdated') && 'text-[var(--warning,#b45309)]',
                      row.title === t('downloads.issues') && 'text-[var(--danger)]',
                    )}
                  >
                    {row.title}
                  </h2>
                  <span className='inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)]'>
                    {t('library.count', { count: row.count })}
                  </span>
                </div>
              ) : (
                <div
                  key={row.key}
                  className='ob-downloads-grid pb-5'
                  style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
                >
                  {row.entries.map((entry) =>
                    entry.kind === 'download' ? (
                      <DownloadGridCard
                        key={entry.row.itemId}
                        entry={entry}
                        online={online}
                        onUpdate={() => void startUpdate(entry.row)}
                        onRemove={() => confirmRemove(entry.row)}
                        t={t}
                      />
                    ) : entry.kind === 'cache' ? (
                      <CacheGridCard
                        key={entry.item.id}
                        item={entry.item}
                        onRemove={() => removeBookFromCache(entry.item)}
                        t={t}
                      />
                    ) : entry.kind === 'local' ? (
                      <LocalGridCard
                        key={entry.item.id}
                        item={entry.item}
                        onRemove={() => confirmRemoveLocal(entry.item)}
                        t={t}
                      />
                    ) : (
                      <IssueGridCard
                        key={entry.row.itemId}
                        entry={entry}
                        online={online}
                        onRetry={() => void startUpdate(entry.row)}
                        onRemove={() => removeOne(entry.row)}
                        t={t}
                      />
                    ),
                  )}
                </div>
              ),
            )}
          </div>

          {pending > 0 && (
            <section className='flex flex-col gap-2'>
              <h2 className='text-base font-bold'>{t('downloads.queueTitle')}</h2>
              <Card withBorder p='md' radius='md'>
                <VirtualList
                  items={queue}
                  estimateSize={40}
                  getKey={(row) => row.id}
                  className='max-h-[40dvh]'
                  renderItem={(row) => (
                    <div className='flex items-center gap-2 border-b border-[var(--separator)] py-2 text-sm last:border-b-0'>
                      {row.attempts > 0 ? (
                        <AlertTriangle size={15} className='shrink-0 text-[var(--warning,#b45309)]' />
                      ) : (
                        <Loader size={15} color='current' className='shrink-0 text-[var(--muted)]' />
                      )}
                      <span className='min-w-0 flex-1 truncate'>
                        {itemsById.get(row.itemId)?.name ?? row.itemId} — {queueLabel(row, t)}
                      </span>
                      {row.lastError && (
                        <span className='max-w-[45%] truncate text-xs text-[var(--danger)]'>{row.lastError}</span>
                      )}
                    </div>
                  )}
                />
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function DownloadGridCard({
  entry,
  online,
  onUpdate,
  onRemove,
  t,
}: {
  entry: { row: DownloadRow; item: ItemRow; outdated: boolean };
  online: boolean;
  onUpdate: () => void;
  onRemove: () => void;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { row, item, outdated } = entry;
  const meta = itemMeta(item);
  return (
    <div className='ob-downloads-card group'>
      <Link to='/book/$bookId' params={{ bookId: item.id }} className='block'>
        <BookCover item={item} badge={outdated ? 'outdated' : null} />
      </Link>
      <Link
        to='/book/$bookId'
        params={{ bookId: item.id }}
        className='ob-clamp-2 min-w-0 px-0.5 pt-1.5 text-sm font-semibold leading-snug hover:underline'
      >
        {item.name}
      </Link>
      <div className='min-w-0 px-0.5 pt-0.5 text-xs leading-4 text-[var(--muted)]'>
        {meta ? <div className='truncate'>{meta}</div> : null}
      </div>
      <div className='flex items-center justify-between gap-1 px-0.5 pt-1.5'>
        <span className='min-w-0 truncate text-xs tabular-nums text-[var(--muted)]'>{formatBytes(row.bytes)}</span>
        <div className='flex shrink-0 items-center gap-0.5'>
          {outdated && (
            <button
              type='button'
              onClick={onUpdate}
              disabled={!online}
              aria-label={t('downloads.update')}
              title={t('downloads.update')}
              className='inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)] disabled:opacity-50'
            >
              <RefreshCw size={13} />
              <span className='hidden sm:inline'>{t('downloads.update')}</span>
            </button>
          )}
          <button
            type='button'
            aria-label={t('downloads.remove')}
            title={t('downloads.remove')}
            onClick={onRemove}
            className='inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] shadow-sm transition hover:border-[var(--danger)] hover:text-[var(--danger)]'
          >
            <Trash2 size={15} className='shrink-0' />
          </button>
        </div>
      </div>
    </div>
  );
}

function CacheGridCard({
  item,
  onRemove,
  t,
}: {
  item: ItemRow;
  onRemove: () => void;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const meta = itemMeta(item);
  return (
    <div className='ob-downloads-card group'>
      <Link to='/book/$bookId' params={{ bookId: item.id }} className='block'>
        <BookCover item={item} badge='cached' />
      </Link>
      <Link
        to='/book/$bookId'
        params={{ bookId: item.id }}
        className='ob-clamp-2 min-w-0 px-0.5 pt-1.5 text-sm font-semibold leading-snug hover:underline'
      >
        {item.name}
      </Link>
      <div className='min-w-0 px-0.5 pt-0.5 text-xs leading-4 text-[var(--muted)]'>
        {meta ? <div className='truncate'>{meta}</div> : null}
      </div>
      <div className='flex items-center justify-between gap-1 px-0.5 pt-1.5'>
        <span className='min-w-0 truncate text-xs font-medium text-[var(--accent)]'>{t('status.cached')}</span>
        <button
          type='button'
          aria-label={t('downloads.cacheRemove')}
          title={t('downloads.cacheRemove')}
          onClick={onRemove}
          className='inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] shadow-sm transition hover:border-[var(--danger)] hover:text-[var(--danger)]'
        >
          <Trash2 size={15} className='shrink-0' />
        </button>
      </div>
    </div>
  );
}

function LocalGridCard({
  item,
  onRemove,
  t,
}: {
  item: ItemRow;
  onRemove: () => void;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const meta = itemMeta(item);
  return (
    <div className='ob-downloads-card group'>
      <Link to='/book/$bookId' params={{ bookId: item.id }} className='block'>
        <BookCover item={item} />
      </Link>
      <Link
        to='/book/$bookId'
        params={{ bookId: item.id }}
        className='ob-clamp-2 min-w-0 px-0.5 pt-1.5 text-sm font-semibold leading-snug hover:underline'
      >
        {item.name}
      </Link>
      <div className='min-w-0 px-0.5 pt-0.5 text-xs leading-4 text-[var(--muted)]'>
        {meta ? <div className='truncate'>{meta}</div> : null}
      </div>
      <div className='flex items-center justify-between gap-1 px-0.5 pt-1.5'>
        <span className='min-w-0 truncate text-xs tabular-nums text-[var(--muted)]'>{formatBytes(item.size)}</span>
        <button
          type='button'
          aria-label={t('downloads.remove')}
          title={t('downloads.remove')}
          onClick={onRemove}
          className='inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] shadow-sm transition hover:border-[var(--danger)] hover:text-[var(--danger)]'
        >
          <Trash2 size={15} className='shrink-0' />
        </button>
      </div>
    </div>
  );
}

function IssueGridCard({
  entry,
  online,
  onRetry,
  onRemove,
  t,
}: {
  entry: { row: DownloadRow; item: ItemRow | undefined };
  online: boolean;
  onRetry: () => void;
  onRemove: () => void;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { row, item } = entry;
  return (
    <div className='ob-downloads-card group'>
      {item ? (
        <Link to='/book/$bookId' params={{ bookId: item.id }} className='block'>
          <BookCover item={item} />
        </Link>
      ) : (
        <div className='ob-cover'>
          <div className='ob-cover-fallback items-center justify-center gap-2'>
            <AlertTriangle size={26} className='text-[var(--danger)]' />
            <span className='ob-cover-title text-center text-xs'>{row.fileName}</span>
          </div>
        </div>
      )}
      <div className='ob-clamp-2 min-w-0 px-0.5 pt-1.5 text-sm font-semibold leading-snug'>
        {item?.name ?? row.fileName}
      </div>
      <div className='min-w-0 truncate px-0.5 pt-0.5 text-xs leading-4 text-[var(--danger)]'>
        {row.status === 'missing' ? t('status.missing') : (row.error ?? t('status.error'))}
      </div>
      <div className='flex items-center justify-end gap-0.5 px-0.5 pt-1.5'>
        <button
          type='button'
          onClick={onRetry}
          disabled={!online || !item}
          aria-label={t('common.retry')}
          title={t('common.retry')}
          className='inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent-soft)] disabled:opacity-50'
        >
          <RefreshCw size={13} />
          <span className='hidden sm:inline'>{t('common.retry')}</span>
        </button>
        <button
          type='button'
          aria-label={t('downloads.remove')}
          title={t('downloads.remove')}
          onClick={onRemove}
          className='inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] shadow-sm transition hover:border-[var(--danger)] hover:text-[var(--danger)]'
        >
          <Trash2 size={15} className='shrink-0' />
        </button>
      </div>
    </div>
  );
}
