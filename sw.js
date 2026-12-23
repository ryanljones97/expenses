// Service worker: makes the app work offline.
//
// RELEASING A CHANGE: bump VERSION. Installed copies then download the new
// files in the background and offer a "Reload" bar (they never swap files
// under you mid-edit). tests/sw.test.js checks ASSETS matches the files on disk.

const VERSION = 'v15';
const CACHE = `expenses-${VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon.svg',
  './js/app.js',
  './js/backup.js',
  './js/balances.js',
  './js/categories.js',
  './js/db.js',
  './js/dom.js',
  './js/expenses.js',
  './js/money.js',
  './js/store.js',
  './js/totals.js',
  './js/views/balances.js',
  './js/views/categories.js',
  './js/views/category.js',
  './js/views/entries.js',
  './js/views/expense-form.js',
  './js/views/fixed.js',
  './js/views/income.js',
  './js/views/main.js',
  './js/views/savings.js',
  './js/views/settings.js',
  './js/views/transactions.js',
  './js/views/ui.js',
];

// On a dev server, always try the network first so edits show up immediately.
const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('expenses-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page asks for this when the user taps "Reload" on the update bar.
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Only our own files. Anything else goes straight to the
  // network, untouched and never cached (the app itself makes no such requests).
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(DEV ? networkFirst(req) : cacheFirst(req));
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    return await fetch(req);
  } catch (err) {
    // Offline and not cached: page navigations get the app shell.
    if (req.mode === 'navigate') return cache.match('./index.html');
    throw err;
  }
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req, { cache: 'no-store' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') return cache.match('./index.html');
    throw err;
  }
}
