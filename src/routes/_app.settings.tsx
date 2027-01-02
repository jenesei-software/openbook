import { createFileRoute } from '@tanstack/react-router';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '../components/page-header';
import { StorageMeter } from '../components/storage-meter';
import { Button, Card, cn, SegmentedControl, Select, Switch } from '../components/ui/core';
import { Check, Download, HardDrive, LogOut, RefreshCw, Server, Trash2, Upload } from '../components/ui/icon/index';
import { modals } from '../components/ui/modals';
import { notifications } from '../components/ui/notifications';
import { useAuth } from '../lib/app/auth';
import {
  READER_FONT_STACKS,
  READER_THEMES,
  type ReaderFontId,
  type ReaderSettings,
  type ReaderThemeId,
  useSettingsStore,
} from '../lib/app/settings';
import {
  PRIMARY_COLOR_HEX,
  PRIMARY_COLORS,
  type PrimaryColor,
  THEME_PRESETS,
  type ThemePreset,
} from '../lib/app/theme';
import { getDb, wipeLocalData } from '../lib/data/db';
import { deleteDownload } from '../lib/data/downloads';
import { downloadLocalBackup, importLocalBackupText } from '../lib/data/local-backup';
import {
  deleteBookFile,
  deleteLocalStoredFile,
  listBookFiles,
  listLocalStoredFiles,
  requestPersistentStorage,
  storageEstimate,
} from '../lib/data/opfs';
import { useDownloadsList, useItems, useQueueList } from '../lib/data/queries';
import { deviceStatusOf, formatDateTime } from '../lib/data/status';
import { flushQueue } from '../lib/data/sync';
import { useI18n } from '../lib/i18n/i18n';

export const Route = createFileRoute('/_app/settings')({
  component: SettingsPage,
});

function SectionCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card withBorder p='lg' radius='md'>
      <h2 className='text-base font-bold'>{title}</h2>
      {description && <p className='mt-1 text-sm text-[var(--muted)]'>{description}</p>}
      <div className='mt-4'>{children}</div>
    </Card>
  );
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <span className='text-sm font-medium text-[var(--foreground)]'>{label}</span>
      {children}
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    // Reuses the exact HeroUI select trigger surface so the row matches neighbouring selects.
    // Clicking anywhere on the row toggles it, except clicks that land on the switch itself.
    // biome-ignore lint/a11y/noStaticElementInteractions: the switch inside remains the accessible control; clicking the row is a pointer convenience
    <div
      className='select__trigger flex w-full cursor-pointer items-center justify-between gap-4'
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('[data-slot="switch"]')) return;
        onChange(!checked);
      }}
    >
      <span className='min-w-0'>
        <span className='block'>{label}</span>
        {description && <span className='mt-0.5 block text-xs text-[var(--muted)]'>{description}</span>}
      </span>
      <Switch aria-label={label} checked={checked} onChange={onChange} />
    </div>
  );
}

