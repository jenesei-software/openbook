import { Button, Loader, TextInput } from '../components/ui/core';
import { Search, X } from '../components/ui/icon/index';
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
      <div className='flex items-center gap-2'>
        <TextInput
          aria-label={t('reader.search')}
          placeholder={t('reader.searchPlaceholder')}
          value={query}
          autoComplete='off'
          enterKeyHint='search'
          leftSection={<Search size={16} />}
          rightSection={
            query ? (
              <button
                type='button'
                aria-label={t('common.clear')}
                onClick={() => onQueryChange('')}
                className='flex h-6 w-6 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--default)] hover:text-[var(--foreground)]'
              >
                <X size={14} />
              </button>
            ) : undefined
          }
          onChange={(event: any) => onQueryChange(event.currentTarget.value)}
          onKeyDown={(event: any) => {
            if (event.key === 'Enter') onSearch();
          }}
        />
        <Button onClick={onSearch} loading={searching}>
          {t('common.search')}
        </Button>
      </div>
      <div className='mt-3 flex flex-col gap-1'>
        {searching && (
          <p className='flex items-center gap-2 py-2 text-sm text-[var(--muted)]'>
            <Loader size={15} color='current' />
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
