import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Button, Card, Progress } from '@ui/core';
import { modals } from '@ui/modals';
import { notifications } from '@ui/notifications';
import { useEffect, useMemo, useState } from 'react';
import { BookCover } from '../components/BookCover';
import { BookDetailSkeleton } from '../components/Skeleton';
import { StateView } from '../components/StateView';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookOpen,
  CircleCheck,
  CloudUpload,
  Download,
  Highlighter,
  LoaderCircle,
  StickyNote,
  Trash2,
} from '../components/ui/icon';
import { VirtualList } from '../components/VirtualList';
import { useAuth } from '../lib/auth';
import type { AnnotationRow } from '../lib/db';
import { cancelDownload, deleteDownload, saveFileToDevice, startDownload } from '../lib/downloads';
import { useI18n } from '../lib/i18n';
import { probeItemFileInfo } from '../lib/jellyfin/client';
import { extensionFor } from '../lib/jellyfin/types';
import { detectLanguage, languageLabel } from '../lib/language';
import { useAnnotationList, useDownloadsMap, useItems, useProgressMap, useQueueList } from '../lib/queries';
import { sanitizeOverview } from '../lib/sanitize';
import {
  deviceStatusOf,
  formatBytes,
  formatDateTime,
  isFinished,
  isReading,
  readPercent,
  timeAgo,
} from '../lib/status';
import { pullAnnotations, removeAnnotation, resetProgressLocal, setFavoriteLocal, setPlayedLocal } from '../lib/sync';

export const Route = createFileRoute('/_app/book/$bookId')({
  component: BookPage,
  pendingComponent: BookPagePending,
  pendingMs: 0,
  pendingMinMs: 0,
});

function BookPagePending() {
  return <BookDetailSkeleton />;
}

