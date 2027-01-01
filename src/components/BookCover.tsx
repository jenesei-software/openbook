import { cn } from '@ui/core';
import { useCover } from '../lib/covers';
import type { ItemRow } from '../lib/db';
import { detectLanguage } from '../lib/language';
import { CircleCheck, CloudUpload, LoaderCircle } from './ui/icon';

interface BookCoverProps {
  item: Pick<ItemRow, 'id' | 'name' | 'imageTag' | 'format'> & Partial<Pick<ItemRow, 'overview' | 'language'>>;
  width?: number;
  className?: string;
  badge?: 'onDevice' | 'outdated' | 'downloading' | null;
  progress?: number;
  favorite?: boolean;
}

export function BookCover({ item, width = 320, className, badge, progress, favorite }: BookCoverProps) {
  const url = useCover(item, width);
  const formatLabel = item.format === 'unknown' ? 'book' : item.format;
  const language = detectLanguage({ name: item.name, overview: item.overview, language: item.language });

  return (
    <div className={cn('ob-cover', className)}>
      {url ? (
        <img src={url} alt={item.name} loading='lazy' decoding='async' draggable={false} />
      ) : (
        <div className='ob-cover-fallback'>
          <span className='ob-cover-format'>{formatLabel}</span>
          <span className='ob-cover-title'>{item.name}</span>
        </div>
      )}
      {language && <span className='ob-cover-lang'>{language.toUpperCase()}</span>}

      {badge === 'onDevice' && (
        <span className='ob-cover-badge' title='On device'>
          <CircleCheck size={12} />
        </span>
      )}
      {badge === 'outdated' && (
        <span className='ob-cover-badge ob-cover-badge--warning' title='Update available'>
          <CloudUpload size={12} />
        </span>
      )}
      {badge === 'downloading' && (
        <span className='ob-cover-badge ob-cover-badge--progress'>
          <LoaderCircle size={12} className='ob-spin' />
        </span>
      )}
      {favorite && (
        <span className='ob-cover-badge ob-cover-badge--progress' aria-hidden>
          ★
        </span>
      )}
      {typeof progress === 'number' && progress > 0.005 && (
        <div className='ob-cover-progress' aria-hidden>
          <span style={{ width: `${Math.round(Math.min(1, progress) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}
