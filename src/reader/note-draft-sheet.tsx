import { Button, Textarea } from '../components/ui/core';
import { useI18n } from '../lib/i18n/i18n';
import type { ReaderSelection } from './types';

interface NoteDraftSheetProps {
  draft: { selection: ReaderSelection; text: string };
  onChange: (text: string) => void;
  onCancel: () => void;
  onSave: () => void;
}

export function NoteDraftSheet({ draft, onChange, onCancel, onSave }: NoteDraftSheetProps) {
  const { t } = useI18n();
  return (
    <div className='fixed inset-0 z-[90] flex items-end justify-center sm:items-center'>
      <button
        type='button'
        aria-label={t('common.close')}
        className='absolute inset-0 bg-black/50'
        onClick={onCancel}
      />
      <div className='ob-sheet-panel relative z-10 w-full rounded-b-none rounded-t-[22px] p-4 sm:max-w-[480px] sm:rounded-[22px]'>
        <h2 className='text-base font-bold'>{t('reader.addNote')}</h2>
        <p className='mt-2 line-clamp-4 rounded-xl bg-[var(--default)] px-3 py-2 text-sm'>{draft.selection.text}</p>
        <Textarea
          className='mt-3'
          minRows={3}
          placeholder={t('reader.notePlaceholder')}
          value={draft.text}
          autoFocus
          onChange={(event: any) => onChange(event.currentTarget.value)}
        />
        <div className='mt-3 flex justify-end gap-2'>
          <Button variant='default' onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button onClick={onSave}>{t('common.save')}</Button>
        </div>
      </div>
    </div>
  );
}
