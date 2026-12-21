// Football Career service worker: faster repeat visits and offline play.
//  - data files with a content hash (?v=...) and Vite's hashed /assets/ never change: cache first
//  - everything else (index.html, the asset manifest, icons...): network first, cache as fallback
// When a fresh asset manifest arrives, cached data files of older versions are deleted.
// Kill switch: deploy a sw.js that only calls self.registration.unregister().

const CACHE = 'football-career-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

function isImmutable(url) {
  return url.searchParams.has('v') || /\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(js|css|woff2?)$/.test(url.pathname);
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') cache.put(request, response.clone()).catch(() => {});
  return response;
}

async function networkFirst(request, onFresh) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
      if (onFresh) onFresh(response.clone(), cache);
    }
    return response;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (hit) return hit;
    throw e;
  }
}

/** drops cached data files whose hash is not in the current manifest */
async function prune(manifestResponse, cache) {
  try {
    const manifest = await manifestResponse.json();
    if (!manifest.files || !manifest.hashes) return;
    const current = new Set(manifest.files.map((f, i) => `${f}?v=${manifest.hashes[i]}`));
    for (const request of await cache.keys()) {
      const url = new URL(request.url);
      const i = url.pathname.indexOf('/data/');
      if (i < 0 || !url.searchParams.has('v')) continue;
      const key = decodeURIComponent(url.pathname.substring(i + 6)) + '?v=' + url.searchParams.get('v');
      if (!current.has(key)) await cache.delete(request);
    }
  } catch {
    // keep the cache as it is
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.headers.has('range')) return; // media streaming
  if (isImmutable(url)) {
    event.respondWith(cacheFirst(request));
  } else if (url.pathname.endsWith('/data/manifest.json')) {
    event.respondWith(networkFirst(request, (response, cache) => event.waitUntil(prune(response, cache))));
  } else {
    event.respondWith(networkFirst(request));
  }
});
