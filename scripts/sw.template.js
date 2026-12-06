/* Service worker: кешує лише статичну оболонку застосунку. Генерується під час збірки. */
const VERSION = '__VERSION__';
const CACHE = 'drum-shell-' + VERSION;
const PRECACHE = __PRECACHE__;
const SCOPE = new URL(self.registration.scope).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('drum-shell-') && k !== CACHE).map((k) => caches.delete(k)))),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  const isNav = req.mode === 'navigate';
  if (!isNav && !PRECACHE.includes(url.pathname)) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(isNav ? SCOPE : url.pathname, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch (e) {
        if (isNav) { const idx = await cache.match(SCOPE + 'index.html'); if (idx) return idx; }
        throw e;
      }
    }),
  );
});
