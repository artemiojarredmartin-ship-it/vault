/* Vault service worker: makes the app installable and usable offline.
 * Network first (so updates show up right away), cache as the offline fallback.
 * Bump VERSION with the ?v= tags in index.html. */
const VERSION = '3.65';
const CACHE = 'vault-' + VERSION;
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './css/style.css?v=' + VERSION,
  './js/core.js?v=' + VERSION, './js/storage.js?v=' + VERSION, './js/camera.js?v=' + VERSION,
  './js/content.js?v=' + VERSION, './js/league.js?v=' + VERSION, './js/stage.js?v=' + VERSION, './js/folds.js?v=' + VERSION, './js/demo.js?v=' + VERSION, './js/cue.js?v=' + VERSION, './js/setup.js?v=' + VERSION, './js/sharp.js?v=' + VERSION, './js/atlas.js?v=' + VERSION, './js/terrain.js?v=' + VERSION, './js/air.js?v=' + VERSION, './js/map.js?v=' + VERSION, './js/boot.js?v=' + VERSION, './js/halo.js?v=' + VERSION, './js/cloud.js?v=' + VERSION, './js/app.js?v=' + VERSION, './js/story.js?v=' + VERSION, './js/stack.js?v=' + VERSION, './js/ridge.js?v=' + VERSION, './js/lock.js?v=' + VERSION, './js/glass.js?v=' + VERSION, './js/avatar.js?v=' + VERSION, './vendor/three/build/three.module.js',
  './assets/fonts/vault-sans-300.woff2?v=1', './assets/fonts/vault-sans-400.woff2?v=1', './assets/fonts/vault-sans-700.woff2?v=1',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('vault-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // fonts etc. go straight to the network
  // pages always ask GitHub for the newest copy (GitHub lets browsers keep pages for 10 minutes otherwise);
  // everything else carries a ?v= version tag, so a new deploy changes those URLs anyway
  const net = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html') || url.pathname.endsWith('sw.js')
    ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req);
  e.respondWith(
    net.then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});

// v3.54 last-call alerts (sent by the Supabase function `last-call`)
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Vault', {
    body: d.body || 'You still have habits to prove today.',
    icon: './icons/icon-192.png', badge: './icons/icon-192.png',
    tag: d.tag || 'vault', renotify: true, data: { url: d.url || './#/leagues' }
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const win = list.find(c => c.url.startsWith(self.registration.scope));
    if (win) return win.navigate(url).then(c => (c || win).focus()).catch(() => win.focus());
    return self.clients.openWindow(url);
  }));
});
