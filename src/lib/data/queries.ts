import { useLiveQuery } from '@tanstack/react-db';
import { useMemo } from 'react';
import { getDb } from './db';

export function useItems() {
  const collection = getDb().items;
  const { data } = useLiveQuery((q) => q.from({ item: collection }));
  return data ?? [];
}

export function useFoldersList() {
  const collection = getDb().folders;
  const { data } = useLiveQuery((q) => q.from({ folder: collection }));
  return data ?? [];
}

export function useProgressList() {
  const collection = getDb().progress;
  const { data } = useLiveQuery((q) => q.from({ progress: collection }));
  return data ?? [];
}

export function useProgressMap() {
  const list = useProgressList();
  return useMemo(() => new Map(list.map((row) => [row.itemId, row])), [list]);
}

export function useCollectionsList() {
  const collection = getDb().collections;
  const { data } = useLiveQuery((q) => q.from({ item: collection }));
  return data ?? [];
}

export function useVisibleCollections() {
  const collections = useCollectionsList();
  const items = useItems();
  return useMemo(() => {
    const jellyfinIds = new Set(items.filter((item) => item.source !== 'local').map((item) => item.id));
    return collections
      .map((collection) => ({
        collection,
        count: collection.itemIds.filter((id) => jellyfinIds.has(id)).length,
      }))
      .filter((entry) => entry.count > 0)
      .sort((a, b) => a.collection.sortName.localeCompare(b.collection.sortName));
  }, [collections, items]);
}

export function useDownloadsList() {
  const collection = getDb().downloads;
  const { data } = useLiveQuery((q) => q.from({ download: collection }));
  return data ?? [];
}

export function useDownloadsMap() {
  const list = useDownloadsList();
  return useMemo(() => new Map(list.map((row) => [row.itemId, row])), [list]);
}

export function useAnnotationList() {
  const collection = getDb().annotations;
  const { data } = useLiveQuery((q) => q.from({ annotation: collection }));
  return data ?? [];
}

export function useQueueList() {
  const collection = getDb().queue;
  const { data } = useLiveQuery((q) => q.from({ queue: collection }));
  return data ?? [];
}
