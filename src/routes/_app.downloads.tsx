import { createFileRoute, Link } from '@tanstack/react-router';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { Button, Card, cn, Progress } from '@ui/core';
import { modals } from '@ui/modals';
import { notifications } from '@ui/notifications';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BookCover } from '../components/BookCover';
import { PageHeader } from '../components/PageHeader';
import { RefreshButton } from '../components/RefreshButton';
import { StateView } from '../components/StateView';
import { StorageBattery } from '../components/StorageBattery';
import {
  AlertTriangle,
  CircleCheck,
  CloudUpload,
  Download,
  LoaderCircle,
  RefreshCw,
  Trash2,
  X,
} from '../components/ui/icon';
import { VirtualList } from '../components/VirtualList';
import { useAuth } from '../lib/auth';
import type { DownloadRow, ItemRow, QueueRow } from '../lib/db';
import { cancelDownload, deleteDownload, startDownload } from '../lib/downloads';
import { useI18n } from '../lib/i18n';
import { storageEstimate } from '../lib/opfs';
import { useDownloadsList, useItems, useQueueList } from '../lib/queries';
import { deviceStatusOf, formatBytes, formatDateTime } from '../lib/status';
import { flushQueue } from '../lib/sync';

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
  | { kind: 'issue'; row: DownloadRow; item: ItemRow | undefined };

type GridRow =
  { type: 'header'; key: string; title: string; count: number } | { type: 'items'; key: string; entries: GridEntry[] };

