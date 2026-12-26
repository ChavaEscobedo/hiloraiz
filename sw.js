// Permite abrir la app sin internet. Guarda una copia de todos los archivos.
// lib/ no cambia: se sirve de la copia. Lo demás: primero la red (máx. 3 s) y si no, la copia.
const CACHE = "tejidos-v1";
const ARCHIVOS = ["./", "index.html", "estilo.css", "app.js", "datos.js", "calculos.js", "excel.js", "catalogo.js", "config.js", "manifest.webmanifest",
  "icono-192.png", "icono-512.png", "lib/figtree.woff2", "lib/jsbarcode.min.js", "lib/zxing.min.js",
  "lib/firebase-app.js", "lib/firebase-auth.js", "lib/firebase-firestore.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => x.startsWith("tejidos-") && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), copia = await c.match(e.request, { ignoreSearch: true });
    if (copia && u.pathname.includes("/lib/")) return copia;
    const red = fetch(e.request, { cache: "no-cache" }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!copia) return red;
    red.catch(() => {});
    return Promise.race([red.then(r => r.ok ? r : copia, () => copia), new Promise(s => setTimeout(() => s(copia), 3000))]);
  })());
});
