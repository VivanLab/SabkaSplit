// SabkaSplit service worker. Bump CACHE_VERSION on every deploy that
// changes the app shell, so phones get the new version (not a stale shell).
const CACHE_VERSION = 'ss-v1.12.81';
const SHELL = ['/', '/index.html', '/style.css?v=ss-v1.12.81', '/app.js?v=ss-v1.12.81', '/style-2.css?v=ss-v1.12.81', '/style-3.css?v=ss-v1.12.81', '/style-4.css?v=ss-v1.12.81', '/style-5.css?v=ss-v1.12.81', '/style-6.css?v=ss-v1.12.81', '/install.js?v=ss-v1.12.81', '/app-core.js?v=ss-v1.12.81', '/app-chat.js?v=ss-v1.12.81', '/app-auth.js?v=ss-v1.12.81', '/app-shell.js?v=ss-v1.12.81', '/app-activity.js?v=ss-v1.12.81', '/app-views.js?v=ss-v1.12.81', '/app-detail.js?v=ss-v1.12.81', '/app-settlements.js?v=ss-v1.12.81', '/app-receipt.js?v=ss-v1.12.81', '/date-wheel.js?v=ss-v1.12.81', '/cashbook.js?v=ss-v1.12.81', '/cashbook-2.js?v=ss-v1.12.81', '/pdf-import.js?v=ss-v1.12.81', '/csv-import.js?v=ss-v1.12.81', '/push-settings.js?v=ss-v1.12.81', '/app-boot.js?v=ss-v1.12.81',  '/names.js?v=ss-v1.12.81', '/calc.js?v=ss-v1.12.81', '/photo.js?v=ss-v1.12.81', '/activity.js?v=ss-v1.12.81', '/balances.js?v=ss-v1.12.81', '/category-filter.js?v=ss-v1.12.81', '/entry-detail.js?v=ss-v1.12.81', '/route.js?v=ss-v1.12.81', '/update.js?v=ss-v1.12.81', '/fonts/noto-devanagari.woff2','/manifest.webmanifest', '/icon.svg', '/icon-192.png'];
// Heavy lazy libs (receipt/autocrop/qrcode/pdf ~141KB) precache NAHI hote:
// pehle istemal par load hokar staleWhileRevalidate se cache ho jate hain.
// qrcode.js / receipt.js / autocrop.js are lazy-loaded on demand and cached then.

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

async function putInCache(request, response) {
  if (!response || !response.ok) return;
  const copy = response.clone();
  const cache = await caches.open(CACHE_VERSION);
  await cache.put(request, copy);
}

// HTML hamesha network-first: naya deploy turant naye versioned JS/CSS ki
// taraf ishara karega. Net na ho tabhi cached shell chalega.
async function networkFirst(request) {
  try {
    const response = await fetch(request);
    await putInCache(request, response);
    // '/' aur '/index.html' dono naam se taaki offline navigation mile.
    if (new URL(request.url).pathname === '/') {
      const cache = await caches.open(CACHE_VERSION);
      await cache.put('/index.html', response.clone());
    }
    return response;
  } catch {
    return (await caches.match(request, { ignoreSearch: true }))
      || (await caches.match('/index.html'))
      || (await caches.match('/'));
  }
}

// Versioned assets stale-while-revalidate: turant cache se, peeche se fresh.
// Naye version ke URL alag hote hain, isliye purana code chipka nahi rehta.
async function staleWhileRevalidate(event) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(event.request);
  const network = fetch(event.request)
    .then(async (response) => { await putInCache(event.request, response); return response; })
    .catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const response = await network;
  return response || caches.match('/index.html');
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // API always from network; money data is never cached
  const isHtml = e.request.mode === 'navigate'
    || url.pathname === '/'
    || url.pathname.endsWith('.html');
  e.respondWith(isHtml ? networkFirst(e.request) : staleWhileRevalidate(e));
});

// Web Push: phone notification when SabkaSplit is closed/background.
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = {}; }
  const title = data.title || 'SabkaSplit';
  const options = {
    body: data.body || 'You have a new Safe Chat message',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'sabkasplit-chat',
    renotify: data.renotify !== false,
    timestamp: Date.now(),
    data: { url: data.url || '/' },
  };
  e.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    windows.forEach((client) => client.postMessage({ type: 'push-received' }));
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = e.notification.data?.url || '/';
  e.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        client.postMessage({ type: 'open-push', url: target });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
