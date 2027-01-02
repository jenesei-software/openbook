import { ArrowLeft } from '../components/ui/icon/index';
import type { ReaderThemeColors } from '../lib/app/settings';
import { useI18n } from '../lib/i18n/i18n';
import { ReaderChromeButton } from './reader-chrome-button';

interface ReaderTopBarProps {
  title?: string;
  theme: ReaderThemeColors;
  onClose: () => void;
}

export function ReaderTopBar({ title, theme, onClose }: ReaderTopBarProps) {
  const { t } = useI18n();
  return (
    <div
      className='ob-reader-top'
      data-no-tap
      style={{
        background: `linear-gradient(to bottom, ${theme.bg} 0%, ${theme.bg} 72%, transparent 100%)`,
        color: theme.fg,
      }}
    >
      <ReaderChromeButton theme={theme} label={t('reader.close')} icon={<ArrowLeft size={22} />} onClick={onClose} />
      {title && <span className='ob-reader-top-title'>{title}</span>}
    </div>
  );
}
