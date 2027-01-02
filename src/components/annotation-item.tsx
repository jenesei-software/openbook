import type { AnnotationRow } from '../lib/data/db';
import { timeAgo } from '../lib/data/status';
import { useI18n } from '../lib/i18n/i18n';
import { cn } from './ui/core';
import { Bookmark, Highlighter, StickyNote, Trash2 } from './ui/icon/index';

interface AnnotationItemProps {
  row: AnnotationRow;
  onOpen: () => void;
  onDelete: () => void;
  showPage?: boolean;
  className?: string;
}

export function AnnotationItem({ row, onOpen, onDelete, showPage = true, className }: AnnotationItemProps) {
  const { t, locale } = useI18n();
  const Icon = row.kind === 'bookmark' ? Bookmark : row.kind === 'highlight' ? Highlighter : StickyNote;
  const kindLabel =
    row.kind === 'bookmark' ? t('book.bookmarkAt') : row.kind === 'highlight' ? t('book.highlight') : t('book.note');
  const accent = row.color || (row.kind === 'note' ? '#7dd3fc' : '#f2b705');
  const tint = `color-mix(in oklab, ${accent} 16%, transparent)`;

  return (
    <div
      className={cn(
        'flex items-start gap-2 border-b border-[var(--separator)] py-3 last:border-b-0 [content-visibility:auto]',
        className,
      )}
    >
      <button
        type='button'
        onClick={onOpen}
        className='flex min-w-0 flex-1 items-start gap-2.5 rounded-xl text-left transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]'
      >
        <span
          className='mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full'
          style={{ background: tint, color: accent }}
          aria-hidden='true'
        >
          <Icon size={14} />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='flex min-w-0 flex-wrap items-center gap-1.5 text-xs'>
            <span className='font-semibold text-[var(--foreground)]'>{kindLabel}</span>
            {row.chapter && (
              <span
                className='min-w-0 max-w-full truncate rounded-full bg-[var(--default)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]'
                title={row.chapter}
              >
                {row.chapter}
              </span>
            )}
            {showPage && row.page ? (
              <span className='shrink-0 rounded-full bg-[var(--default)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]'>
                {t('book.pageLabel', { page: row.page })}
              </span>
            ) : null}
          </span>
          {row.kind !== 'bookmark' && row.text && (
            <span
              className='mt-2 block min-w-0 break-words rounded-lg border-l-[3px] px-2.5 py-1.5 text-sm leading-relaxed'
              style={{ borderColor: accent, background: tint }}
            >
              <span className='line-clamp-4 whitespace-pre-line'>{row.text}</span>
            </span>
          )}
          {row.note && (
            <span className='mt-2 block min-w-0 whitespace-pre-line break-words rounded-lg bg-[var(--default)] px-2.5 py-1.5 text-sm leading-relaxed text-[var(--foreground)]/90'>
              {row.note}
            </span>
          )}
          <span className='mt-2 block text-[11px] text-[var(--muted)]'>{timeAgo(row.updatedAt, locale)}</span>
        </span>
      </button>
      <button
        type='button'
        aria-label={t('common.delete')}
        title={t('common.delete')}
        className='flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--default)] hover:text-[var(--danger)]'
        onClick={onDelete}
      >
        <Trash2 size={15} />
      </button>
    </div>
  );
}
