import { ChevronLeft, ChevronRight } from '../components/ui/icon/index';
import type { ReaderThemeColors } from '../lib/app/settings';
import { useI18n } from '../lib/i18n/i18n';

interface ReaderBottomBarProps {
  theme: ReaderThemeColors;
  sliderValue: number;
  pageLabel: string;
  percent: number;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (percent: number) => void;
}

export function ReaderBottomBar({
  theme,
  sliderValue,
  pageLabel,
  percent,
  onPrev,
  onNext,
  onSeek,
}: ReaderBottomBarProps) {
  const { t } = useI18n();
  return (
    <div
      className='ob-reader-bottom'
      data-no-tap
      style={{
        background: `linear-gradient(to top, ${theme.bg} 0%, ${theme.bg} 72%, transparent 100%)`,
        color: theme.fg,
      }}
    >
      <div className='flex items-center gap-2'>
        <button type='button' className='ob-reader-btn' aria-label={t('reader.prev')} onClick={onPrev}>
          <ChevronLeft size={22} />
        </button>
        <input
          type='range'
          min={0}
          max={1000}
          value={sliderValue}
          aria-label={t('reader.jump')}
          onChange={(event) => onSeek(Number(event.currentTarget.value) / 1000)}
          className='h-1.5 flex-1 cursor-pointer'
          style={{ accentColor: theme.accent }}
        />
        <button type='button' className='ob-reader-btn' aria-label={t('reader.next')} onClick={onNext}>
          <ChevronRight size={22} />
        </button>
      </div>
      <div className='flex items-center justify-between gap-3 px-1 text-xs opacity-90'>
        <span className='min-w-0 truncate'>{pageLabel}</span>
        <span className='shrink-0'>{t('reader.percent', { percent: Math.round(percent * 100) })}</span>
      </div>
    </div>
  );
}
