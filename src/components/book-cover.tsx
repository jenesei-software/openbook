import { useEffect, useState } from 'react';
import { useCover } from '../lib/data/covers';
import type { ItemRow } from '../lib/data/db';
import { useI18n } from '../lib/i18n/i18n';
import { cn, Loader } from './ui/core';
import { CloudUpload, Database, Download } from './ui/icon/index';

interface BookCoverProps {
  item: Pick<ItemRow, 'id' | 'name' | 'imageTag' | 'format'> &
    Partial<Pick<ItemRow, 'overview' | 'language' | 'localCoverFile' | 'source'>>;
  width?: number;
  className?: string;
  badge?: 'onDevice' | 'outdated' | 'downloading' | 'cached' | 'caching' | null;
  progress?: number;
  favorite?: boolean;
}

export function BookCover({ item, width = 320, className, badge, progress, favorite }: BookCoverProps) {
  const { t } = useI18n();
  const url = useCover(item, width);
  const [loaded, setLoaded] = useState(false);
  const formatLabel = item.format === 'unknown' ? 'book' : item.format;

  useEffect(() => {
    setLoaded(false);
  }, [url]);

  return (
    <div className={cn('ob-cover', className)}>
      {url ? (
        <>
          {!loaded && <div className='ob-skeleton absolute inset-0' aria-hidden='true' />}
          <img
            key={url}
            src={url}
            alt={item.name}
            loading='lazy'
            decoding='async'
            draggable={false}
            onLoad={() => setLoaded(true)}
            className={cn('transition-opacity duration-300', loaded ? 'opacity-100' : 'opacity-0')}
          />
        </>
      ) : (
        <div className='ob-cover-fallback'>
          <span className='ob-cover-format'>{formatLabel}</span>
          <span className='ob-cover-title'>{item.name}</span>
        </div>
      )}

      {badge === 'onDevice' && (
        <span className='ob-cover-badge' title={t('status.onDevice')}>
          <Download size={12} />
        </span>
      )}
      {badge === 'outdated' && (
        <span className='ob-cover-badge ob-cover-badge--warning' title={t('library.outdated')}>
          <CloudUpload size={12} />
        </span>
      )}
      {badge === 'downloading' && (
        <span className='ob-cover-badge ob-cover-badge--progress'>
          <Loader size={12} color='current' />
        </span>
      )}
      {badge === 'cached' && (
        <span className='ob-cover-badge ob-cover-badge--cached' title={t('status.cached')}>
          <Database size={12} />
        </span>
      )}
      {badge === 'caching' && (
        <span className='ob-cover-badge ob-cover-badge--progress' title={t('status.caching')}>
          <Loader size={12} color='current' />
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
