// Bidhra service worker. All paths are relative to the page that registers it,
// so the game works from a GitHub Pages project folder (or any sub-folder).
// `scripts/publish.mjs` replaces the two placeholders below with the real list
// of built files and a version hash.

const VERSION = 'y9onxg';
const PRECACHE = ["./","./index.html","./manifest.webmanifest","./icons/icon-192.png","./icons/icon-512.png","./assets/art-DfU7t21o.js","./assets/audio-DNZgD-z2.js","./assets/content-sfUbK8mh.js","./assets/index-CMeUoUf-.js","./assets/plants-C89ZLAio.js","./assets/rules-BO7k77Cm.js","./assets/style-CArOmLN6.css","./assets/ui-ji_7oHB9.js"];
const CACHE = 'bidhra-' + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bidhra-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('./index.html').then((page) => page || Response.error()));
    }),
  );
});
