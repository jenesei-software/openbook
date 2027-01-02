import { AnnotationItem } from '../components/annotation-item';
import { VirtualList } from '../components/virtual-list';
import type { AnnotationRow } from '../lib/data/db';
import { useI18n } from '../lib/i18n/i18n';
import { ReaderSheet } from './reader-sheet';

interface ReaderAnnotationsSheetProps {
  open: boolean;
  onClose: () => void;
  bookmarks: AnnotationRow[];
  marks: AnnotationRow[];
  showPage?: boolean;
  onOpen: (row: AnnotationRow) => void;
  onDelete: (row: AnnotationRow) => void;
}

export function ReaderAnnotationsSheet({
  open,
  onClose,
  bookmarks,
  marks,
  showPage = true,
  onOpen,
  onDelete,
}: ReaderAnnotationsSheetProps) {
  const { t } = useI18n();
  return (
    <ReaderSheet open={open} title={t('book.annotations')} onClose={onClose}>
      {bookmarks.length === 0 && marks.length === 0 ? (
        <p className='py-4 text-sm text-[var(--muted)]'>{t('book.noAnnotations')}</p>
      ) : (
        <div className='flex flex-col gap-4'>
          <div>
            <h3 className='mb-1 text-xs font-bold uppercase tracking-wide text-[var(--muted)]'>
              {t('reader.bookmarks')}
            </h3>
            {bookmarks.length === 0 ? (
              <p className='text-sm text-[var(--muted)]'>{t('reader.noBookmarks')}</p>
            ) : (
              <VirtualList
                items={bookmarks}
                estimateSize={72}
                getKey={(row) => row.id}
                className='max-h-[26dvh]'
                renderItem={(row) => (
                  <AnnotationItem
                    row={row}
                    showPage={showPage}
                    onOpen={() => onOpen(row)}
                    onDelete={() => onDelete(row)}
                  />
                )}
              />
            )}
          </div>
          <div>
            <h3 className='mb-1 text-xs font-bold uppercase tracking-wide text-[var(--muted)]'>
              {t('reader.highlights')}
            </h3>
            {marks.length === 0 ? (
              <p className='text-sm text-[var(--muted)]'>{t('reader.noHighlights')}</p>
            ) : (
              <VirtualList
                items={marks}
                estimateSize={120}
                getKey={(row) => row.id}
                className='max-h-[32dvh]'
                renderItem={(row) => (
                  <AnnotationItem
                    row={row}
                    showPage={showPage}
                    onOpen={() => onOpen(row)}
                    onDelete={() => onDelete(row)}
                  />
                )}
              />
            )}
          </div>
        </div>
      )}
    </ReaderSheet>
  );
}
