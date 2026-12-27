const SHELL_CACHE = 'krikbuzz-shell-v11';
const DATA_CACHE = 'krikbuzz-data-v11';
const SHELL = ['/', '/index.html', '/styles.css', '/config.js', '/app.js', '/stickman-3d.js', '/stadium-bg.jpg', '/favicon.svg', '/manifest.webmanifest', '/judge.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept WS or non-match API calls
  if (url.pathname.startsWith('/ws')) return;
  if (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/matches')) return;

  // Network-first for EVERYTHING else (prevents stale HTML/JS/CSS while keeping offline PWA scorecard!)
  const cacheName = url.pathname.startsWith('/api/matches') ? DATA_CACHE : SHELL_CACHE;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(cacheName).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((cached) => {
        if (cached) return cached;
        if (url.pathname.startsWith('/api/matches')) {
          return new Response(JSON.stringify({ offline: true }), { status: 503, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('Offline', { status: 503 });
      }))
  );
});