function BookPage() {
  const { bookId } = Route.useParams();
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const { session, online, initialized, syncing, refreshLibrary } = useAuth();
  const items = useItems();
  const progressMap = useProgressMap();
  const downloadsMap = useDownloadsMap();
  const annotations = useAnnotationList();
  const queue = useQueueList();
  const [savingFile, setSavingFile] = useState(false);
  const [probedFile, setProbedFile] = useState<{ size: number | null; path: string | null }>({
    size: null,
    path: null,
  });

  const item = items.find((row) => row.id === bookId);
  const progress = progressMap.get(bookId);
  const download = downloadsMap.get(bookId);
  const itemAnnotations = useMemo(
    () => annotations.filter((row) => row.itemId === bookId && !row.deleted).sort((a, b) => b.updatedAt - a.updatedAt),
    [annotations, bookId],
  );
  const pending = queue.filter((row) => row.itemId === bookId).length;

  useEffect(() => {
    if (!session || !online) return;
    void pullAnnotations(session, bookId);
  }, [session?.token, online, bookId]);

  // Some Jellyfin responses omit MediaSources (size/path); fetch the item details as a fallback.
  useEffect(() => {
    setProbedFile({ size: null, path: null });
    if (!item) return;
    const downloadedBytes = download?.status === 'done' ? download.bytes || download.size || 0 : 0;
    if ((item.size > 0 || downloadedBytes > 0) && item.path) return;
    if (!session || !online) return;
    const controller = new AbortController();
    let cancelled = false;
    void probeItemFileInfo(session, item.id, controller.signal)
      .then((info) => {
        if (!cancelled) setProbedFile(info);
      })
      .catch(() => {
        // Size/path remain optional metadata.
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [item?.id, item?.size, item?.path, download?.status, download?.bytes, download?.size, online, session?.token]);

  if (!item) {
    if (syncing || !initialized) {
      return <BookDetailSkeleton />;
    }
    return (
      <div className='flex flex-col gap-4'>
        <Button variant='light' onClick={() => void navigate({ to: '/library' })}>
          <ArrowLeft size={16} />
          {t('library.title')}
        </Button>
        <StateView
          icon={<BookOpen size={26} />}
          title={t('errors.notFound')}
          description={t('errors.notFoundHint')}
          actions={
            <Button variant='default' onClick={() => void refreshLibrary()}>
              {t('library.refresh')}
            </Button>
          }
        />
      </div>
    );
  }

  const percent = readPercent(progress, item);
  const status = deviceStatusOf(download, item);
  const finished = isFinished(percent);

  const openReader = () => {
    void navigate({
      to: '/read/$bookId',
      params: { bookId: item.id },
      search: progress?.location ? { loc: progress.location } : {},
    });
  };

  const handleDownload = async () => {
    if (!session) return;
    if (!online) {
      notifications.show({ title: t('downloads.offline'), message: t('downloads.offlineHint'), color: 'orange' });
      return;
    }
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

  const confirmRemove = () => {
    modals.openConfirmModal({
      title: t('book.removeConfirmTitle'),
      children: <p className='text-sm text-[var(--muted)]'>{t('book.removeConfirmBody')}</p>,
      labels: { confirm: t('book.deleteDownload'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => void deleteDownload(item.id),
    });
  };

  const handleSaveFile = async () => {
    if (!session) return;
    if (!online) {
      notifications.show({ title: t('downloads.offline'), message: t('downloads.offlineHint'), color: 'orange' });
      return;
    }
    setSavingFile(true);
    try {
      const outcome = await saveFileToDevice(session, item);
      if (outcome === 'saved') notifications.show({ title: t('book.savedFile'), color: 'green' });
      else notifications.show({ title: t('book.saveCanceled') });
    } catch (error) {
      notifications.show({
        title: t('common.error'),
        message: error instanceof Error ? error.message : String(error),
        color: 'red',
      });
    } finally {
      setSavingFile(false);
    }
  };

  const confirmDeleteAnnotation = (row: AnnotationRow) => {
    modals.openConfirmModal({
      title: t('book.deleteAnnotationConfirm'),
      labels: { confirm: t('common.delete'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => removeAnnotation(row.id, session),
    });
  };

  const downloadLabel = (() => {
    if (status === 'downloading' || status === 'queued') {
      return t('book.downloading', { percent: Math.round((download?.progress ?? 0) * 100) });
    }
    if (status === 'outdated') return t('book.updateDownload');
    if (status === 'error' || status === 'missing') return t('common.retry');
    return t('book.download');
  })();

  const overview = sanitizeOverview(item.overview);
  const language = detectLanguage({ name: item.name, overview: item.overview, language: item.language });
  const formatLabel = extensionFor(item.format, item).toUpperCase();
  const downloadedBytes = download?.status === 'done' ? download.bytes || download.size || 0 : 0;
  const fileSize = item.size || probedFile.size || downloadedBytes;
  const filePath = item.path || probedFile.path || '';

  const detailRows: Array<{ label: string; value: string }> = [
    { label: t('book.format'), value: formatLabel },
    { label: t('book.fileSize'), value: fileSize > 0 ? formatBytes(fileSize) : '—' },
    { label: t('book.year'), value: item.year ? String(item.year) : '—' },
    { label: t('book.added'), value: item.dateCreated ? formatDateTime(Date.parse(item.dateCreated), locale) : '—' },
  ];

  return (
    <div className='flex flex-col gap-5'>
      <div>
        <Button variant='light' onClick={() => void navigate({ to: '/library' })}>
          <ArrowLeft size={16} />
          {t('library.title')}
        </Button>
      </div>

      <Card withBorder p='lg' radius='md'>
        <div className='flex flex-col gap-5 sm:flex-row sm:items-start'>
          <div className='mx-auto w-[170px] shrink-0 sm:mx-0 sm:w-[190px]'>
            <BookCover
              item={item}
              width={480}
              badge={
                status === 'available'
                  ? 'onDevice'
                  : status === 'outdated'
                    ? 'outdated'
                    : status === 'downloading' || status === 'queued'
                      ? 'downloading'
                      : null
              }
            />
          </div>

          <div className='flex min-w-0 flex-1 flex-col gap-3'>
            <div className='min-w-0'>
              <h1 className='text-2xl font-bold leading-tight tracking-tight sm:text-3xl'>{item.name}</h1>
              <p className='mt-1 text-sm text-[var(--muted)]'>
                {item.authors.length > 0 ? item.authors.join(', ') : t('common.unknownAuthor')}
              </p>
            </div>

            <div className='flex flex-wrap gap-1.5 text-xs font-medium'>
              <span
                className='inline-flex items-center whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'
                title={t('book.format')}
              >
                {formatLabel}
              </span>
              {language && (
                <span className='inline-flex items-center whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'>
                  {t('book.language')}: {languageLabel(language, locale)}
                </span>
              )}
              {status === 'available' && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent)]'>
                  <CircleCheck size={13} />
                  {t('book.onDevice')}
                </span>
              )}
              {status === 'outdated' && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--warning-soft,rgba(217,119,6,0.14))] px-2.5 py-1 text-[var(--warning,#b45309)]'>
                  <CloudUpload size={13} />
                  {t('library.outdated')}
                </span>
              )}
              {status === 'missing' && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft,rgba(220,38,38,0.12))] px-2.5 py-1 text-[var(--danger)]'>
                  <AlertTriangle size={13} />
                  {t('status.missing')}
                </span>
              )}
              {pending > 0 && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'>
                  <LoaderCircle size={13} className='ob-spin' />
                  {t('book.pendingSync')}
                </span>
              )}
              {!pending && online && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'>
                  <CircleCheck size={13} />
                  {t('downloads.synced')}
                </span>
              )}
              {finished && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'>
                  <CircleCheck size={13} />
                  {t('book.finished')}
                </span>
              )}
              {isReading(percent) && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'>
                  {t('book.percentRead', { percent: Math.round(percent * 100) })}
                </span>
              )}
            </div>

            {percent > 0.005 && (
              <div className='flex flex-col gap-1'>
                <Progress
                  value={Math.round(percent * 100)}
                  aria-label={t('book.percentRead', { percent: Math.round(percent * 100) })}
                />
                <span className='text-xs text-[var(--muted)]'>
                  {t('book.percentRead', { percent: Math.round(percent * 100) })}
                  {progress?.chapter ? ` · ${progress.chapter}` : ''}
                </span>
              </div>
            )}

            <div className='flex flex-wrap items-center gap-2'>
              <Button onClick={openReader}>
                <BookOpen size={16} />
                {percent > 0.005 && !finished ? t('book.continue') : t('book.read')}
              </Button>

              {status === 'downloading' || status === 'queued' ? (
                <Button variant='default' onClick={() => cancelDownload(item.id)}>
                  <LoaderCircle size={16} className='ob-spin' />
                  {downloadLabel}
                </Button>
              ) : status !== 'available' ? (
                <Button variant='default' onClick={() => void handleDownload()} disabled={!online}>
                  <CloudUpload size={16} />
                  {downloadLabel}
                </Button>
              ) : null}

              {status === 'available' || status === 'outdated' ? (
                <Button variant='light' color='red' onClick={confirmRemove}>
                  <Trash2 size={16} />
                  {t('book.deleteDownload')}
                </Button>
              ) : null}

              <Button variant='default' loading={savingFile} disabled={!online} onClick={() => void handleSaveFile()}>
                <Download size={16} />
                {t('book.saveFile')}
              </Button>
            </div>

            <div className='flex flex-wrap items-center gap-2'>
              <Button
                variant={item.isFavorite ? 'filled' : 'default'}
                onClick={() => setFavoriteLocal(item.id, !item.isFavorite, session)}
                aria-pressed={item.isFavorite}
              >
                ★ {item.isFavorite ? t('book.favorite') : t('book.favoriteAdd')}
              </Button>
              <Button
                variant={finished ? 'filled' : 'default'}
                onClick={() => {
                  if (finished) {
                    setPlayedLocal(item.id, false, session);
                    resetProgressLocal(item.id, session);
                  } else {
                    setPlayedLocal(item.id, true, session);
                  }
                }}
                aria-pressed={finished}
              >
                <CircleCheck size={16} />
                {finished ? t('book.markUnread') : t('book.markFinished')}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {status === 'outdated' && (
        <div className='flex items-start gap-2 rounded-xl bg-[var(--warning-soft,rgba(217,119,6,0.14))] px-3 py-2.5 text-sm text-[var(--warning,#b45309)]'>
          <CloudUpload size={18} className='mt-0.5 shrink-0' />
          <span>{t('book.outdatedHint')}</span>
        </div>
      )}
      {status === 'missing' && (
        <div className='flex items-start gap-2 rounded-xl bg-[var(--danger-soft,rgba(220,38,38,0.12))] px-3 py-2.5 text-sm text-[var(--danger)]'>
          <AlertTriangle size={18} className='mt-0.5 shrink-0' />
          <span>{t('book.missingHint')}</span>
        </div>
      )}

      {overview.content && (
        <Card withBorder p='lg' radius='md'>
          <h2 className='mb-2 text-base font-bold'>{t('book.overview')}</h2>
          {overview.isHtml ? (
            // Sanitized in sanitizeOverview(): only safe formatting tags survive.
            <div
              className='ob-overview text-sm leading-relaxed text-[var(--foreground)]/90'
              // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized with DOMPurify
              dangerouslySetInnerHTML={{ __html: overview.content }}
            />
          ) : (
            <p className='whitespace-pre-line text-sm leading-relaxed text-[var(--foreground)]/90'>
              {overview.content}
            </p>
          )}
        </Card>
      )}

      <div className='grid gap-4 lg:grid-cols-2'>
        <Card withBorder p='lg' radius='md'>
          <h2 className='mb-3 text-base font-bold'>{t('book.details')}</h2>
          <dl className='divide-y divide-[var(--separator)] text-sm'>
            {detailRows.map((row) => (
              <div key={row.label} className='flex items-start justify-between gap-4 py-2 first:pt-0 last:pb-0'>
                <dt className='text-[var(--muted)]'>{row.label}</dt>
                <dd className='min-w-0 break-words text-right font-medium'>{row.value}</dd>
              </div>
            ))}
            {item.genres.length > 0 && (
              <div className='flex items-start justify-between gap-4 py-2 last:pb-0'>
                <dt className='text-[var(--muted)]'>{t('book.genres')}</dt>
                <dd className='text-right font-medium'>{item.genres.join(', ')}</dd>
              </div>
            )}
            {filePath && (
              <div className='py-2 last:pb-0'>
                <dt className='text-[var(--muted)]'>{t('book.path')}</dt>
                <dd className='mt-1 break-all font-mono text-xs leading-relaxed text-[var(--foreground)]/90'>
                  {filePath}
                </dd>
              </div>
            )}
          </dl>
          {download && download.status === 'done' && (
            <p className='mt-3 text-xs text-[var(--muted)]'>
              {t('downloads.onDevice')}: {timeAgo(download.downloadedAt, locale)} ·{' '}
              {extensionFor(item.format, item).toUpperCase()} · {formatBytes(download.bytes)}
            </p>
          )}
        </Card>

        <Card withBorder p='lg' radius='md'>
          <h2 className='mb-3 text-base font-bold'>{t('book.annotations')}</h2>
          {itemAnnotations.length === 0 ? (
            <p className='text-sm text-[var(--muted)]'>{t('book.noAnnotations')}</p>
          ) : (
            <VirtualList
              items={itemAnnotations}
              estimateSize={96}
              getKey={(row) => row.id}
              className='max-h-[420px]'
              renderItem={(row) => {
                const Icon = row.kind === 'bookmark' ? Bookmark : row.kind === 'highlight' ? Highlighter : StickyNote;
                return (
                  <div className='flex items-start gap-2.5 border-b border-[var(--separator)] py-2.5'>
                    <button
                      type='button'
                      className='min-w-0 flex-1 text-left'
                      onClick={() =>
                        void navigate({
                          to: '/read/$bookId',
                          params: { bookId: item.id },
                          search: { loc: row.location },
                        })
                      }
                    >
                      <div className='flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]'>
                        <Icon size={14} />
                        <span>
                          {row.kind === 'bookmark'
                            ? t('book.bookmarkAt')
                            : row.kind === 'highlight'
                              ? t('book.highlight')
                              : t('book.note')}
                        </span>
                        {row.chapter && <span>· {row.chapter}</span>}
                        {row.page ? <span>· {t('book.pageLabel', { page: row.page })}</span> : null}
                        {row.color && row.kind !== 'bookmark' && (
                          <span
                            className='ml-1 inline-block h-2.5 w-2.5 rounded-full'
                            style={{ background: row.color }}
                          />
                        )}
                      </div>
                      {row.text && <div className='mt-1 line-clamp-3 text-sm'>{row.text}</div>}
                      {row.note && (
                        <div className='mt-1 whitespace-pre-line text-sm italic text-[var(--muted)]'>{row.note}</div>
                      )}
                      <div className='mt-1 text-[11px] text-[var(--muted)]'>{timeAgo(row.updatedAt, locale)}</div>
                    </button>
                    <button
                      type='button'
                      aria-label={t('common.delete')}
                      className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--default)] hover:text-[var(--danger)]'
                      onClick={() => confirmDeleteAnnotation(row)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                );
              }}
            />
          )}
        </Card>
      </div>
    </div>
  );
}
