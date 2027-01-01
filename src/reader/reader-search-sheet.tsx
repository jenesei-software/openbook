import { Button } from '../components/ui/core';
import { LoaderCircle } from '../components/ui/icon/index';
import { VirtualList } from '../components/virtual-list';
import { useI18n } from '../lib/i18n/i18n';
import { ReaderSheet } from './reader-sheet';
import type { SearchHit } from './types';

interface ReaderSearchSheetProps {
  open: boolean;
  onClose: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  searching: boolean;
  searchDone: boolean;
  results: SearchHit[];
  onSearch: () => void;
  onSelect: (location: string) => void;
}

export function ReaderSearchSheet({
  open,
  onClose,
  query,
  onQueryChange,
  searching,
  searchDone,
  results,
  onSearch,
  onSelect,
}: ReaderSearchSheetProps) {
  const { t } = useI18n();
  return (
    <ReaderSheet open={open} title={t('reader.search')} onClose={onClose}>
      <div className='flex gap-2'>
        <input
          type='search'
          value={query}
          placeholder={t('reader.searchPlaceholder')}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onSearch();
          }}
          className='h-10 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--field-background)] px-3 text-base outline-none focus:border-[var(--accent)]'
        />
        <Button onClick={onSearch} loading={searching}>
          {t('common.search')}
        </Button>
      </div>
      <div className='mt-3 flex flex-col gap-1'>
        {searching && (
          <p className='flex items-center gap-2 py-2 text-sm text-[var(--muted)]'>
            <LoaderCircle size={15} className='ob-spin' />
            {t('reader.searching')}
          </p>
        )}
        {searchDone && results.length === 0 && !searching && (
          <p className='py-2 text-sm text-[var(--muted)]'>{t('reader.searchEmpty')}</p>
        )}
        {results.length > 0 && (
          <p className='pb-1 text-xs text-[var(--muted)]'>{t('reader.searchResults', { count: results.length })}</p>
        )}
        {results.length > 0 && (
          <VirtualList
            items={results}
            estimateSize={86}
            getKey={(hit, index) => `${hit.location}-${index}`}
            className='max-h-[50dvh]'
            renderItem={(hit) => (
              <button
                type='button'
                className='w-full rounded-xl px-2.5 py-2 text-left hover:bg-[var(--default)]'
                onClick={() => onSelect(hit.location)}
              >
                <div className='mb-1 text-[11px] font-semibold text-[var(--muted)]'>
                  {hit.chapter ?? ''}
                  {hit.page ? ` · ${t('book.pageLabel', { page: hit.page })}` : ''}
                </div>
                <div className='text-sm leading-snug'>
                  {hit.before}
                  <mark className='rounded bg-[var(--accent-soft)] px-0.5 font-semibold text-[var(--accent)]'>
                    {hit.match}
                  </mark>
                  {hit.after}
                </div>
              </button>
            )}
          />
        )}
      </div>
    </ReaderSheet>
  );
}
