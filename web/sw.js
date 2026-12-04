// The build stamps the version and the complete list of local assets.
const CACHE_PREFIX = `pennfly:${self.registration.scope}:`;
const CACHE_NAME = CACHE_PREFIX + __CACHE_VERSION__;
const SCOPE = self.registration.scope;
const INDEX = new URL('index.html', SCOPE).href;
const ASSETS = new Set(__PRECACHE_FILES__.map(file => new URL(file, SCOPE).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll([...ASSETS].map(url => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== new URL(SCOPE).origin) return;
  url.search = '';
  const key = url.href === SCOPE ? INDEX : url.href;
  if (!ASSETS.has(key)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(key)) ?? fetch(event.request);
  })());
});
