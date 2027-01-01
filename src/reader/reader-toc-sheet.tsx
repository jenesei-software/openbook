import { cn } from '../components/ui/core';
import { VirtualList } from '../components/virtual-list';
import { useI18n } from '../lib/i18n/i18n';
import { ReaderSheet } from './reader-sheet';
import type { TocItem } from './types';

interface ReaderTocSheetProps {
  open: boolean;
  onClose: () => void;
  toc: TocItem[];
  activeIndex: number;
  onSelect: (location: string) => void;
}

export function ReaderTocSheet({ open, onClose, toc, activeIndex, onSelect }: ReaderTocSheetProps) {
  const { t } = useI18n();
  return (
    <ReaderSheet open={open} title={t('reader.toc')} onClose={onClose}>
      {toc.length === 0 ? (
        <p className='py-4 text-sm text-[var(--muted)]'>{t('reader.tocEmpty')}</p>
      ) : (
        <VirtualList
          items={toc}
          estimateSize={42}
          getKey={(entry, index) => `${entry.location}-${entry.depth}-${index}`}
          className='max-h-[55dvh]'
          scrollToIndex={open ? activeIndex : null}
          renderItem={(entry, index) => {
            const active = index === activeIndex;
            return (
              <button
                type='button'
                aria-current={active ? 'true' : undefined}
                className={cn(
                  'flex w-full items-start gap-2 rounded-lg py-2 pr-2 text-left text-sm transition',
                  active ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]' : 'hover:bg-[var(--default)]',
                  entry.depth > 0 && !active && 'text-[var(--foreground)]/85',
                )}
                style={{ paddingLeft: 8 + entry.depth * 16 }}
                onClick={() => onSelect(entry.location)}
              >
                <span
                  className={cn(
                    'mt-0.5 w-7 shrink-0 text-right text-xs tabular-nums',
                    active ? 'text-[var(--accent)]' : 'text-[var(--muted)]',
                  )}
                >
                  {entry.page ?? ''}
                </span>
                {entry.depth > 0 && <span className='mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-35' />}
                <span className='min-w-0 flex-1 break-words'>{entry.label}</span>
              </button>
            );
          }}
        />
      )}
    </ReaderSheet>
  );
}
