/* FPL Pro service worker: offline + Web Push. الـ build بيحط النسخة وقايمة الملفات. */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `fpl-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)));
  // مش بنعمل skipWaiting لوحدنا: الواجهة بتقول "في تحديث جديد" والمستخدم يدوس
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return; // الـ API: الواجهة بتتعامل مع الـ offline من IndexedDB
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/', { cacheName: CACHE })));
    return;
  }
  e.respondWith(
    caches.match(req, { cacheName: CACHE }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

// ───── Web Push ─────
// iOS: كل push لازم يطلع إشعار، وإلا أبل بتلغي الاشتراك. فبنعرض إشعار دايمًا حتى لو الـ payload بايظ.
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: 'FPL Pro', body: e.data ? e.data.text() : '' };
  }
  const tag = d.tag || 'fpl';
  e.waitUntil(
    (async () => {
      await self.registration.showNotification(d.title || 'FPL Pro', {
        body: d.body || '',
        tag,
        renotify: true,
        data: { url: d.url || '/' },
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        lang: 'ar',
        dir: 'rtl',
        timestamp: d.ts || Date.now(),
      });
      if (typeof d.badge === 'number' && self.navigator.setAppBadge) {
        try {
          await self.navigator.setAppBadge(d.badge);
        } catch {}
      }
      for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'PUSH', payload: d });
    })(),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of all) {
        if (new URL(c.url).origin !== self.location.origin) continue;
        await c.focus();
        c.postMessage({ type: 'NAVIGATE', url });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});

// لو المتصفح جدّد الاشتراك لوحده: نبعته للسيرفر بالتوكن المحفوظ في IndexedDB
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil(
    (async () => {
      const token = await idbGet('kv', 'token');
      const keyRes = await fetch('/api/push/key');
      const { publicKey } = await keyRes.json();
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uDecode(publicKey) });
      if (token)
        await fetch('/api/subscribe', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ subscription: sub.toJSON() }),
        });
    })(),
  );
});

function b64uDecode(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

function idbGet(store, key) {
  return new Promise((resolve) => {
    const open = indexedDB.open('fpl', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('cache');
      open.result.createObjectStore('kv');
    };
    open.onerror = () => resolve(undefined);
    open.onsuccess = () => {
      const r = open.result.transaction(store).objectStore(store).get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(undefined);
    };
  });
}
