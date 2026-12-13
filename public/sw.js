// The shop as an installable app. Pages come from the network first (so
// prices and stock are always current) with the last copy kept for when the
// phone is offline; Next's built files, which never change, from the cache.
// Data (Firebase) is never cached here. It also shows push notifications
// (functions/push.js sends data-only messages) and opens their page on tap.
const CACHE = 'shop-v2';
const OFFLINE = '/';

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.add(OFFLINE))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/_next/static/') ||
    /\.(png|jpg|jpeg|webp|svg|woff2?)$/.test(url.pathname)
  ) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match(OFFLINE))),
    );
  }
});

// A push: {data: {title, body, url, tag, image}} from Firebase Cloud Messaging.
function pushData(e) {
  let j = {};
  try {
    j = e.data ? e.data.json() : {};
  } catch {
    j = {body: e.data ? e.data.text() : ''};
  }
  const d = j.data || j.notification || j;
  return {
    title: String(d.title || 'New message').slice(0, 80),
    body: String(d.body || '').slice(0, 240),
    url: sameSite(d.url),
    tag: String(d.tag || ''),
    image: /^https:\/\//.test(d.image || '') ? d.image : '',
  };
}

// Only pages of this shop are opened from a notification.
function sameSite(u) {
  try {
    const url = new URL(String(u || '/'), self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search + url.hash : '/';
  } catch {
    return '/';
  }
}

self.addEventListener('push', (e) => {
  const d = pushData(e);
  const opts = {
    body: d.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: {url: d.url},
  };
  if (d.tag) {
    opts.tag = d.tag;
    opts.renotify = true;
  }
  if (d.image) opts.image = d.image;
  e.waitUntil(self.registration.showNotification(d.title, opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = sameSite(e.notification.data && e.notification.data.url);
  e.waitUntil(
    self.clients.matchAll({type: 'window', includeUncontrolled: true}).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (open && 'navigate' in open) return open.focus().then((c) => (c || open).navigate(url));
      return self.clients.openWindow(url);
    }),
  );
});
