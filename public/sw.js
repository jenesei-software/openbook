/* OpenBook service worker: offline app shell + cached hashed assets. */
const CACHE_NAME = 'openbook-shell-v3';

self.addEventListener('install', () => {
  self.skipWaiting();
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

function isCacheable(response) {
  return response && (response.ok || response.type === 'opaque');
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
          // Bypass the HTTP cache: GitHub Pages caches index.html for minutes and would
          // otherwise keep pointing the installed app at an outdated bundle.
          const fresh = await fetch(request, { cache: 'no-store' });
          if (isCacheable(fresh)) void cache.put(request, fresh.clone());
          return fresh;
        } catch {
          const shell = await cache.match(request);
          if (shell) return shell;
          const scope = self.registration.scope;
          const fallback = await cache.match(new URL('./index.html', scope).href);
          return fallback || Response.error();
        }
      })(),
    );
    return;
  }

  // Only hashed build assets are cached; everything else goes straight to the network
  // so a stale worker can never pin development modules or mutable files.
  if (!url.pathname.includes('/assets/')) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(request, { ignoreVary: true });
      if (hit) return hit;
      try {
        const response = await fetch(request);
        if (isCacheable(response)) void cache.put(request, response.clone());
        return response;
      } catch {
        return Response.error();
      }
    })(),
  );
});
