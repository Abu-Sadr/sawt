const CACHE = 'sawt-shell-v1';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './favicon-32.png',
];
const STATIC_FILE = /\.(?:html|css|js|mjs|png|svg|webmanifest|woff2?)$/i;
const MEDIA_FILE = /\.(?:mp4|webm|mkv|m3u8|mpd|mp3|m4a|aac|ogg|flac|wav|opus)$/i;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(async cache => {
    await cache.addAll(SHELL);
    const index = await cache.match('./index.html');
    if (!index) return;
    const html = await index.text();
    const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:css|js|mjs))["']/gi)]
      .map(match => new URL(match[1], self.registration.scope).href);
    if (assets.length) await cache.addAll(assets);
  }));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('sawt-shell-') && key !== CACHE).map(key => caches.delete(key)))),
    self.clients.claim(),
  ]));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range') || MEDIA_FILE.test(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE).then(cache => cache.put('./index.html', copy));
        }
        return response;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  if (STATIC_FILE.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(cached => cached || fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      }))
    );
  }
});
