// LỚP DỮ LIỆU (bản mẫu). Bước 3 thay bằng DriveStore có cùng các hàm này.
(function () {
  const C = window.CONFIG, KEY = "mch-demo-v2";
  const uid = () => Math.random().toString(36).slice(2, 10);
  const ago = (days, mins = 0) => Date.now() - days * 864e5 - mins * 6e4;

  function art(w, h, a, b) {
    const s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${a}"/><circle cx="${w * .72}" cy="${h * .28}" r="${Math.min(w, h) * .12}" fill="#fff" opacity=".8"/><path d="M0 ${h * .72}L${w * .3} ${h * .45}L${w * .52} ${h * .68}L${w * .74} ${h * .52}L${w} ${h * .74}V${h}H0Z" fill="${b}"/></svg>`;
    return "data:image/svg+xml," + encodeURIComponent(s);
  }
  const folder = (id, name, parent) => ({ id, name, parent, folder: true, created: ago(90), tags: [], size: 0, mime: "folder" });
  const txt = (id, name, parent, content, d, m, tags = []) => ({ id, name, parent, content, mime: "text/plain", created: ago(d, m), size: new Blob([content]).size, tags });
  const img = (id, name, parent, w, h, a, b, d, tags = []) => ({ id, name, parent, mime: "image/svg+xml", w, h, url: art(w, h, a, b), created: ago(d, 40), size: w * h / 4, tags });
  const other = (id, name, parent, mime, size, d, tags = []) => ({ id, name, parent, mime, size, created: ago(d, 15), tags });

  const seed = () => [
    folder("anh", "Ảnh", "root"), folder("note", "Ghi chú", "root"), folder("doc", "Tài liệu", "root"), folder("dl", "Du lịch", "anh"),
    txt("t1", "link-can-doc.txt", "note", "Link cần mở trên PC:\nhttps://developers.google.com/drive\nĐọc phần files.list trước.", 0, 5, ["quan_trong"]),
    txt("t2", "di-cho.txt", "note", "Cà phê\nSữa tươi\nTrứng 10 quả\nRau cải", 0, 130),
    txt("t3", "y-tuong-giao-dien.md", "note", "# Ý tưởng\n- Thêm màu nhấn theo mùa\n- Lưới ảnh dày hơn trên PC", 4, 0, ["cong_viec"]),
    img("i1", "hoang-hon.jpg", "dl", 1200, 800, "#f4a261", "#264653", 0, ["dep"]),
    img("i2", "doi-thong.jpg", "dl", 800, 1200, "#8ecae6", "#1b4332", 2, ["dep"]),
    img("i3", "bien-sang-som.jpg", "anh", 1200, 750, "#a9d6e5", "#01497c", 6),
    img("i4", "hinh-nen-dien-thoai.png", "anh", 750, 1334, "#cdb4db", "#3d2c5e", 12),
    img("i5", "nui-may.jpg", "dl", 1400, 900, "#dee2e6", "#495057", 45, ["can_xoa"]),
    other("f1", "hop-dong-thue.pdf", "doc", "application/pdf", 482000, 1, ["quan_trong"]),
    other("f2", "bo-cai-font.zip", "doc", "application/zip", 12800000, 9),
    other("f3", "video-sinh-nhat.mp4", "root", "video/mp4", 58400000, 20),
    other("f4", "bang-chi-tieu.xlsx", "doc", "application/vnd.ms-excel", 36000, 200, ["cong_viec"])
  ];

  const fromPhone = new Set(["t2", "i1", "i2", "i4", "f3"]);
  const demo = () => seed().map(f => f.folder ? f : { ...f, device: fromPhone.has(f.id) ? "phone" : f.id === "f4" ? "" : "pc" });
  let items;
  try { items = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  if (!Array.isArray(items)) items = demo();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} };
  const wait = () => new Promise((ok, fail) => setTimeout(() => navigator.onLine === false ? fail(new Error("Mất mạng")) : ok(), 350));
  const get = id => items.find(f => f.id === id);
  const add = f => { items.push(f); save(); return f; };

  const bin = [];
  window.Store = {
    async vaultRead() { try { return localStorage.getItem("mch-demo-vault"); } catch (e) { return null; } },
    async vaultWrite(text) { localStorage.setItem("mch-demo-vault", text); },
    mode: "demo",
    all: () => items,
    get,
    async refresh() { await wait(); },
    async quota() { return { used: items.reduce((n, f) => n + f.size, 0), limit: 15 * 1073741824, trash: 0 }; },
    async createText(parent, name, content) { await wait(); return add({ ...txt(uid(), name, parent, content, 0, 0), device: Device.get() }); },
    async updateText(id, content) { await wait(); Object.assign(get(id), { content, size: new Blob([content]).size }); save(); },
    async upload(parent, file, opt = {}) {
      await wait();
      if (opt.signal?.aborted) throw new DOMException("Đã hủy", "AbortError");
      opt.onProgress?.(file.size);
      const f = { id: uid(), name: file.name, parent, mime: file.type || "application/octet-stream", size: file.size, created: Date.now(), tags: [], device: Device.get() };
      if (/^text\/|\.(txt|md)$/i.test(f.mime + " " + f.name) || /\.(txt|md)$/i.test(f.name)) f.content = await file.text();
      else if (f.mime.startsWith("image/")) {
        // ảnh thu nhỏ để lưu được trong bộ nhớ trình duyệt
        try {
          const bmp = await createImageBitmap(file), k = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
          const c = document.createElement("canvas"); c.width = bmp.width * k; c.height = bmp.height * k;
          c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
          Object.assign(f, { url: c.toDataURL("image/jpeg", .8), w: bmp.width, h: bmp.height });
        } catch (e) {}
      }
      return add(f);
    },
    async createFolder(parent, name) { await wait(); return add({ ...folder(uid(), name, parent), created: Date.now() }); },
    async rename(id, name) { await wait(); get(id).name = name; save(); },
    async move(ids, parent) { await wait(); ids.forEach(i => get(i).parent = parent); save(); },
    async remove(ids) {
      await wait();
      const gone = new Set(ids);
      let grew = true;
      while (grew) { grew = false; items.forEach(f => { if (gone.has(f.parent) && !gone.has(f.id)) { gone.add(f.id); grew = true; } }); }
      bin.push(...items.filter(f => ids.includes(f.id)).map(f => ({ root: f, all: items.filter(x => gone.has(x.id)), at: Date.now() })));
      items = items.filter(f => !gone.has(f.id)); save();
    },
    async setTags(id, tags) { await wait(); const f = get(id); f.tags = tags; f.tamAt = tags.includes("tam") ? f.tamAt || Date.now() : 0; save(); },
    async setPin(id, on) { get(id).pin = on; save(); },
    async trash() { return bin.map(b => ({ id: b.root.id, name: b.root.name, size: b.root.size, folder: !!b.root.folder, at: b.at })).reverse(); },
    async restore(id) { const i = bin.findIndex(b => b.root.id === id); if (i >= 0) { items.push(...bin[i].all); bin.splice(i, 1); save(); } },
    async share(id) { get(id).public = true; save(); return "https://drive.google.com/file/d/vi-du-" + id; },
    async unshare(id) { get(id).public = false; save(); }
  };
})();