function DownloadsPage() {
  const { t, locale } = useI18n();
  const { session, online, syncing, refreshLibrary, syncError, lastSyncAt } = useAuth();
  const downloads = useDownloadsList();
  const items = useItems();
  const queue = useQueueList();
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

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

  const removeAll = () => {
    modals.openConfirmModal({
      title: t('downloads.deleteAll'),
      children: <p className='text-sm text-[var(--muted)]'>{t('downloads.deleteAllConfirm')}</p>,
      labels: { confirm: t('common.delete'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        for (const row of downloads) void deleteDownload(row.itemId);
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

  // Responsive grid of downloaded books.
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const hasAny = downloads.length > 0 || active.length > 0;
  // Only our downloaded books count here; navigator.storage.estimate() reports the whole origin
  // (dev cache, other local apps, cover cache) and fluctuates wildly on mobile.
  const usedBytes = useMemo(
    () => [...onDevice, ...outdated].reduce((total, entry) => total + entry.row.bytes, 0),
    [onDevice, outdated],
  );
  useEffect(() => {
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

  const columnWidth = containerWidth ? (containerWidth - 12 * (columns - 1)) / columns : 126;
  const rowHeight = Math.round(columnWidth * 1.5 + 104);

  const rows = useMemo<GridRow[]>(() => {
    const sections: Array<{ title?: string; entries: GridEntry[] }> = [];
    if (onDevice.length > 0) {
      // The page itself is called "On device", so this main section needs no duplicate heading.
      sections.push({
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
  }, [onDevice, outdated, issues, itemsById, columns, t]);

  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;
    const update = () => setScrollMargin(element.getBoundingClientRect().top + window.scrollY);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [rows.length, containerWidth, columns]);

  const rowVirtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: (index) => (rows[index]?.type === 'header' ? 56 : rowHeight),
    overscan: 4,
    scrollMargin,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, columns, rowVirtualizer]);

  const pending = queue.length;
  const isSynced = online && pending === 0 && !syncError;

  const storageLabel =
    usage && usage.quota > 0
      ? t('downloads.storageUsed', { used: formatBytes(usedBytes), quota: formatBytes(usage.quota) })
      : t('downloads.storageUnknown');

  return (
    <div className='flex flex-col gap-4'>
      <PageHeader
        title={t('downloads.title')}
        actions={
          <RefreshButton
            loading={syncing || syncingNow}
            onClick={() => void syncNow()}
            label={t('downloads.syncNow')}
          />
        }
      />

      {!online && (
        <div className='rounded-xl bg-[var(--warning-soft,rgba(217,119,6,0.14))] px-3 py-2 text-sm text-[var(--warning,#b45309)]'>
          {t('downloads.offlineHint')}
        </div>
      )}

      <div className='flex flex-col gap-2.5 rounded-2xl border border-[var(--separator)] bg-[var(--surface)] p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2'>
        <div className='flex min-w-0 flex-1 items-center gap-3'>
          <span
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
              isSynced ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-[var(--default)] text-[var(--muted)]',
            )}
          >
            {isSynced ? <CircleCheck size={17} /> : online ? <CloudUpload size={17} /> : <AlertTriangle size={17} />}
          </span>
          <div className='min-w-0 flex-1'>
            <div className='truncate text-sm font-semibold leading-tight'>
              {!online
                ? t('downloads.offline')
                : pending > 0
                  ? t('downloads.pending', { count: pending })
                  : t('downloads.synced')}
            </div>
            <div className='truncate text-xs text-[var(--muted)]'>
              {lastSyncAt
                ? t('downloads.lastSync', { time: formatDateTime(lastSyncAt, locale) })
                : t('downloads.neverSynced')}
            </div>
          </div>
          {downloads.length > 0 && (
            <Button
              variant='light'
              color='red'
              onClick={removeAll}
              aria-label={t('downloads.deleteAll')}
              title={t('downloads.deleteAll')}
              className='h-9 w-9 shrink-0 px-0 sm:w-auto sm:px-3'
            >
              <Trash2 size={15} className='shrink-0' />
              <span className='hidden sm:inline'>{t('downloads.deleteAll')}</span>
            </Button>
          )}
        </div>
        <div className='flex min-w-0 items-center gap-2 pl-11 text-xs text-[var(--muted)] sm:shrink-0 sm:pl-0'>
          {usage && usage.quota > 0 ? (
            <StorageBattery used={usedBytes} quota={usage.quota} label={storageLabel} />
          ) : (
            <span className='whitespace-nowrap'>{storageLabel}</span>
          )}
        </div>
        {syncError && (
          <div className='w-full text-xs text-[var(--danger)] sm:order-last sm:basis-full'>
            {t('downloads.syncError', { message: syncError })}
          </div>
        )}
      </div>

      {!hasAny ? (
        <StateView
          icon={<Download size={26} />}
          title={t('downloads.empty')}
          minHeight='calc(100dvh - 290px)'
          contained={false}
        />
      ) : (
        <>
          {active.length > 0 && (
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
              </div>
            </Card>
          )}

          <div ref={wrapperRef} className='w-full'>
            {rows.length > 0 && (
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
                        className='flex items-center gap-2 pb-3 pt-2'
                        style={rowStyle}
                      >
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
                    );
                  }
                  return (
                    <div
                      key={virtualRow.key}
                      data-index={virtualRow.index}
                      ref={rowVirtualizer.measureElement}
                      className='grid gap-x-3 pb-5'
                      style={{ ...rowStyle, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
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
                  );
                })}
              </div>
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
                        <LoaderCircle size={15} className='ob-spin shrink-0 text-[var(--muted)]' />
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
  return (
    <div className='group flex h-full min-w-0 flex-col gap-1.5'>
      <Link to='/book/$bookId' params={{ bookId: item.id }} className='block'>
        <BookCover item={item} badge={outdated ? 'outdated' : null} />
      </Link>
      <div className='min-w-0 px-0.5'>
        <Link
          to='/book/$bookId'
          params={{ bookId: item.id }}
          className='ob-clamp-2 text-sm font-semibold leading-snug hover:underline'
        >
          {item.name}
        </Link>
        <div className='mt-0.5 min-h-4 truncate text-xs text-[var(--muted)]'>
          {[item.authors[0], item.year ? String(item.year) : ''].filter(Boolean).join(' · ')}
        </div>
      </div>
      <div className='mt-auto flex items-center justify-between gap-1 px-0.5'>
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
    <div className='group flex h-full min-w-0 flex-col gap-1.5'>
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
      <div className='min-w-0 px-0.5'>
        <div className='ob-clamp-2 text-sm font-semibold leading-snug'>{item?.name ?? row.fileName}</div>
      </div>
      <div className='mt-auto flex items-center justify-between gap-1 px-0.5'>
        <span className='min-w-0 truncate text-xs text-[var(--danger)]'>
          {row.status === 'missing' ? t('status.missing') : (row.error ?? t('status.error'))}
        </span>
        <div className='flex shrink-0 items-center gap-0.5'>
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
    </div>
  );
}
