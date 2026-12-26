const C = "mh-v1", SHELL = ["/", "/style.css", "/app.js", "/manifest.json"];
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.addAll(SHELL))));
// Mạng trước, cache khi offline; không cache API hay audio
self.addEventListener("fetch", e => { const u = new URL(e.request.url); if (SHELL.includes(u.pathname)) e.respondWith(fetch(e.request).catch(() => caches.match(e.request))); });
