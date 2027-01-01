import { useCover } from '../lib/data/covers';
import type { FolderRow } from '../lib/data/db';
import { useI18n } from '../lib/i18n/i18n';
import { cn } from './ui/core';
import { Folder } from './ui/icon/index';

interface FolderCardProps {
  folder: FolderRow;
  bookCount: number;
  onOpen: () => void;
  className?: string;
}

export function FolderCard({ folder, bookCount, onOpen, className }: FolderCardProps) {
  const { t } = useI18n();
  const cover = useCover({ id: folder.id, imageTag: folder.imageTag }, 320);

  return (
    <button type='button' onClick={onOpen} className={cn('group flex min-w-0 flex-col gap-2 text-left', className)}>
      <div className='ob-cover'>
        {cover ? (
          <img src={cover} alt={folder.name} loading='lazy' decoding='async' draggable={false} />
        ) : (
          <div className='ob-cover-fallback items-start justify-between bg-[linear-gradient(145deg,color-mix(in_oklab,var(--accent)_26%,var(--surface)),var(--background-secondary))]'>
            <span className='flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]'>
              <Folder size={22} />
            </span>
            <span className='ob-cover-title'>{folder.name}</span>
          </div>
        )}
        {cover && (
          <span className='absolute top-2 left-2 flex h-8 w-8 items-center justify-center rounded-lg bg-black/45 text-white backdrop-blur-sm'>
            <Folder size={17} />
          </span>
        )}
      </div>
      <div className='min-w-0 px-0.5'>
        <div className='ob-clamp-2 text-sm font-semibold leading-snug'>{folder.name}</div>
        <div className='mt-0.5 truncate text-xs text-[var(--muted)]'>{t('library.count', { count: bookCount })}</div>
      </div>
    </button>
  );
}
