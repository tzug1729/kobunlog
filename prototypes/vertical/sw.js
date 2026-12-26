// Only the public shell is available offline. Never intercept API requests,
// account recovery URLs, submissions, external fonts or private responses.
const cacheName = 'kobunlog-shell-v7';
const shell = [
  '/reactions/emotion0.png', '/reactions/emotion1.png',
  '/art/frame0.webp','/art/frame1.webp','/art/frame2.webp','/art/paper.webp',
  '/art/dictionary.webp', '/art/scroll.webp', '/art/plum.webp', '/art/hills.webp',
  '/', '/legacy.js', '/app.js', '/style.css', '/content.js', '/reactions.js',
  '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-180.png',
  '/reactions/aware.png', '/reactions/wokashi.png',
  '/reactions/medetashi.png', '/reactions/utsukushi.png',
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    shell.map(path => new Request(path, { cache: 'reload', credentials: 'omit' }))
  )));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('kobunlog-shell-') && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search) return;
  const admin = request.mode === 'navigate' && /^\/admin\/(categories|posts(\/[a-zA-Z0-9-]+)?)\/?$/.test(url.pathname);
  if (!admin && !shell.includes(url.pathname)) return;
  event.respondWith(fetch(request).catch(async () => {
    const cached = await (await caches.open(cacheName)).match(admin ? '/' : url.pathname);
    return cached || Response.error();
  }));
});
