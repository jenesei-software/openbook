import { useEffect, useState } from 'react';
import { useAuth } from '../app/auth';
import * as jf from '../jellyfin/client';
import { readLocalStoredFile } from './opfs';

const memory = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();
const CACHE_NAME = 'openbook-covers-v1';

async function openCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

export async function loadCover(
  session: jf.Session,
  itemId: string,
  imageTag: string,
  width: number,
): Promise<string | null> {
  const url = jf.imageUrl(session, { Id: itemId, ImageTags: { Primary: imageTag } }, { width });
  if (!url) return null;
  const key = `${session.serverUrl}|${url}`;
  const cached = memory.get(key);
  if (cached) return cached;
  const running = inflight.get(key);
  if (running) return running;

  const promise = (async () => {
    try {
      const cache = await openCache();
      if (cache) {
        const hit = await cache.match(url);
        if (hit) {
          const blob = await hit.blob();
          const objectUrl = URL.createObjectURL(blob);
          memory.set(key, objectUrl);
          return objectUrl;
        }
      }
      const response = await fetch(url, { headers: jf.authHeaders(session) });
      if (!response.ok) return null;
      const blob = await response.blob();
      if (cache) {
        try {
          await cache.put(url, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } }));
        } catch {
          // Cache quota exceeded; image still works from memory.
        }
      }
      const objectUrl = URL.createObjectURL(blob);
      memory.set(key, objectUrl);
      return objectUrl;
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, promise);
  return promise;
}

async function loadLocalCover(localCoverFile: string): Promise<string | null> {
  const key = `local|${localCoverFile}`;
  const cached = memory.get(key);
  if (cached) return cached;
  const running = inflight.get(key);
  if (running) return running;
  const promise = (async () => {
    try {
      const file = await readLocalStoredFile(localCoverFile);
      if (!file) return null;
      const blob = file.type ? file : new Blob([await file.arrayBuffer()], { type: 'image/jpeg' });
      const objectUrl = URL.createObjectURL(blob);
      memory.set(key, objectUrl);
      return objectUrl;
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, promise);
  return promise;
}

export function useCover(
  item: { id: string; imageTag: string | null; localCoverFile?: string | null } | null | undefined,
  width = 320,
): string | null {
  const { session } = useAuth();
  const tag = item?.imageTag ?? null;
  const itemId = item?.id ?? '';
  const localCoverFile = item?.localCoverFile ?? null;
  const [url, setUrl] = useState<string | null>(() => {
    if (localCoverFile) return memory.get(`local|${localCoverFile}`) ?? null;
    if (!session || !itemId || !tag) return null;
    const candidate = `${session.serverUrl}|${jf.imageUrl(session, { Id: itemId, ImageTags: { Primary: tag } }, { width })}`;
    return memory.get(candidate) ?? null;
  });

  useEffect(() => {
    let cancelled = false;
    if (localCoverFile) {
      void loadLocalCover(localCoverFile).then((next) => {
        if (!cancelled) setUrl(next);
      });
      return () => {
        cancelled = true;
      };
    }
    if (!session || !itemId || !tag) {
      setUrl(null);
      return;
    }
    void loadCover(session, itemId, tag, width).then((next) => {
      if (!cancelled) setUrl(next);
    });
    return () => {
      cancelled = true;
    };
  }, [localCoverFile, session?.serverUrl, session?.token, itemId, tag, width]);

  return url;
}