function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const {
    appearance,
    autoSave,
    gridColumns,
    preserveFolders,
    readerDefaults,
    readerGlobal,
    updateAppearance,
    updateAutoSave,
    updateGridColumns,
    updatePreserveFolders,
    updateReaderDefaults,
    updateReaderGlobal,
  } = useSettingsStore();
  const { session, localMode, signOut, refreshLibrary, syncing, lastSyncAt, online, syncError } = useAuth();
  const items = useItems();
  const downloads = useDownloadsList();
  const queue = useQueueList();
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const importBackupRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void storageEstimate().then((next) => {
      if (cancelled) return;
      setUsage(next);
      const persistedPromise = navigator.storage?.persisted?.();
      if (persistedPromise) {
        void persistedPromise.then((value) => {
          if (!cancelled) setPersisted(value);
        });
      } else if (!cancelled) {
        setPersisted(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [downloads.length]);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const localBooksCount = useMemo(() => items.filter((item) => item.source === 'local').length, [items]);
  const usedBytes = useMemo(
    () =>
      downloads.reduce(
        (total, row) => (row.status === 'done' && itemsById.has(row.itemId) ? total + row.bytes : total),
        0,
      ),
    [downloads, itemsById],
  );
  const outdatedCount = useMemo(
    () => downloads.filter((row) => deviceStatusOf(row, itemsById.get(row.itemId)) === 'outdated').length,
    [downloads, itemsById],
  );

  const checkUpdates = async () => {
    setChecking(true);
    try {
      await refreshLibrary();
      setChecking(false);
      notifications.show({ title: t('settings.saved') });
    } finally {
      setChecking(false);
    }
  };

  const syncNow = async () => {
    if (!session) return;
    await flushQueue(session);
    await refreshLibrary();
  };

  const askPersistent = async () => {
    const result = await requestPersistentStorage();
    setPersisted(result);
    notifications.show({ title: result ? t('settings.saved') : t('common.error'), color: result ? 'green' : 'orange' });
  };

  const clearLocal = () => {
    modals.openConfirmModal({
      title: t('settings.clearData'),
      children: <p className='text-sm text-[var(--muted)]'>{t('settings.clearDataConfirmBody')}</p>,
      labels: { confirm: t('common.delete'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        void (async () => {
          const db = getDb();
          await wipeLocalData(db);
          const files = await listBookFiles();
          for (const name of files.keys()) await deleteBookFile(name);
          const localFiles = await listLocalStoredFiles();
          for (const name of localFiles.keys()) await deleteLocalStoredFile(name);
          if (session && online) await refreshLibrary();
          notifications.show({ title: t('settings.saved') });
        })();
      },
    });
  };

  const confirmRemoveAllDownloads = () => {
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

  const confirmDisconnect = () => {
    modals.openConfirmModal({
      title: t('settings.disconnectConfirmTitle'),
      children: <p className='text-sm text-[var(--muted)]'>{t('settings.disconnectConfirmBody')}</p>,
      labels: { confirm: t('settings.disconnect'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => void signOut(),
    });
  };

  const exportLocalBackup = () => {
    try {
      const backup = downloadLocalBackup();
      const annotations = backup.books.reduce((total, book) => total + book.annotations.length, 0);
      notifications.show({
        title: t('settings.localBackupExported'),
        message: t('settings.localBackupExportedStats', { books: backup.books.length, annotations }),
        color: 'green',
      });
    } catch {
      notifications.show({ title: t('common.error'), color: 'red' });
    }
  };

  const importLocalBackup = async (file: File) => {
    try {
      const result = importLocalBackupText(await file.text());
      notifications.show({
        title:
          result.matchedBooks > 0
            ? t('settings.localBackupImported', {
                annotations: result.annotations,
                progress: result.progress,
              })
            : t('settings.localBackupNoMatches'),
        message: result.skippedBooks > 0 ? t('settings.localBackupSkipped', { count: result.skippedBooks }) : undefined,
        color: result.matchedBooks > 0 ? 'green' : 'orange',
      });
    } catch {
      notifications.show({ title: t('settings.localBackupImportError'), color: 'red' });
    }
  };

  const readerPatch = (patch: Partial<ReaderSettings>) => updateReaderDefaults(patch);

  const readerRange = (
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (value: number) => void,
    ariaLabel: string,
  ) => (
    <input
      type='range'
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={ariaLabel}
      onChange={(event) => onChange(Number(event.currentTarget.value))}
      className='h-2 w-full cursor-pointer appearance-none rounded-full bg-[var(--default)] accent-[var(--accent)]'
    />
  );

  return (
    <div className='mx-auto flex w-full max-w-[860px] flex-col gap-5'>
      <PageHeader title={t('settings.title')} />

      <SectionCard title={t('settings.appearance')}>
        <div className='grid gap-x-6 gap-y-4 sm:grid-cols-2'>
          <Field label={t('settings.theme')}>
            <SegmentedControl
              data={[
                { value: 'auto', label: t('settings.themeAuto') },
                { value: 'light', label: t('settings.themeLight') },
                { value: 'dark', label: t('settings.themeDark') },
              ]}
              value={appearance.theme}
              onChange={(value: 'auto' | 'light' | 'dark') => updateAppearance({ theme: value })}
            />
          </Field>
          <Field label={t('settings.language')}>
            <SegmentedControl
              data={[
                { value: 'ru-RU', label: t('settings.languageRu') },
                { value: 'en-US', label: t('settings.languageEn') },
              ]}
              value={locale}
              onChange={(value: 'ru-RU' | 'en-US') => setLocale(value)}
            />
          </Field>
          <Field label={t('settings.themePreset')}>
            <Select
              value={appearance.themePreset}
              onChange={(value: string | null) => value && updateAppearance({ themePreset: value as ThemePreset })}
              data={THEME_PRESETS.map((preset) => ({
                value: preset,
                label: t(
                  preset === 'classic'
                    ? 'settings.presetClassic'
                    : preset === 'warm'
                      ? 'settings.presetWarm'
                      : preset === 'cool'
                        ? 'settings.presetCool'
                        : 'settings.presetTinted',
                ),
              }))}
            />
          </Field>
          <Field label={t('settings.gridColumns')}>
            <SegmentedControl
              data={[
                { value: 'auto', label: t('settings.gridAuto') },
                { value: 2, label: '2' },
                { value: 3, label: '3' },
                { value: 4, label: '4' },
                { value: 5, label: '5' },
                { value: 6, label: '6' },
              ]}
              value={gridColumns}
              onChange={(value: number | 'auto') => updateGridColumns(value)}
            />
          </Field>
          <ToggleRow
            label={t('settings.folders')}
            checked={preserveFolders}
            onChange={(value: boolean) => updatePreserveFolders(value)}
          />
          <Field label={t('settings.primaryColor')} className='sm:col-span-2'>
            <div className='flex flex-wrap gap-2'>
              {PRIMARY_COLORS.map((color: PrimaryColor) => (
                <button
                  key={color}
                  type='button'
                  aria-label={color}
                  title={color}
                  onClick={() => updateAppearance({ primaryColor: color })}
                  className='flex h-9 w-9 items-center justify-center rounded-full ring-offset-2 ring-offset-[var(--surface)] transition hover:scale-105'
                  style={{ background: PRIMARY_COLOR_HEX[color], color: '#fff' }}
                  data-selected={appearance.primaryColor === color}
                >
                  {appearance.primaryColor === color && <Check size={16} />}
                </button>
              ))}
            </div>
          </Field>
        </div>
      </SectionCard>

      <SectionCard
        title={t('settings.reader')}
        description={readerGlobal ? t('settings.readerHintGlobal') : t('settings.readerHintBooks')}
      >
        <div className='flex flex-col gap-4'>
          <ToggleRow
            label={t('settings.readerGlobal')}
            description={t('settings.readerGlobalHint')}
            checked={readerGlobal}
            onChange={updateReaderGlobal}
          />
          <div className='grid gap-x-6 gap-y-4 sm:grid-cols-2'>
            <Field label={t('reader.theme')}>
              <Select
                value={readerDefaults.theme}
                onChange={(value: string | null) => value && readerPatch({ theme: value as ReaderThemeId })}
                data={(Object.keys(READER_THEMES) as ReaderThemeId[]).map((id) => ({
                  value: id,
                  label: t(
                    id === 'original'
                      ? 'reader.themeOriginal'
                      : id === 'paper'
                        ? 'reader.themePaper'
                        : id === 'sepia'
                          ? 'reader.themeSepia'
                          : id === 'bold'
                            ? 'reader.themeBold'
                            : id === 'quiet'
                              ? 'reader.themeQuiet'
                              : 'reader.themeNight',
                  ),
                }))}
              />
            </Field>
            <Field label={t('reader.font')}>
              <Select
                value={readerDefaults.font}
                onChange={(value: string | null) => value && readerPatch({ font: value as ReaderFontId })}
                data={(Object.keys(READER_FONT_STACKS) as ReaderFontId[]).map((id) => ({
                  value: id,
                  label: t(
                    id === 'publisher'
                      ? 'reader.fontPublisher'
                      : id === 'serif'
                        ? 'reader.fontSerif'
                        : id === 'sans'
                          ? 'reader.fontSans'
                          : 'reader.fontMono',
                  ),
                }))}
              />
            </Field>
            <Field label={`${t('reader.fontSize')} · ${readerDefaults.fontSize}%`}>
              {readerRange(
                readerDefaults.fontSize,
                80,
                180,
                5,
                (value) => readerPatch({ fontSize: value }),
                t('reader.fontSize'),
              )}
            </Field>
            <Field label={`${t('reader.lineHeight')} · ${readerDefaults.lineHeight.toFixed(2)}`}>
              {readerRange(
                readerDefaults.lineHeight,
                1.2,
                2.2,
                0.05,
                (value) => readerPatch({ lineHeight: value }),
                t('reader.lineHeight'),
              )}
            </Field>
            <Field label={`${t('reader.margin')} · ${readerDefaults.margin}px`}>
              {readerRange(
                readerDefaults.margin,
                8,
                64,
                4,
                (value) => readerPatch({ margin: value }),
                t('reader.margin'),
              )}
            </Field>
            <Field label={t('reader.flow')}>
              <SegmentedControl
                data={[
                  { value: 'paged', label: t('reader.flowPaged') },
                  { value: 'scrolled', label: t('reader.flowScrolled') },
                ]}
                value={readerDefaults.flow}
                onChange={(value: 'paged' | 'scrolled') => readerPatch({ flow: value })}
              />
            </Field>
            <ToggleRow
              label={t('reader.justify')}
              checked={readerDefaults.justify}
              onChange={(value: boolean) => readerPatch({ justify: value })}
            />
            <ToggleRow
              label={t('reader.dim')}
              checked={readerDefaults.dim}
              onChange={(value: boolean) => readerPatch({ dim: value })}
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard title={t('settings.storage')} description={t('settings.storageHint')}>
        <div className='flex flex-col gap-3'>
          <ToggleRow
            label={t('settings.autoSave')}
            description={t('settings.autoSaveHint')}
            checked={autoSave}
            onChange={(value: boolean) => updateAutoSave(value)}
          />
          <StorageMeter used={usedBytes} quota={usage?.quota ?? 0} className='max-w-[420px]' />
          <div className='flex flex-wrap gap-2'>
            {!localMode && (
              <>
                <Button variant='default' loading={checking || syncing} onClick={() => void checkUpdates()}>
                  <RefreshCw size={16} />
                  {t('settings.checkUpdates')}
                </Button>
                <Button variant='default' onClick={() => void syncNow()} disabled={!online}>
                  <Download size={16} />
                  {t('downloads.syncNow')}
                </Button>
              </>
            )}
            <Button
              variant='default'
              loading={persisted === null}
              onClick={() => void askPersistent()}
              disabled={persisted === true}
            >
              <HardDrive size={16} />
              {persisted ? t('settings.persistentStorage') : t('settings.persistentRequest')}
            </Button>
            <Button variant='light' color='red' onClick={confirmRemoveAllDownloads} disabled={downloads.length === 0}>
              <Trash2 size={16} />
              {t('downloads.deleteAll')}
            </Button>
            <Button variant='light' color='red' onClick={clearLocal}>
              <Trash2 size={16} />
              {t('settings.clearData')}
            </Button>
          </div>
          <div className='rounded-xl bg-[var(--default)] px-3 py-2.5 text-sm'>
            {localMode
              ? t('downloads.localHint')
              : checking
                ? t('common.loading')
                : outdatedCount > 0
                  ? t('settings.updatedCount', { count: outdatedCount })
                  : downloads.length > 0
                    ? t('settings.upToDate')
                    : t('downloads.empty')}
          </div>
          {queue.length > 0 && (
            <p className='text-sm text-[var(--muted)]'>{t('downloads.pending', { count: queue.length })}</p>
          )}
          {syncError && (
            <p className='text-sm text-[var(--danger)]'>{t('downloads.syncError', { message: syncError })}</p>
          )}
        </div>
      </SectionCard>

      {localBooksCount > 0 && (
        <SectionCard title={t('settings.localBackup')} description={t('settings.localBackupHint')}>
          <div className='flex flex-wrap gap-2'>
            <Button variant='default' onClick={exportLocalBackup}>
              <Download size={16} />
              {t('settings.localBackupExport')}
            </Button>
            <Button variant='default' onClick={() => importBackupRef.current?.click()}>
              <Upload size={16} />
              {t('settings.localBackupImport')}
            </Button>
            <input
              ref={importBackupRef}
              type='file'
              accept='.json,application/json'
              className='hidden'
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void importLocalBackup(file);
              }}
            />
          </div>
        </SectionCard>
      )}

      <SectionCard title={t('settings.account')}>
        <div className='flex flex-col gap-3'>
          {localMode && !session ? (
            <>
              <p className='text-sm font-medium'>{t('nav.localLibrary')}</p>
              <p className='text-xs text-[var(--muted)]'>{t('auth.localHint')}</p>
              <div>
                <Button variant='default' onClick={() => void signOut()}>
                  <LogOut size={16} />
                  {t('settings.localSignIn')}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className='grid gap-2 text-sm sm:grid-cols-2'>
                <div className='flex min-w-0 items-center gap-2 rounded-xl bg-[var(--default)] px-3 py-2'>
                  <Server size={16} className='shrink-0 text-[var(--muted)]' />
                  <span className='min-w-0 truncate'>{session?.serverName || session?.serverUrl}</span>
                </div>
                <div className='flex min-w-0 items-center gap-2 rounded-xl bg-[var(--default)] px-3 py-2'>
                  <span className='flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent)]'>
                    {(session?.userName ?? '?').slice(0, 1).toUpperCase()}
                  </span>
                  <span className='min-w-0 truncate'>{session?.userName}</span>
                </div>
              </div>
              <p className='text-xs text-[var(--muted)]'>
                {lastSyncAt
                  ? t('downloads.lastSync', { time: formatDateTime(lastSyncAt, locale) })
                  : t('downloads.neverSynced')}
              </p>
              <div>
                <Button variant='light' color='red' onClick={confirmDisconnect}>
                  <LogOut size={16} />
                  {t('settings.disconnect')}
                </Button>
              </div>
            </>
          )}
        </div>
      </SectionCard>

      <SectionCard title={t('settings.about')}>
        <div className='flex flex-col gap-2'>
          <p className='text-sm text-[var(--muted)]'>{t('settings.aboutHint')}</p>
          <p className='text-xs text-[var(--muted)]'>
            OpenBook · {t('settings.version')} {__APP_VERSION__}
          </p>
        </div>
      </SectionCard>
    </div>
  );
}
