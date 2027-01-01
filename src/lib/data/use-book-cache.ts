import { useEffect, useReducer } from 'react';
import { type BookCacheState, getBookCacheState, subscribeBookCache } from './book-source';
import type { ItemRow } from './db';

const EMPTY_STATE: BookCacheState = { status: 'none', progress: 0 };

/** Reactive memory-cache status for a book, including background loading progress. */
export function useBookCacheState(item: Pick<ItemRow, 'id' | 'etag'> | undefined): BookCacheState {
  const [, forceRender] = useReducer((value: number) => value + 1, 0);
  useEffect(() => subscribeBookCache(forceRender), []);
  return item ? getBookCacheState(item) : EMPTY_STATE;
}
