// Chỉ cache phần vỏ app; ưu tiên mạng để bản mới lên ngay.
const CACHE = "mch-shell-v2";
const SHELL = ["./", "index.html", "style.css", "config.js", "device.js", "store.js", "drive.js", "app.js", "manifest.json"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
