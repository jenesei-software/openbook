import type { ReactNode } from 'react';
import { X } from '../components/ui/icon/index';

interface ReaderSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}

export function ReaderSheet({ open, title, onClose, children, wide = false }: ReaderSheetProps) {
  if (!open) return null;
  return (
    <div className='fixed inset-0 z-[80] flex items-end justify-center sm:items-center'>
      <button
        type='button'
        aria-label='Close'
        className='absolute inset-0 bg-black/45 backdrop-blur-[2px] ui-overlay-in'
        onClick={onClose}
      />
      <div
        role='dialog'
        aria-modal='true'
        aria-label={title}
        className={`ob-sheet-panel relative z-10 flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-b-none rounded-t-[22px] sm:rounded-[22px] ui-overlay-in ${
          wide ? 'sm:max-w-[620px]' : 'sm:max-w-[500px]'
        }`}
      >
        <div className='flex items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3'>
          <h2 className='min-w-0 truncate text-base font-bold'>{title}</h2>
          <button
            type='button'
            onClick={onClose}
            aria-label='Close'
            className='flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--default)]'
          >
            <X size={18} />
          </button>
        </div>
        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3'>
          {children}
        </div>
      </div>
    </div>
  );
}
