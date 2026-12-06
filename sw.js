// LHFM Admin – service worker
// Mindig a hálózatról tölt (így minden Vercel-frissítés azonnal megjelenik),
// és csak akkor használja a mentett példányt, ha nincs internet.
const CACHE = 'lhfm-shell-v1';
const SHELL = ['/', '/index.html', '/config.js', '/manifest.webmanifest', '/logo-light.png', '/logo.png', '/icon-192.png', '/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, fontok, CDN: nem nyúlunk hozzá
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match('/') : undefined)).then(r => r || Response.error()))
  );
});
