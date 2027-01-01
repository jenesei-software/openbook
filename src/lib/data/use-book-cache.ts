import { useEffect, useMemo, useReducer } from 'react';
import { type BookCacheState, getBookCacheState, subscribeBookCache } from './book-source';
import type { ItemRow } from './db';

const EMPTY_STATE: BookCacheState = { status: 'none', progress: 0 };

/** Reactive memory-cache status for a book, including background loading progress. */
export function useBookCacheState(item: Pick<ItemRow, 'id' | 'etag'> | undefined): BookCacheState {
  const [, forceRender] = useReducer((value: number) => value + 1, 0);
  useEffect(() => subscribeBookCache(forceRender), []);
  return item ? getBookCacheState(item) : EMPTY_STATE;
}

/** Reactive map of cached/loading books by item id for list pages. */
export function useBookCacheStates(items: Array<Pick<ItemRow, 'id' | 'etag'>>): Map<string, BookCacheState> {
  const [version, bump] = useReducer((value: number) => value + 1, 0);
  useEffect(() => subscribeBookCache(bump), []);
  return useMemo(() => {
    const map = new Map<string, BookCacheState>();
    for (const item of items) {
      const state = getBookCacheState(item);
      if (state.status !== 'none') map.set(item.id, state);
    }
    return map;
    // version is intentionally part of the dependency list: it invalidates the cache snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, version]);
}
