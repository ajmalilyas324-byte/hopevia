// Hopevia offline fallback (Loop 128, hardened Loop 209).
// Network-first for navigations; only the self-contained
// /offline.html is cached (inline style, no app CSS/JS), so no stale
// content is ever served and the offline page renders even with a
// cold HTTP cache. Bump the cache version whenever offline.html
// changes, or existing users keep the old cached copy forever.
const CACHE = "hopevia-offline-v2";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.add(OFFLINE_URL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      // Refresh the cached offline page on every worker update so a
      // changed offline.html reaches existing users (Loop 209 Note 1).
      .then(() => caches.open(CACHE))
      .then((cache) => fetch(OFFLINE_URL, { cache: "no-cache" })
        .then((res) => (res.ok ? cache.put(OFFLINE_URL, res) : undefined))
        .catch(() => undefined))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(() =>
      caches.match(OFFLINE_URL).then((cached) => cached || Response.error())
    )
  );
});
