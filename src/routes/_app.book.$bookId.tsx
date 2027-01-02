import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { AnnotationItem } from '../components/annotation-item';
import { BookCover } from '../components/book-cover';
import { MobileTopBar } from '../components/mobile-top-bar';
import { BookDetailSkeleton } from '../components/skeleton';
import { StateView } from '../components/state-view';
import { Button, Card, Loader, Progress } from '../components/ui/core';
import { useMediaQuery } from '../components/ui/hooks';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CircleCheck,
  CloudUpload,
  Download,
  Trash2,
} from '../components/ui/icon/index';
import { modals } from '../components/ui/modals';
import { notifications } from '../components/ui/notifications';
import { VirtualList } from '../components/virtual-list';
import { useAuth } from '../lib/app/auth';
import { probeBookFileInfo } from '../lib/data/book-source';
import type { AnnotationRow } from '../lib/data/db';
import { cancelDownload, deleteDownload, saveFileToDevice, startDownload } from '../lib/data/downloads';
import { deleteLocalBook, saveLocalBookToDevice } from '../lib/data/local-library';
import { useAnnotationList, useDownloadsMap, useItems, useProgressMap, useQueueList } from '../lib/data/queries';
import { sanitizeOverview } from '../lib/data/sanitize';
import {
  deviceStatusOf,
  formatBytes,
  formatDateTime,
  isFinished,
  isReading,
  readPercent,
  timeAgo,
} from '../lib/data/status';
import {
  pullAnnotations,
  removeAnnotation,
  resetProgressLocal,
  setFavoriteLocal,
  setPlayedLocal,
} from '../lib/data/sync';
import { useBookCacheState } from '../lib/data/use-book-cache';
import { useI18n } from '../lib/i18n/i18n';
import { detectLanguage, languageLabel } from '../lib/i18n/language';
import { extensionFor } from '../lib/jellyfin/types';
import { isReflowableFormat } from '../reader/types';

export const Route = createFileRoute('/_app/book/$bookId')({
  component: BookPage,
  pendingComponent: BookPagePending,
});

function BookPagePending() {
  return <BookDetailSkeleton />;
}

