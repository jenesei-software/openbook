import { Highlighter, StickyNote } from '../components/ui/icon/index';
import { useI18n } from '../lib/i18n/i18n';

interface ReaderSelectionToolbarProps {
  onHighlight: () => void;
  onAddNote: () => void;
}

export function ReaderSelectionToolbar({ onHighlight, onAddNote }: ReaderSelectionToolbarProps) {
  const { t } = useI18n();
  return (
    <div
      data-ob-selection-toolbar
      className='absolute bottom-[92px] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-2xl bg-[#1c1c1e]/95 px-1.5 py-1.5 text-white shadow-xl'
    >
      <button
        type='button'
        className='flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold hover:bg-white/10'
        onClick={onHighlight}
      >
        <Highlighter size={16} />
        {t('reader.highlight')}
      </button>
      <button
        type='button'
        className='flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold hover:bg-white/10'
        onClick={onAddNote}
      >
        <StickyNote size={16} />
        {t('reader.addNote')}
      </button>
    </div>
  );
}
