import type { ReactNode } from 'react';
import { cn } from '../components/ui/core';
import { Bookmark, BookmarkCheck, ListTree, Search, StickyNote, Type } from '../components/ui/icon/index';
import { useI18n } from '../lib/i18n/i18n';
import { ReaderSheet } from './reader-sheet';

interface ReaderMenuSheetProps {
  open: boolean;
  onClose: () => void;
  hasBookmark: boolean;
  showSearch: boolean;
  onToggleBookmark: () => void;
  onOpenAnnotations: () => void;
  onOpenToc: () => void;
  onOpenSearch: () => void;
  onOpenAppearance: () => void;
}

interface MenuAction {
  key: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  accent?: boolean;
}

export function ReaderMenuSheet({
  open,
  onClose,
  hasBookmark,
  showSearch,
  onToggleBookmark,
  onOpenAnnotations,
  onOpenToc,
  onOpenSearch,
  onOpenAppearance,
}: ReaderMenuSheetProps) {
  const { t } = useI18n();
  const actions: MenuAction[] = [
    {
      key: 'bookmark',
      label: hasBookmark ? t('reader.bookmarkRemove') : t('reader.bookmarkAdd'),
      icon: hasBookmark ? <BookmarkCheck size={20} /> : <Bookmark size={20} />,
      onClick: onToggleBookmark,
      accent: hasBookmark,
    },
    {
      key: 'annotations',
      label: t('book.annotations'),
      icon: <StickyNote size={20} />,
      onClick: onOpenAnnotations,
    },
    {
      key: 'toc',
      label: t('reader.toc'),
      icon: <ListTree size={20} />,
      onClick: onOpenToc,
    },
    ...(showSearch
      ? [
          {
            key: 'search',
            label: t('reader.search'),
            icon: <Search size={20} />,
            onClick: onOpenSearch,
          },
        ]
      : []),
    {
      key: 'appearance',
      label: t('reader.appearance'),
      icon: <Type size={20} />,
      onClick: onOpenAppearance,
    },
  ];

  return (
    <ReaderSheet open={open} title={t('reader.menu')} onClose={onClose}>
      <div className='flex flex-col gap-1'>
        {actions.map((action) => (
          <button
            key={action.key}
            type='button'
            onClick={action.onClick}
            className='flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition hover:bg-[var(--default)]'
          >
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                action.accent ? 'bg-[#f2b705]/20 text-[#b8860b]' : 'bg-[var(--accent-soft)] text-[var(--accent)]',
              )}
            >
              {action.icon}
            </span>
            <span className='min-w-0 flex-1 truncate'>{action.label}</span>
          </button>
        ))}
      </div>
    </ReaderSheet>
  );
}
