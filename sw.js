// Service worker : l'appli marche sans connexion. Changer CACHE à chaque nouvelle version.
const CACHE = "remplacements-v2.4.0";
const FICHIERS = ["./", "index.html", "style.css", "core.js", "paie.js", "coffre.js", "guide.js", "planning.js", "app.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  // réseau d'abord (pour recevoir les mises à jour), cache si hors ligne
  e.respondWith(
    fetch(e.request, { cache: "no-cache" }).then((r) => {
      if (r.ok) { const copie = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copie)); }
      return r;
    }).catch(() => caches.open(CACHE).then((c) => c.match(e.request).then((r) => r || c.match(e.request, { ignoreSearch: true }))
      .then((r) => r || (e.request.mode === "navigate" ? c.match("index.html") : Response.error()))))
  );
});
