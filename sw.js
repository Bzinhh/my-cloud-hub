// Chỉ cache phần vỏ app; ưu tiên mạng để bản mới lên ngay.
const CACHE = "mch-shell-v10";
const SHELL = ["./", "index.html", "manifest.json"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))));
// Nhận file chia sẻ từ app khác: giữ tạm trong máy, web sẽ hỏi trước khi lưu lên Drive
async function receive(request) {
  const form = await request.formData(), cache = await caches.open("mch-share"), stamp = Date.now();
  let i = 0;
  for (const f of form.getAll("files")) {
    if (!f.name) continue;
    await cache.put(`./shared/${stamp}-${i++}`, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-name": encodeURIComponent(f.name) } }));
  }
  const text = [...new Set(["title", "text", "url"].map(k => form.get(k)).filter(Boolean))].join("\n");
  if (text && !i) await cache.put(`./shared/${stamp}-text`, new Response(text));
  return Response.redirect("./?shared=1", 303);
}
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method === "POST" && u.origin === location.origin && u.pathname.endsWith("/share")) return e.respondWith(receive(e.request));
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
