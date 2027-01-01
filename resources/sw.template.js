/* OpenBook service worker: precached app shell + runtime cache for same-origin assets. */
const CACHE_NAME = 'openbook-shell-__CACHE_VERSION__';
const PRECACHE = __PRECACHE_MANIFEST__;
const SCOPE = self.registration.scope;
const INDEX_URL = new URL('./', SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(PRECACHE.map((entry) => new URL(entry, SCOPE).href));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith('openbook-shell-') && key !== CACHE_NAME).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

function cacheable(response) {
  return response?.ok;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          // Bypass the HTTP cache so GitHub Pages doesn't keep serving an outdated index.
          const fresh = await fetch(request, { cache: 'no-store' });
          if (cacheable(fresh)) cache.put(INDEX_URL, fresh.clone()).catch(() => undefined);
          return fresh;
        } catch {
          const cached = (await cache.match(INDEX_URL)) || (await cache.match(request));
          return cached || Response.error();
        }
      })(),
    );
    return;
  }

  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const hit = await cache.match(request, { ignoreVary: true });
        if (hit) return hit;
        try {
          const response = await fetch(request);
          if (cacheable(response)) cache.put(request, response.clone()).catch(() => undefined);
          return response;
        } catch {
          return Response.error();
        }
      })(),
    );
    return;
  }

  // Manifest/icons and other same-origin files: network first, cache fallback.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (cacheable(response)) cache.put(request, response.clone()).catch(() => undefined);
        return response;
      } catch {
        const cached = await cache.match(request);
        return cached || Response.error();
      }
    })(),
  );
});
