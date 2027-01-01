import { Link } from '@tanstack/react-router';
import type { DownloadRow, ItemRow, ProgressRow } from '../lib/data/db';
import { deviceStatusOf, readPercent } from '../lib/data/status';
import { useBookCacheState } from '../lib/data/use-book-cache';
import { BookCover } from './book-cover';
import { cn } from './ui/core';

interface BookCardProps {
  item: ItemRow;
  progress?: ProgressRow;
  download?: DownloadRow;
  className?: string;
}

export function BookCard({ item, progress, download, className }: BookCardProps) {
  const status = deviceStatusOf(download, item);
  const cache = useBookCacheState(item);
  const percent = readPercent(progress, item);
  const badge =
    status === 'available'
      ? 'onDevice'
      : status === 'outdated'
        ? 'outdated'
        : status === 'downloading' || status === 'queued'
          ? 'downloading'
          : cache.status === 'loading'
            ? 'caching'
            : cache.status === 'cached'
              ? 'cached'
              : null;

  return (
    <Link
      to='/book/$bookId'
      params={{ bookId: item.id }}
      className={cn('group flex min-w-0 flex-col gap-2 text-left', className)}
    >
      <BookCover item={item} badge={badge} progress={percent} favorite={item.isFavorite} />
      <div className='min-w-0 px-0.5'>
        <div className='ob-clamp-2 text-sm font-semibold leading-snug'>{item.name}</div>
        <div className='mt-0.5 truncate text-xs text-[var(--muted)]'>
          {item.authors[0] ?? ''}
          {item.year ? ` · ${item.year}` : ''}
        </div>
      </div>
    </Link>
  );
}
