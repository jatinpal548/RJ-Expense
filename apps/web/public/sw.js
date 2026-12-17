/* RJ Expense service worker.
 * Caches the app shell, Next static assets, icons and the self-hosted OCR engine so the app opens and
 * worker expense entry works offline. Never caches cross-origin traffic (Supabase API, auth, storage):
 * financial data always comes from the server, and offline entries live in IndexedDB until sent.
 */
const VERSION = 'rjps-v2';
const SHELL = ['/', '/login', '/language', '/worker', '/worker/expense', '/worker/voice', '/worker/records', '/owner', '/manifest.webmanifest', '/brand/logo.png', '/brand/mark.png', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const isStatic = (url) => url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/vendor/') || url.pathname.startsWith('/icons/');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isStatic(url)) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(url.pathname, copy)); }
      return res;
    }).catch(async () => (await caches.match(url.pathname))
      || (url.pathname.startsWith('/worker') ? await caches.match('/worker') : null)
      || (url.pathname.startsWith('/owner') ? await caches.match('/owner') : null)
      || (await caches.match('/'))
      || Response.error()));
  }
});
