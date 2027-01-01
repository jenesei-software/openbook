import { cn } from '../components/ui/core';
import { ArrowLeft, Bookmark, BookmarkCheck, ListTree, Search, Type } from '../components/ui/icon/index';
import type { ReaderThemeColors } from '../lib/app/settings';
import { useI18n } from '../lib/i18n/i18n';

interface ReaderTopBarProps {
  title: string;
  theme: ReaderThemeColors;
  hasBookmark: boolean;
  showSearch: boolean;
  onClose: () => void;
  onToggleBookmark: () => void;
  onOpenToc: () => void;
  onOpenSearch: () => void;
  onOpenAppearance: () => void;
}

export function ReaderTopBar({
  title,
  theme,
  hasBookmark,
  showSearch,
  onClose,
  onToggleBookmark,
  onOpenToc,
  onOpenSearch,
  onOpenAppearance,
}: ReaderTopBarProps) {
  const { t } = useI18n();
  return (
    <div
      className='ob-reader-top'
      data-no-tap
      style={{
        background: `linear-gradient(to bottom, ${theme.bg} 0%, ${theme.bg} 72%, transparent 100%)`,
        color: theme.fg,
      }}
    >
      <button type='button' className='ob-reader-btn' aria-label={t('reader.close')} onClick={onClose}>
        <ArrowLeft size={22} />
      </button>
      <span className='ob-reader-title'>{title}</span>
      <button
        type='button'
        className={cn('ob-reader-btn', hasBookmark && 'text-[#f2b705]')}
        aria-label={hasBookmark ? t('reader.bookmarkRemove') : t('reader.bookmarkAdd')}
        title={hasBookmark ? t('reader.bookmarkRemove') : t('reader.bookmarkAdd')}
        onClick={onToggleBookmark}
      >
        {hasBookmark ? <BookmarkCheck size={21} /> : <Bookmark size={21} />}
      </button>
      <button
        type='button'
        className='ob-reader-btn'
        aria-label={t('reader.toc')}
        title={t('reader.toc')}
        onClick={onOpenToc}
      >
        <ListTree size={21} />
      </button>
      {showSearch && (
        <button
          type='button'
          className='ob-reader-btn'
          aria-label={t('reader.search')}
          title={t('reader.search')}
          onClick={onOpenSearch}
        >
          <Search size={21} />
        </button>
      )}
      <button
        type='button'
        className='ob-reader-btn'
        aria-label={t('reader.appearance')}
        title={t('reader.appearance')}
        onClick={onOpenAppearance}
      >
        <Type size={21} />
      </button>
    </div>
  );
}
