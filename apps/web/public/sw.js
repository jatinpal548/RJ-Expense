/* RJ Expense service worker.
 * Caches the app shell, Next static assets, icons and the self-hosted OCR engine so the app opens and
 * worker expense entry works offline. Never caches cross-origin traffic (Supabase API, auth, storage):
 * financial data always comes from the server, and offline entries live in IndexedDB until sent.
 */
const VERSION = 'rjps-v4';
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

/* ---- Web Share Target: keep the shared screenshot/text on this device until a signed-in user uses it ---- */
function saveShare(item) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('rjps-share', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('inbox', { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('inbox', 'readwrite');
      tx.objectStore('inbox').put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
  });
}

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const files = [];
    for (const f of form.getAll('media')) {
      if (f && typeof f === 'object' && f.size > 0 && f.size <= 10 * 1024 * 1024 && /^(image\/|application\/pdf)/.test(f.type)) {
        files.push({ name: f.name, type: f.type, blob: new Blob([await f.arrayBuffer()], { type: f.type }) });
      }
    }
    const text = [form.get('title'), form.get('text'), form.get('url')].filter((v) => typeof v === 'string' && v.trim()).join('\n').slice(0, 4000);
    await saveShare({ id: 'latest', files: files.slice(0, 1), text, at: Date.now() });
  } catch (e) { /* the /share page shows "nothing was shared" */ }
  return Response.redirect('/share', 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method === 'POST' && new URL(req.url).pathname === '/share-target') {
    event.respondWith(receiveShare(req));
    return;
  }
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

/* ---- Web Push: privacy-friendly text only (no amounts or names); tapping opens the matching screen ---- */
self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (e) { /* malformed: show a generic notice */ }
  const url = typeof msg.url === 'string' && msg.url.startsWith('/') ? msg.url : '/';
  event.waitUntil(self.registration.showNotification(msg.title || 'RJ Expense', {
    body: msg.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: msg.tag, data: { url }, lang: 'en-IN',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) { await win.focus(); if ('navigate' in win) await win.navigate(url).catch(() => {}); return; }
    await self.clients.openWindow(url); // the auth guard sends signed-out users to login first
  })());
});
