import { Link } from '@tanstack/react-router';
import { useCover } from '../lib/data/covers';
import type { CollectionRow } from '../lib/data/db';
import { useI18n } from '../lib/i18n/i18n';
import { cn } from './ui/core';
import { LayoutGrid } from './ui/icon/index';

interface CollectionCardProps {
  collection: CollectionRow;
  count?: number;
  className?: string;
}

export function CollectionCard({ collection, count, className }: CollectionCardProps) {
  const { t } = useI18n();
  const cover = useCover({ id: collection.id, imageTag: collection.imageTag }, 320);
  const books = count ?? collection.itemIds.length;

  return (
    <Link
      to='/collection/$collectionId'
      params={{ collectionId: collection.id }}
      className={cn('ob-card group text-left', className)}
    >
      <div className='ob-cover'>
        {cover ? (
          <img src={cover} alt={collection.name} loading='lazy' decoding='async' draggable={false} />
        ) : (
          <div className='ob-cover-fallback items-start justify-between bg-[linear-gradient(145deg,color-mix(in_oklab,var(--accent)_26%,var(--surface)),var(--background-secondary))]'>
            <span className='flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]'>
              <LayoutGrid size={22} />
            </span>
            <span className='ob-cover-title'>{collection.name}</span>
          </div>
        )}
        {cover && (
          <span className='absolute top-2 left-2 flex h-8 w-8 items-center justify-center rounded-lg bg-black/45 text-white backdrop-blur-sm'>
            <LayoutGrid size={17} />
          </span>
        )}
      </div>
      <div className='ob-clamp-2 min-w-0 px-0.5 pt-2 text-sm font-semibold leading-snug'>{collection.name}</div>
      <div className='min-w-0 truncate px-0.5 pt-0.5 text-xs text-[var(--muted)]'>
        {t('library.count', { count: books })}
      </div>
    </Link>
  );
}
