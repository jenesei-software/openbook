import type { ReactNode } from 'react';
import { Button, SegmentedControl, Switch } from '../components/ui/core';
import { Minus, Plus } from '../components/ui/icon/index';
import { READER_THEMES, type ReaderFontId, type ReaderSettings, type ReaderThemeId } from '../lib/app/settings';
import { useI18n } from '../lib/i18n/i18n';
import { ReaderSheet } from './reader-sheet';
import { isReflowableFormat } from './types';

interface ReaderAppearanceSheetProps {
  open: boolean;
  onClose: () => void;
  settings: ReaderSettings;
  format: string;
  onUpdate: (patch: Partial<ReaderSettings>) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
}

export function ReaderAppearanceSheet({
  open,
  onClose,
  settings,
  format,
  onUpdate,
  onZoomIn,
  onZoomOut,
}: ReaderAppearanceSheetProps) {
  const { t } = useI18n();
  return (
    <ReaderSheet open={open} title={t('reader.appearance')} onClose={onClose} wide>
      <div className='flex flex-col gap-4'>
        <div>
          <div className='mb-2 text-xs font-bold uppercase tracking-wide text-[var(--muted)]'>{t('reader.theme')}</div>
          <div className='grid grid-cols-3 gap-2 sm:grid-cols-6'>
            {(Object.keys(READER_THEMES) as ReaderThemeId[]).map((id) => {
              const colors = READER_THEMES[id];
              const label = t(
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
              );
              return (
                <button
                  key={id}
                  type='button'
                  onClick={() => onUpdate({ theme: id })}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border-2 p-2 text-xs font-medium transition ${
                    settings.theme === id ? 'border-[var(--accent)]' : 'border-transparent hover:border-[var(--border)]'
                  }`}
                >
                  <span
                    className='flex h-12 w-full items-center justify-center rounded-lg text-sm font-semibold'
                    style={{ background: colors.bg, color: colors.fg }}
                  >
                    Aa
                  </span>
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {isReflowableFormat(format) && (
          <>
            <div>
              <div className='mb-2 text-xs font-bold uppercase tracking-wide text-[var(--muted)]'>
                {t('reader.font')}
              </div>
              <SegmentedControl
                data={[
                  { value: 'publisher', label: t('reader.fontPublisher') },
                  { value: 'serif', label: t('reader.fontSerif') },
                  { value: 'sans', label: t('reader.fontSans') },
                  { value: 'mono', label: t('reader.fontMono') },
                ]}
                value={settings.font}
                onChange={(value: ReaderFontId) => onUpdate({ font: value })}
              />
            </div>
            <RangeRow label={`${t('reader.fontSize')} · ${settings.fontSize}%`}>
              <input
                type='range'
                min={80}
                max={180}
                step={5}
                value={settings.fontSize}
                onChange={(event) => onUpdate({ fontSize: Number(event.currentTarget.value) })}
                className='h-2 w-full cursor-pointer accent-[var(--accent)]'
              />
            </RangeRow>
            <RangeRow label={`${t('reader.lineHeight')} · ${settings.lineHeight.toFixed(2)}`}>
              <input
                type='range'
                min={1.2}
                max={2.2}
                step={0.05}
                value={settings.lineHeight}
                onChange={(event) => onUpdate({ lineHeight: Number(event.currentTarget.value) })}
                className='h-2 w-full cursor-pointer accent-[var(--accent)]'
              />
            </RangeRow>
            <RangeRow label={`${t('reader.margin')} · ${settings.margin}px`}>
              <input
                type='range'
                min={8}
                max={64}
                step={4}
                value={settings.margin}
                onChange={(event) => onUpdate({ margin: Number(event.currentTarget.value) })}
                className='h-2 w-full cursor-pointer accent-[var(--accent)]'
              />
            </RangeRow>
            <div className='flex items-center justify-between gap-4'>
              <span className='text-sm font-medium'>{t('reader.flow')}</span>
              <SegmentedControl
                className='w-[220px]'
                data={[
                  { value: 'paged', label: t('reader.flowPaged') },
                  { value: 'scrolled', label: t('reader.flowScrolled') },
                ]}
                value={settings.flow}
                onChange={(value: 'paged' | 'scrolled') => onUpdate({ flow: value })}
              />
            </div>
            <div className='flex items-center justify-between gap-4'>
              <span className='text-sm font-medium'>{t('reader.justify')}</span>
              <Switch
                aria-label={t('reader.justify')}
                checked={settings.justify}
                onChange={(value: boolean) => onUpdate({ justify: value })}
              />
            </div>
          </>
        )}

        {(format === 'pdf' || format === 'cbz' || format === 'cbr') && (
          <>
            <div className='flex items-center justify-between gap-4'>
              <span className='text-sm font-medium'>{t('reader.fit')}</span>
              <SegmentedControl
                className='w-[220px]'
                data={[
                  { value: 'page', label: t('reader.fitPage') },
                  { value: 'width', label: t('reader.fitWidth') },
                ]}
                value={settings.fit}
                onChange={(value: 'page' | 'width') => onUpdate({ fit: value })}
              />
            </div>
            <div className='flex items-center justify-between gap-4'>
              <span className='text-sm font-medium'>{t('reader.zoomIn')}</span>
              <div className='flex gap-2'>
                <Button variant='default' onClick={onZoomOut} aria-label={t('reader.zoomOut')}>
                  <Minus size={16} />
                </Button>
                <Button variant='default' onClick={onZoomIn} aria-label={t('reader.zoomIn')}>
                  <Plus size={16} />
                </Button>
              </div>
            </div>
          </>
        )}

        {format === 'cbz' || format === 'cbr' ? (
          <>
            <div className='flex items-center justify-between gap-4'>
              <span className='text-sm font-medium'>{t('reader.spread')}</span>
              <Switch
                aria-label={t('reader.spread')}
                checked={settings.spread}
                onChange={(value: boolean) => onUpdate({ spread: value })}
              />
            </div>
            <div className='flex items-center justify-between gap-4'>
              <span className='text-sm font-medium'>{t('reader.rtl')}</span>
              <Switch
                aria-label={t('reader.rtl')}
                checked={settings.rtl}
                onChange={(value: boolean) => onUpdate({ rtl: value })}
              />
            </div>
          </>
        ) : (
          <div className='flex items-center justify-between gap-4'>
            <span className='text-sm font-medium'>{t('reader.dim')}</span>
            <Switch
              aria-label={t('reader.dim')}
              checked={settings.dim}
              onChange={(value: boolean) => onUpdate({ dim: value })}
            />
          </div>
        )}
      </div>
    </ReaderSheet>
  );
}

function RangeRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='flex flex-col gap-2'>
      <span className='text-sm font-medium'>{label}</span>
      {children}
    </div>
  );
}
