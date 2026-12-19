// Clipnote Go service worker: offline app shell + Android share target.
const VERSION = "go-v2";
const SHELL = [
  "./", "index.html", "style.css", "app.js", "idb.js", "extract.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png",
  "vendor/tesseract.min.js", "vendor/worker.min.js",
  "vendor/core/tesseract-core-simd-lstm.wasm.js", "vendor/core/tesseract-core-lstm.wasm.js",
  "lang/eng.traineddata.gz"
];

importScripts("idb.js");

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname.endsWith("/share-target")) {
    e.respondWith(receiveShare(e.request));
    return;
  }
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Cache first, then network; keep a copy of anything new (e.g. the Hindi model).
  e.respondWith(
    caches.match(e.request, { ignoreSearch: url.pathname.endsWith("/") || url.pathname.endsWith("index.html") }).then(hit => {
      const net = fetch(e.request).then(res => {
        if (res.ok) caches.open(VERSION).then(c => c.put(e.request, res.clone()));
        return res;
      });
      return hit || net.catch(() => caches.match("index.html"));
    })
  );
});

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll("media").filter(f => f && f.size);
    const item = {
      id: "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: Date.now(),
      title: String(form.get("title") || ""),
      text: String(form.get("text") || ""),
      url: String(form.get("url") || ""),
      files: files.map(f => ({ name: f.name, type: f.type, blob: f }))
    };
    await IDB.put("inbox", item);
  } catch (err) {
    // Fall through: the app opens and shows nothing new.
  }
  return Response.redirect("./?shared=1", 303);
}
