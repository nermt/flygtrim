// Flygtrim service worker. Höj VERSION vid varje publicering så att appen erbjuder omladdning.
const VERSION = '1.1.0';
const CACHE = `flygtrim-${VERSION}`;
const SHELL = [
  './', './index.html', './styles.css', './config.js', './logic.js', './app.js',
  './vendor/supabase.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('flygtrim-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (ev) => { if (ev.data === 'skipWaiting') self.skipWaiting(); });

// Bara appens egna filer cachas. Anrop till Supabase och Claude går alltid direkt till nätet.
self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== self.location.origin) return;
  ev.respondWith(
    caches.match(ev.request, { ignoreSearch: true }).then((hit) => hit || fetch(ev.request).catch(() => caches.match('./index.html')))
  );
});
