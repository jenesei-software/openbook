import { createFileRoute, Link } from '@tanstack/react-router';
import { Button, Card, cn, Progress } from '@ui/core';
import { modals } from '@ui/modals';
import { notifications } from '@ui/notifications';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookCover } from '../components/BookCover';
import { PageHeader } from '../components/PageHeader';
import { RefreshButton } from '../components/RefreshButton';
import { StateView } from '../components/StateView';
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
import { deviceStatusOf, formatBytes } from '../lib/status';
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

function itemMeta(item: ItemRow): string {
  return [item.authors[0], item.year ? String(item.year) : ''].filter(Boolean).join(' · ');
}

function DownloadsPage() {
  const { t } = useI18n();
  const { session, online, syncing, refreshLibrary, syncError } = useAuth();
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

  const pending = queue.length;
  const storageRatio = usage && usage.quota > 0 ? Math.min(1, Math.max(0, usedBytes / usage.quota)) : 0;
  const storageFill = storageRatio > 0 ? Math.max(2, storageRatio * 100) : 0;
  const storageLow = storageRatio >= 0.9;
  const storageMedium = storageRatio >= 0.7 && !storageLow;
  const storagePercent =
    usage && usage.quota > 0
      ? storageRatio > 0 && storageRatio < 0.001
        ? '<0.1%'
        : `${Math.round(storageRatio * 100)}%`
      : null;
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
          <RefreshButton
            loading={syncing || syncingNow}
            onClick={() => void syncNow()}
            label={t('downloads.syncNow')}
          />
        }
      />

      <div className='rounded-2xl border border-[var(--separator)] bg-[var(--surface)] p-4'>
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
          <div className='min-w-0 sm:w-[260px] sm:shrink-0'>
            <div className='flex items-baseline justify-between gap-2 text-xs'>
              <span className='min-w-0 truncate text-[var(--muted)]'>
                {usage && usage.quota > 0
                  ? t('downloads.storageUsed', { used: formatBytes(usedBytes), quota: formatBytes(usage.quota) })
                  : t('downloads.storageUnknown')}
              </span>
              {storagePercent && (
                <span className='shrink-0 font-semibold tabular-nums text-[var(--foreground)]'>{storagePercent}</span>
              )}
            </div>
            {usage && usage.quota > 0 && (
              <div className='mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--default)]' aria-hidden='true'>
                <div
                  className='h-full rounded-full transition-[width] duration-700 ease-out'
                  style={{
                    width: `${storageFill}%`,
                    backgroundColor: storageLow
                      ? 'var(--danger,#dc2626)'
                      : storageMedium
                        ? 'var(--warning,#d97706)'
                        : 'var(--accent)',
                  }}
                />
              </div>
            )}
          </div>
        </div>
        {syncError && (
          <div className='mt-3 text-xs text-[var(--danger)]'>{t('downloads.syncError', { message: syncError })}</div>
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
                  className='grid items-start gap-x-3 pb-5'
                  style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
                >
                  {(() => {
                    const reserveMeta = row.entries.some(
                      (entry) => entry.kind === 'download' && itemMeta(entry.item).length > 0,
                    );
                    return row.entries.map((entry) =>
                      entry.kind === 'download' ? (
                        <DownloadGridCard
                          key={entry.row.itemId}
                          entry={entry}
                          reserveMeta={reserveMeta}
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
                    );
                  })()}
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
  reserveMeta,
  online,
  onUpdate,
  onRemove,
  t,
}: {
  entry: { row: DownloadRow; item: ItemRow; outdated: boolean };
  reserveMeta: boolean;
  online: boolean;
  onUpdate: () => void;
  onRemove: () => void;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { row, item, outdated } = entry;
  const meta = itemMeta(item);
  return (
    <div className='group flex min-w-0 flex-col gap-1.5'>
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
        {meta ? (
          <div className='mt-0.5 truncate text-xs text-[var(--muted)]'>{meta}</div>
        ) : reserveMeta ? (
          <div className='mt-0.5 min-h-4' aria-hidden='true' />
        ) : null}
      </div>
      <div className='flex items-center justify-between gap-1 px-0.5'>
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
    <div className='group flex min-w-0 flex-col gap-1.5'>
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
      <div className='flex items-center justify-between gap-1 px-0.5'>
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
