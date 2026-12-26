const CACHE_NAME = "nya-shell-v15";
const APP_SHELL = [
  "./",
  "./index.html",
  "./reas.html",
  "./tasks.html",
  "./assets/tasks.css",
  "./assets/tasks.js",
  "./core/store.js",
  "./excels-laura.html",
  "./excels-alphine.html",
  "./tickets.html",
  "./carta-porte.html",
  "./david-folios.html",
  "./complementos.html",
  "./respaldo.html",
  "./manifest.webmanifest",
  "./assets/nya-icon.svg",
  "./assets/nya-192.png",
  "./assets/nya-512.png",
  "./vendor/xlsx.full.min.js"
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("nya-shell-") && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      if (response && response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      return response;
    }).catch(() => caches.match(request, { ignoreSearch: true }).then(cached => cached || caches.match("./index.html"))));
    return;
  }
  event.respondWith(caches.match(request, { ignoreSearch: true }).then(cached => cached || fetch(request).then(response => {
    if (response && response.ok && response.type === "basic") caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
    return response;
  })));
});
