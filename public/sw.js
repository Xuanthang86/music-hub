const CACHE_NAME = "mh-v57";
const SHELL = [
  "/",
  "/manifest.json",
  "/assets/logo-music-hub.png",
  "/assets/logo-mark.png",
  "/css/tokens.css",
  "/css/layout.css",
  "/css/components.css",
  "/css/admin.css",
  "/js/main.js",
  "/js/api.js",
  "/js/ui.js",
  "/js/search.js",
  "/js/player.js",
  "/js/views/home.js",
  "/js/views/library.js",
  "/js/views/user.js",
  "/js/views/admin.js",
  "/js/views/admin/shared.js",
  "/js/views/admin/dashboard.js",
  "/js/views/admin/analytics.js",
  "/js/views/admin/songs.js",
  "/js/views/admin/moderation.js",
  "/js/views/admin/catalog.js",
  "/js/views/admin/ingestion.js",
  "/js/views/admin/system.js"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL).catch(() => {}))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Network-first for shell assets; never cache /api/* or audio streams
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (SHELL.includes(url.pathname)) {
    event.respondWith(
      fetch(event.request, { cache: "no-store" })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
  }
});
