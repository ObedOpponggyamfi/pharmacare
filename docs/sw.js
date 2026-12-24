'use strict';
/* Keeps a copy of the whole app so it opens without internet. A new version takes over once every tab is closed. */
const CACHE = 'pharmacare-00a0207fba69', FILES = ["./", "app.css", "app.js", "apple-touch-icon.png", "core.js", "drugs.js", "files.js", "guide.js", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "index.html", "manifest.webmanifest", "native-web.js", "online.js", "vendor/autotable.js", "vendor/jspdf.js", "vendor/pdf-400.ttf", "vendor/pdf-700.ttf", "vendor/plex-latin-400.woff2", "vendor/plex-latin-500.woff2", "vendor/plex-latin-600.woff2", "vendor/plex-latin-700.woff2", "vendor/plex-latin-ext-400.woff2", "vendor/plex-latin-ext-500.woff2", "vendor/plex-latin-ext-600.woff2", "vendor/plex-latin-ext-700.woff2", "vendor/sql-wasm.js", "vendor/sql-wasm.wasm", "vendor/zxing.js", "vendor/zxing_reader.wasm", "web.css"];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('pharmacare-') && n !== CACHE).map(n => caches.delete(n))))));
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET') e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
