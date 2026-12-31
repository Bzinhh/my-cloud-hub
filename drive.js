// KẾT NỐI GOOGLE DRIVE. Chỉ bật khi config.js có CLIENT_ID; nếu không, app dùng dữ liệu mẫu (store.js).
(function () {
  const C = window.CONFIG;
  if (!C.CLIENT_ID) return;

  const API = "https://www.googleapis.com/drive/v3", UP = "https://www.googleapis.com/upload/drive/v3";
  const FOLDER = "application/vnd.google-apps.folder";
  const FIELDS = "id,name,mimeType,parents,createdTime,modifiedTime,size,thumbnailLink,webViewLink,appProperties,permissionIds,imageMediaMetadata(width,height,rotation)";
  const CACHE = "mch-drive-cache", SESSION = "mch-token", REMEMBER = "mch-remember";
  const DAYS = C.REMEMBER_DAYS || 15;
  let token = null, rootId = C.ROOT_FOLDER_ID || "", items = [], pageToken = null, loadedAt = 0, tokenClient;

  const read = (s, k) => { try { return JSON.parse(s.getItem(k)); } catch (e) { return null; } };
  const write = (s, k, v) => { try { s.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const saveCache = () => write(localStorage, CACHE, items.map(({ url, content, ...f }) => f));

  const gis = () => new Promise((ok, fail) => {
    if (window.google?.accounts?.oauth2) return ok();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.onload = ok;
    s.onerror = () => { s.remove(); fail(new Error("Không tải được thư viện đăng nhập Google")); };
    document.head.append(s);
  });

  const expired = () => { token = null; try { localStorage.removeItem(SESSION); } catch (e) {} dispatchEvent(new Event("auth-expired")); };

  async function call(url, opt = {}) {
    if (!token || Date.now() > token.exp) { expired(); throw new Error("Phiên đăng nhập đã hết, hãy đăng nhập lại"); }
    const r = await fetch(url, { ...opt, headers: { Authorization: "Bearer " + token.value, ...opt.headers } });
    if (r.status === 401) { expired(); throw new Error("Phiên đăng nhập đã hết, hãy đăng nhập lại"); }
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error?.message || "Drive báo lỗi " + r.status);
    return r;
  }
  const json = async (url, opt) => (await call(url, opt)).json();
  const sendJson = (url, method, body) => json(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const qs = o => new URLSearchParams(o).toString();
  const pid = p => p === "root" ? rootId : p;

  async function list(q) {
    let out = [], next = "";
    do {
      const r = await json(`${API}/files?${qs({ q, pageSize: 1000, fields: `nextPageToken,files(${FIELDS})`, ...(next && { pageToken: next }) })}`);
      out = out.concat(r.files); next = r.nextPageToken;
    } while (next);
    return out;
  }

  function map(x, parent) {
    const folder = x.mimeType === FOLDER, m = x.imageMediaMetadata, turned = m && m.rotation % 2 === 1;
    return {
      id: x.id, name: x.name, parent, folder, mime: folder ? "folder" : x.mimeType,
      created: Date.parse(x.createdTime), modified: x.modifiedTime, size: +x.size || 0,
      tags: (x.appProperties?.tags || "").split(",").filter(Boolean), device: x.appProperties?.device || "",
      pin: x.appProperties?.pin === "1", tamAt: +x.appProperties?.tamAt || 0, public: !!x.permissionIds?.includes("anyoneWithLink"),
      url: x.thumbnailLink ? x.thumbnailLink.replace(/=s\d+$/, "=s600") : "", link: x.webViewLink,
      w: m && (turned ? m.height : m.width), h: m && (turned ? m.width : m.height)
    };
  }

  async function findRoot() {
    if (rootId) return;
    const name = C.ROOT_NAME.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const found = await list(`name='${name}' and mimeType='${FOLDER}' and 'root' in parents and trashed=false`);
    rootId = found[0]?.id || (await sendJson(`${API}/files`, "POST", { name: C.ROOT_NAME, mimeType: FOLDER })).id;
  }

  // Đọc cả cây thư mục bên dưới thư mục gốc, mỗi lượt hỏi tối đa 30 thư mục
  async function loadTree() {
    const start = (await json(`${API}/changes/startPageToken`)).startPageToken;
    const old = new Map(items.map(f => [f.id, f]));
    const out = []; let queue = [rootId];
    while (queue.length) {
      const batch = queue.splice(0, 30), inBatch = new Set(batch);
      for (const x of await list(`(${batch.map(id => `'${id}' in parents`).join(" or ")}) and trashed=false`)) {
        const p = x.parents.find(i => inBatch.has(i));
        const f = map(x, p === rootId ? "root" : p);
        const prev = old.get(f.id);
        if (prev?.content != null && prev.modified === f.modified) f.content = prev.content;
        out.push(f);
        if (f.folder) queue.push(f.id);
      }
    }
    items = out; pageToken = start; loadedAt = Date.now(); saveCache();
    await previews();
  }

  const isText = f => /\.(txt|md)$/i.test(f.name);
  async function content(f) {
    if (f.content == null) f.content = await (await call(`${API}/files/${f.id}?alt=media`)).text();
    return f.content;
  }
  async function previews() {
    const todo = items.filter(f => isText(f) && f.content == null && f.size < 200000).sort((a, b) => b.created - a.created).slice(0, 60);
    await Promise.all(Array.from({ length: 6 }, async () => { while (todo.length) await content(todo.pop()).catch(() => {}); }));
  }

  const get = id => items.find(f => f.id === id);
  const add = x => { const f = map(x, x.parents[0] === rootId ? "root" : x.parents[0]); items.push(f); saveCache(); return f; };
  async function patch(id, body, params = {}) {
    const x = await sendJson(`${API}/files/${id}?${qs({ fields: FIELDS, ...params })}`, "PATCH", body);
    const f = get(id), fresh = map(x, f.parent);
    Object.assign(f, fresh, { url: fresh.url || f.url, content: f.content }); saveCache();
    return f;
  }
  // XHR để biết tiến độ và hủy được
  const put = (url, blob, onProgress, signal) => new Promise((ok, fail) => {
    if (signal?.aborted) return fail(new DOMException("Đã hủy", "AbortError"));
    const x = new XMLHttpRequest();
    x.open("PUT", url); x.setRequestHeader("Authorization", "Bearer " + token.value);
    x.upload.onprogress = e => onProgress?.(e.loaded);
    x.onload = () => x.status < 300 ? ok(JSON.parse(x.responseText)) : fail(new Error("Drive báo lỗi " + x.status));
    x.onerror = () => fail(new Error("Mất kết nối khi đang tải"));
    x.onabort = () => fail(new DOMException("Đã hủy", "AbortError"));
    signal?.addEventListener("abort", () => x.abort(), { once: true });
    x.send(blob);
  });
  // Tải lên kiểu resumable: dùng được cho cả file lớn
  async function send(meta, blob, { onProgress, signal } = {}) {
    const r = await call(`${UP}/files?uploadType=resumable&fields=${encodeURIComponent(FIELDS)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": blob.type || "application/octet-stream" },
      body: JSON.stringify(meta)
    });
    return put(r.headers.get("Location"), blob, onProgress, signal);
  }

  // Kho cá nhân (đã mã hóa) nằm trong thư mục riêng, ngoài thư mục đang hiển thị trên web
  const VAULT_DIR = "My Cloud BZinh Data", VAULT = "vault.bzinh";
  let vaultDir = "", vaultId = "";
  const oldest = list => list.sort((a, b) => a.createdTime.localeCompare(b.createdTime))[0]?.id || "";
  async function findVault() {
    if (!vaultDir) vaultDir = oldest(await list(`name='${VAULT_DIR}' and mimeType='${FOLDER}' and 'root' in parents and trashed=false`));
    if (vaultDir && !vaultId) vaultId = oldest(await list(`name='${VAULT}' and '${vaultDir}' in parents and trashed=false`));
  }

  window.Store = {
    async vaultRead() {
      await findVault();
      return vaultId ? (await call(`${API}/files/${vaultId}?alt=media`, { cache: "no-store" })).text() : null;
    },
    async vaultWrite(text) {
      await findVault();
      const blob = new Blob([text], { type: "application/octet-stream" });
      if (vaultId) return void await json(`${UP}/files/${vaultId}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": "application/octet-stream" }, body: blob });
      if (!vaultDir) vaultDir = (await sendJson(`${API}/files`, "POST", { name: VAULT_DIR, mimeType: FOLDER })).id;
      vaultId = (await send({ name: VAULT, parents: [vaultDir] }, blob)).id;
    },
    mode: "drive",
    all: () => items,
    get,
    hasSession() {
      const t = read(localStorage, SESSION);
      if (this.remembered() && t && Date.now() < t.exp) { token = t; return true; }
      return false;
    },
    // email đã đăng nhập, còn nhớ trong DAYS ngày kể từ lần dùng gần nhất
    remembered() {
      const r = read(localStorage, REMEMBER);
      return r && Date.now() < r.until ? r.email : "";
    },
    prepare: () => gis(),
    // Phải gọi trực tiếp từ cú bấm nút để trình duyệt không chặn cửa sổ Google
    async login() {
      await gis();
      const email = this.remembered();
      await new Promise((ok, fail) => {
        tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: C.CLIENT_ID,
          scope: "https://www.googleapis.com/auth/drive",
          login_hint: email || C.ALLOWED_EMAIL || undefined,
          callback: r => {
            if (r.error) return fail(new Error("Google từ chối: " + r.error));
            if (!google.accounts.oauth2.hasGrantedAllScopes(r, "https://www.googleapis.com/auth/drive")) return fail(new Error("Bạn chưa tích quyền truy cập Drive"));
            token = { value: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 };
            write(localStorage, SESSION, token); ok();
          },
          error_callback: () => fail(new Error("Cửa sổ đăng nhập bị đóng hoặc bị chặn"))
        });
        tokenClient.requestAccessToken(email ? { prompt: "" } : {});
      });
    },
    async init() {
      const { user } = await json(`${API}/about?fields=user(emailAddress,displayName)`);
      if (C.ALLOWED_EMAIL && user.emailAddress.toLowerCase() !== C.ALLOWED_EMAIL.toLowerCase()) {
        this.logout(); throw new Error("Tài khoản này không được phép dùng kho");
      }
      this.user = user;
      write(localStorage, REMEMBER, { email: user.emailAddress, until: Date.now() + DAYS * 864e5 });
      // bản lưu tạm chỉ dùng lại cho đúng tài khoản và thư mục
      const owner = user.emailAddress + "|" + C.ROOT_FOLDER_ID;
      if (read(localStorage, CACHE + "-owner") !== owner) { items = []; write(localStorage, CACHE + "-owner", owner); }
      else items = read(localStorage, CACHE) || [];
      await findRoot(); await loadTree();
    },
    logout() {
      if (token) window.google?.accounts.oauth2.revoke(token.value, () => {});
      token = null; items = [];
      try { localStorage.removeItem(SESSION); localStorage.removeItem(REMEMBER); localStorage.removeItem(CACHE); localStorage.removeItem(CACHE + "-owner"); } catch (e) {}
    },
    // trả về true nếu Drive có gì mới. Link ảnh thu nhỏ hết hạn nên 30 phút nạp lại một lần.
    async refresh(force) {
      if (!force && Date.now() - loadedAt < 18e5) {
        let next = pageToken, changed = false;
        while (next) {
          const r = await json(`${API}/changes?${qs({ pageToken: next, pageSize: 100, fields: "nextPageToken,newStartPageToken,changes(fileId)" })}`);
          changed = changed || r.changes.length > 0;
          if (r.newStartPageToken && !changed) pageToken = r.newStartPageToken;
          next = r.nextPageToken;
        }
        if (!changed) return false;
      }
      await loadTree(); return true;
    },
    async quota() {
      const q = (await json(`${API}/about?fields=storageQuota`)).storageQuota;
      return { used: +q.usage || 0, limit: +q.limit || 0, trash: +q.usageInDriveTrash || 0 };
    },
    loadContent: id => content(get(id)),
    async createText(parent, name, text) {
      const f = add(await send({ name, mimeType: "text/plain", parents: [pid(parent)], appProperties: { device: Device.get() } }, new Blob([text], { type: "text/plain" })));
      f.content = text;
    },
    async updateText(id, text) {
      const x = await json(`${UP}/files/${id}?uploadType=media&fields=${encodeURIComponent(FIELDS)}`, { method: "PATCH", headers: { "Content-Type": "text/plain; charset=UTF-8" }, body: text });
      Object.assign(get(id), { content: text, size: +x.size, modified: x.modifiedTime }); saveCache();
    },
    async upload(parent, file, opt) {
      add(await send({ name: file.name, mimeType: file.type || undefined, parents: [pid(parent)], appProperties: { device: Device.get() } }, file, opt));
    },
    async createFolder(parent, name) {
      return add(await sendJson(`${API}/files?fields=${encodeURIComponent(FIELDS)}`, "POST", { name, mimeType: FOLDER, parents: [pid(parent)] }));
    },
    async rename(id, name) { await patch(id, { name }); },
    async move(ids, parent) {
      for (const id of ids) {
        const f = get(id);
        if (id === parent || f.parent === parent) continue;
        await patch(id, {}, { addParents: pid(parent), removeParents: pid(f.parent) });
        f.parent = parent; saveCache();
      }
    },
    // Chuyển vào Thùng rác (khôi phục được trong 30 ngày)
    async remove(ids) {
      for (const id of ids) {
        await sendJson(`${API}/files/${id}`, "PATCH", { trashed: true });
        const gone = new Set([id]);
        for (let n = 0; n !== gone.size;) { n = gone.size; items.forEach(f => gone.has(f.parent) && gone.add(f.id)); }
        items = items.filter(f => !gone.has(f.id)); saveCache();
      }
    },
    async setTags(id, tags) {
      const value = tags.join(",");
      if (new TextEncoder().encode("tags" + value).length > 124) throw new Error("Quá nhiều tag cho một file");
      const tamAt = tags.includes("tam") ? String(get(id).tamAt || Date.now()) : null;
      await patch(id, { appProperties: { tags: value, tamAt } });
    },
    async setPin(id, on) { await patch(id, { appProperties: { pin: on ? "1" : null } }); },
    // file đã xóa (nằm trong kho này), mới nhất trước
    async trash() {
      const known = new Set([rootId, ...items.filter(f => f.folder).map(f => f.id)]);
      const r = await json(`${API}/files?${qs({ q: "trashed=true", pageSize: 1000, fields: "files(id,name,size,mimeType,parents,trashedTime,explicitlyTrashed)" })}`);
      return r.files.filter(f => f.explicitlyTrashed && f.parents?.some(i => known.has(i)))
        .map(f => ({ id: f.id, name: f.name, size: +f.size || 0, folder: f.mimeType === FOLDER, at: Date.parse(f.trashedTime) || 0 }))
        .sort((a, b) => b.at - a.at);
    },
    async restore(id) { await sendJson(`${API}/files/${id}`, "PATCH", { trashed: false }); await loadTree(); },
    async share(id) {
      await sendJson(`${API}/files/${id}/permissions`, "POST", { type: "anyone", role: "reader" });
      const f = get(id); f.public = true; saveCache(); return f.link;
    },
    async unshare(id) {
      await call(`${API}/files/${id}/permissions/anyoneWithLink`, { method: "DELETE" });
      get(id).public = false; saveCache();
    },
    async blob(id) {
      if (get(id).mime.startsWith("application/vnd.google-apps")) throw new Error("File Google Docs/Sheets chỉ mở được trên Drive");
      return (await call(`${API}/files/${id}?alt=media`)).blob();
    }
  };
})();
