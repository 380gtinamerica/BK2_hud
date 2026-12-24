const APP_CACHE = "bk2-hud-v7";
const TILE_CACHE = "bk2-map-tiles-v1";

const APP_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-512-maskable.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) =>
      Promise.allSettled(
        APP_ASSETS.map((asset) =>
          cache.add(asset).catch(() => null)
        )
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== APP_CACHE && key !== TILE_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

function isCartoTile(url) {
  return (
    url.hostname.endsWith("basemaps.cartocdn.com") &&
    /\/\d+\/\d+\/\d+(?:@2x)?\.png$/i.test(url.pathname)
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Offline-first map tile caching (preserves bk2-map-tiles-v1 across app updates)
  if (isCartoTile(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          // Refresh silently in background when online
          fetch(request)
            .then((res) => {
              if (res && (res.ok || res.type === "opaque")) {
                cache.put(request, res.clone());
              }
            })
            .catch(() => {});
          return cached;
        }

        try {
          const networkRes = await fetch(request);
          if (networkRes && (networkRes.ok || networkRes.type === "opaque")) {
            cache.put(request, networkRes.clone());
          }
          return networkRes;
        } catch {
          return new Response("", { status: 503, statusText: "Offline tile miss" });
        }
      })
    );
    return;
  }

  // Same-origin app shell: network-first for HTML/manifest so updates land cleanly,
  // with cache fallback for offline reliability
  if (url.origin === self.location.origin) {
    const isDocumentOrManifest =
      request.mode === "navigate" ||
      url.pathname.endsWith("/") ||
      url.pathname.endsWith("/index.html") ||
      url.pathname.endsWith("/manifest.json");

    if (isDocumentOrManifest) {
      event.respondWith(
        fetch(request)
          .then((networkRes) => {
            if (networkRes && networkRes.ok) {
              const copy = networkRes.clone();
              caches.open(APP_CACHE).then((cache) => cache.put(request, copy));
            }
            return networkRes;
          })
          .catch(async () => {
            const cached = await caches.match(request);
            return cached || caches.match("./index.html");
          })
      );
      return;
    }

    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const copy = networkRes.clone();
            caches.open(APP_CACHE).then((cache) => cache.put(request, copy));
          }
          return networkRes;
        });
      })
    );
  }
});
