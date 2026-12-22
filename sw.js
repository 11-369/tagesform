// Legt die Seite (keine Einträge) auf dem Gerät ab, damit sie ohne Internet öffnet.
const VERSION = 'e3b1edeba872';
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/logic.js', 'js/store.js', 'js/gpx.js', 'js/strava.js', 'js/fit.js', 'js/auswertung.js', 'js/charts.js', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const NAME = 'tagesform-' + VERSION;
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('tagesform-') && k !== NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(NAME).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
