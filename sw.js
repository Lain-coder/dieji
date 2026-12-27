const prefix = "dieji-shell-",
  cacheName = prefix + "__VERSION__";
const assets = [
  "./",
  "./index.html",
  "./app.js",
  "./app.css",
  "./manifest.webmanifest",
  "./180.png",
  "./192.png",
  "./512.png",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cacheName)
      .then((c) =>
        c.addAll(assets.map((a) => new Request(a, { cache: "reload" }))),
      ),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys())
        if (k.startsWith(prefix) && k !== cacheName) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== "GET") return;
  const key = e.request.mode === "navigate" ? "./" : e.request;
  e.respondWith(
    caches
      .open(cacheName)
      .then(async (c) => (await c.match(key)) || fetch(e.request)),
  );
});
