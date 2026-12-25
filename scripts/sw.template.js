/* Service worker: кешує лише статичну оболонку застосунку. Генерується під час збірки. */
const VERSION = '__VERSION__';
const CACHE = 'drum-shell-' + VERSION;
const PRECACHE = __PRECACHE__;
const SCOPE = new URL(self.registration.scope).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('drum-shell-') && k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim()),
  );
});

const LAB = SCOPE + 'lab/';
const LINKS = SCOPE + 'links';
const API = SCOPE + 'api/';

// Нормалізує шлях навігації до файлу в кеші: /x/ -> /x/index.html, /x -> /x/index.html.
function navPath(pathname) {
  if (pathname.endsWith('/')) return pathname + 'index.html';
  if (!/\.[a-z0-9]+$/i.test(pathname.split('/').pop())) return pathname + '/index.html';
  return pathname;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (url.pathname.startsWith(API)) return; // дані бази: лише мережа, без кешу
  const isNav = req.mode === 'navigate';
  if (!isNav && !PRECACHE.includes(url.pathname)) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const key = isNav ? navPath(url.pathname) : url.pathname;
      const hit = await cache.match(key, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch (e) {
        // Оболонка Studio — лише для невідомих шляхів поза /lab/ та /links/.
        if (isNav && !url.pathname.startsWith(LAB) && !url.pathname.startsWith(LINKS)) { const idx = await cache.match(SCOPE + 'index.html'); if (idx) return idx; }
        throw e;
      }
    }),
  );
});