function BookPage() {
  const { bookId } = Route.useParams();
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const router = useRouter();
  const { session, online, initialized, syncing, refreshLibrary } = useAuth();
  const items = useItems();
  const progressMap = useProgressMap();
  const downloadsMap = useDownloadsMap();
  const annotations = useAnnotationList();
  const queue = useQueueList();
  const [savingFile, setSavingFile] = useState(false);
  const isMobile = useMediaQuery('(max-width: 639px)');
  const [probedFile, setProbedFile] = useState<{ size: number | null; path: string | null }>({
    size: null,
    path: null,
  });

  const goBack = () => {
    if (router.history.canGoBack()) {
      router.history.back();
    } else {
      void navigate({ to: '/library', replace: true });
    }
  };

  const item = items.find((row) => row.id === bookId);
  const isLocal = item?.source === 'local';
  const cacheState = useBookCacheState(item);
  const progress = progressMap.get(bookId);
  const download = downloadsMap.get(bookId);
  const itemAnnotations = useMemo(
    () => annotations.filter((row) => row.itemId === bookId && !row.deleted).sort((a, b) => b.updatedAt - a.updatedAt),
    [annotations, bookId],
  );
  const pending = queue.filter((row) => row.itemId === bookId).length;

  useEffect(() => {
    if (!session || !online || isLocal) return;
    void pullAnnotations(session, bookId);
  }, [session?.token, online, bookId, isLocal]);

  // Warm the viewer route chunk before the user taps "Read" so the first open after a cold
  // start does not flash the router's full-page pending loader.
  useEffect(() => {
    void router.preloadRoute({ to: '/read/$bookId', params: { bookId } }).catch(() => undefined);
  }, [router, bookId]);

  // Some Jellyfin responses omit MediaSources (size/path); fetch the item details as a fallback.
  useEffect(() => {
    setProbedFile({ size: null, path: null });
    if (!item || item.source === 'local') return;
    const downloadedBytes = download?.status === 'done' ? download.bytes || download.size || 0 : 0;
    if ((item.size > 0 || downloadedBytes > 0) && item.path) return;
    if (!session || !online) return;
    const controller = new AbortController();
    let cancelled = false;
    void probeBookFileInfo(session, item.id, controller.signal)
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
        <MobileTopBar back={{ label: t('common.back'), onClick: goBack }} />
        <div className='hidden sm:block'>
          <Button variant='light' onClick={goBack}>
            <ArrowLeft size={16} />
            {t('common.back')}
          </Button>
        </div>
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
  const showCacheState =
    !isLocal && status !== 'available' && status !== 'outdated' && status !== 'downloading' && status !== 'queued';

  const openReader = async () => {
    try {
      await router.preloadRoute({ to: '/read/$bookId', params: { bookId: item.id } });
    } catch {
      // Navigation will show the pending state if preloading failed.
    }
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

  const confirmDeleteLocal = () => {
    modals.openConfirmModal({
      title: t('book.deleteLocalConfirmTitle'),
      children: <p className='text-sm text-[var(--muted)]'>{t('book.deleteLocalConfirmBody')}</p>,
      labels: { confirm: t('book.deleteLocal'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        void (async () => {
          await deleteLocalBook(item.id);
          void navigate({ to: '/library' });
        })();
      },
    });
  };

  const handleSaveFile = async () => {
    if (isLocal) {
      setSavingFile(true);
      try {
        await saveLocalBookToDevice(item);
        notifications.show({ title: t('book.localSavedFile'), color: 'green' });
      } catch (error) {
        notifications.show({
          title: t('common.error'),
          message: error instanceof Error ? error.message : String(error),
          color: 'red',
        });
      } finally {
        setSavingFile(false);
      }
      return;
    }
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

  const renderAnnotation = (row: AnnotationRow) => (
    <AnnotationItem
      key={row.id}
      row={row}
      showPage={!isReflowableFormat(item.format)}
      onOpen={() =>
        void navigate({
          to: '/read/$bookId',
          params: { bookId: item.id },
          search: { loc: row.location },
        })
      }
      onDelete={() => confirmDeleteAnnotation(row)}
    />
  );

  return (
    <div className='-mx-4 flex flex-col gap-5 sm:mx-0'>
      <MobileTopBar back={{ label: t('common.back'), onClick: goBack }} fullBleed={false} />
      <div className='hidden sm:block'>
        <Button variant='light' onClick={goBack}>
          <ArrowLeft size={16} />
          {t('common.back')}
        </Button>
      </div>

      <Card withBorder p='lg' radius='md' className='max-sm:!rounded-none max-sm:!border-0'>
        <div className='flex flex-col gap-5 sm:flex-row sm:items-start'>
          <div className='mx-auto w-[170px] shrink-0 sm:mx-0 sm:w-[190px]'>
            <BookCover
              item={item}
              width={480}
              badge={
                isLocal
                  ? null
                  : status === 'available'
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
              {!isReflowableFormat(item.format) && progress?.pageCount ? (
                <span className='inline-flex items-center whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'>
                  {t('book.pagesCount', { count: progress.pageCount })}
                </span>
              ) : null}
              {isLocal && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent)]'>
                  <BookOpen size={13} />
                  {t('book.local')}
                </span>
              )}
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
              {showCacheState && cacheState.status === 'loading' && (
                <span
                  className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent)]'
                  title={t('book.cacheLoadingHint')}
                >
                  <Loader size={13} color='current' />
                  {cacheState.progress !== null
                    ? t('book.cacheLoading', { percent: Math.round(cacheState.progress * 100) })
                    : t('book.cacheLoadingUnknown')}
                </span>
              )}
              {showCacheState && cacheState.status === 'cached' && (
                <span
                  className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent)]'
                  title={t('book.inCacheHint')}
                >
                  <Download size={13} />
                  {t('book.inCache')}
                </span>
              )}
              {showCacheState && cacheState.status === 'none' && (
                <span
                  className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'
                  title={t('book.notInCacheHint')}
                >
                  {t('book.notInCache')}
                </span>
              )}
              {pending > 0 && (
                <span className='inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[var(--default)] px-2.5 py-1 text-[var(--muted)]'>
                  <Loader size={13} color='current' />
                  {t('book.pendingSync')}
                </span>
              )}
              {!isLocal && !pending && online && session && (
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
                  {!isReflowableFormat(item.format) && progress?.page && progress?.pageCount
                    ? ` · ${t('book.pageOf', { page: progress.page, total: progress.pageCount })}`
                    : ''}
                  {progress?.chapter ? ` · ${progress.chapter}` : ''}
                </span>
              </div>
            )}

            <div className='flex flex-wrap items-center gap-2'>
              <Button onClick={openReader}>
                <BookOpen size={16} />
                {percent > 0.005 && !finished ? t('book.continue') : t('book.read')}
              </Button>

              {isLocal ? (
                <Button variant='light' color='red' onClick={confirmDeleteLocal}>
                  <Trash2 size={16} />
                  {t('book.deleteLocal')}
                </Button>
              ) : status === 'downloading' || status === 'queued' ? (
                <Button variant='default' onClick={() => cancelDownload(item.id)}>
                  <Loader size={16} color='current' />
                  {downloadLabel}
                </Button>
              ) : status !== 'available' ? (
                <Button variant='default' onClick={() => void handleDownload()} disabled={!online}>
                  <CloudUpload size={16} />
                  {downloadLabel}
                </Button>
              ) : null}

              {!isLocal &&
                (status === 'available' || status === 'outdated' ? (
                  <Button variant='light' color='red' onClick={confirmRemove}>
                    <Trash2 size={16} />
                    {t('book.deleteDownload')}
                  </Button>
                ) : null)}

              <Button
                variant='default'
                loading={savingFile}
                disabled={!isLocal && !online}
                onClick={() => void handleSaveFile()}
              >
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
        <div className='flex items-start gap-2 rounded-xl bg-[var(--warning-soft,rgba(217,119,6,0.14))] px-3 py-2.5 text-sm text-[var(--warning,#b45309)] max-sm:rounded-none max-sm:px-4'>
          <CloudUpload size={18} className='mt-0.5 shrink-0' />
          <span>{t('book.outdatedHint')}</span>
        </div>
      )}
      {status === 'missing' && (
        <div className='flex items-start gap-2 rounded-xl bg-[var(--danger-soft,rgba(220,38,38,0.12))] px-3 py-2.5 text-sm text-[var(--danger)] max-sm:rounded-none max-sm:px-4'>
          <AlertTriangle size={18} className='mt-0.5 shrink-0' />
          <span>{t('book.missingHint')}</span>
        </div>
      )}

      {overview.content && (
        <Card withBorder p='lg' radius='md' className='max-sm:!rounded-none max-sm:!border-0'>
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
        <Card withBorder p='lg' radius='md' className='max-sm:!rounded-none max-sm:!border-0'>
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

        <Card withBorder p='lg' radius='md' className='max-sm:!rounded-none max-sm:!border-0'>
          <h2 className='mb-3 text-base font-bold'>{t('book.annotations')}</h2>
          {itemAnnotations.length === 0 ? (
            <p className='text-sm text-[var(--muted)]'>{t('book.noAnnotations')}</p>
          ) : isMobile ? (
            // On mobile let the page scroll instead of showing a nested scrollbar inside the card.
            <div>{itemAnnotations.map(renderAnnotation)}</div>
          ) : (
            <VirtualList
              items={itemAnnotations}
              estimateSize={96}
              getKey={(row) => row.id}
              className='max-h-[420px]'
              renderItem={renderAnnotation}
            />
          )}
        </Card>
      </div>
    </div>
  );
}
