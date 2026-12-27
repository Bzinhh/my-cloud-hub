(function () {
  const C = window.CONFIG, S = window.Store;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pref = (k, d) => { try { return JSON.parse(localStorage.getItem("mch-" + k)) ?? d; } catch (e) { return d; } };
  const setPref = (k, v) => { try { localStorage.setItem("mch-" + k, JSON.stringify(v)); } catch (e) {} };

  const st = { fq: "", from: "all", tab: pref("tab", "feed"), dir: "root", type: "all", sel: new Set(), shown: [] };

  // ---------- tiện ích ----------
  const isImg = f => f.mime.startsWith("image/");
  const isTxt = f => /\.(txt|md)$/i.test(f.name);
  const fold = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  const size = n => n >= 1073741824 ? (n / 1073741824).toFixed(2) + " GB" : n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(0) + " KB" : (n / 1048576).toFixed(1) + " MB";
  const when = t => new Date(t).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });
  const files = () => S.all().filter(f => !f.folder);
  const path = id => { const out = []; for (let f = S.get(id); f; f = S.get(f.parent)) out.unshift(f); return out; };
  const pathText = id => [C.ROOT_NAME, ...path(id).map(f => f.name)].join(" / ");
  const folders = (parent = "root", depth = 0) => S.all().filter(f => f.folder && f.parent === parent)
    .sort((a, b) => a.name.localeCompare(b.name, "vi")).flatMap(f => [{ ...f, depth: depth + 1 }, ...folders(f.id, depth + 1)]);
  const allFolders = () => [{ id: "root", name: C.ROOT_NAME, depth: 0 }, ...folders()];
  const folderOptions = sel => allFolders().map(f => `<option value="${f.id}" ${f.id === sel ? "selected" : ""}>${"— ".repeat(f.depth)}${esc(f.name)}</option>`).join("");

  function txtName(content) {
    const d = new Date(), p = n => String(n).padStart(2, "0");
    const slug = fold(content.split("\n")[0]).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-$/, "") || C.TXT_DEFAULT_SLUG;
    let name = C.TXT_NAME.replace("{date}", `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`)
      .replace("{time}", `${p(d.getHours())}-${p(d.getMinutes())}`).replace("{slug}", slug);
    const taken = new Set(files().map(f => f.name));
    const base = name.replace(/\.txt$/, "");
    for (let i = 2; taken.has(name); i++) name = `${base}-${i}.txt`;
    return name;
  }

  let toastTimer;
  const t = $("#toast"); // giữ tham chiếu vì hộp thoại có thể vẽ lại và gỡ nó ra
  function toast(msg, retry) {
    // đặt toast vào dialog đang mở để không bị che
    (document.querySelector("dialog[open]") || document.body).append(t);
    t.textContent = msg; t.classList.add("show");
    if (retry) { const b = document.createElement("button"); b.className = "link"; b.textContent = "Thử lại"; b.onclick = retry; t.append(b); }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), retry ? 8000 : 2200);
  }
  async function run(doing, done, job) {
    toast(doing);
    try { await job(); render(); toast(done); return true; }
    catch (e) { toast("Lỗi: " + e.message, () => run(doing, done, job)); return false; }
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast("Đã copy"); }
    catch (e) { toast("Trình duyệt chặn copy, hãy bôi đen để chép"); }
  }
  async function download(f) {
    let url = f.content != null ? URL.createObjectURL(new Blob([f.content], { type: "text/plain" })) : "";
    if (!url && S.mode === "drive") { try { url = URL.createObjectURL(await S.blob(f.id)); } catch (e) { return toast(e.message); } }
    url = url || f.url;
    if (!url) return toast("File mẫu này không có nội dung để tải");
    const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
    document.body.append(a); a.click(); a.remove();
  }

  // ---------- hộp thoại ----------
  function ask(title, body, ok = "Lưu", danger) {
    const m = $("#modal");
    m.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3>${body}<div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" value="no" formnovalidate>Hủy</button><button class="btn ${danger ? "danger" : "primary"}" value="ok">${ok}</button></div></form>`;
    m.returnValue = ""; m.showModal();
    // nút đầu tiên là Hủy, nên Enter trong ô nhập phải được chuyển sang nút đồng ý
    m.querySelector("input[type=text]")?.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); m.close("ok"); } });
    return new Promise(res => m.onclose = () => res(m.returnValue === "ok" ? m : null));
  }
  const askName = async (title, val = "") => {
    const m = await ask(title, `<input type="text" id="nm" value="${esc(val)}" style="width:100%" aria-label="Tên">`);
    return m ? m.querySelector("#nm").value.trim() : "";
  };
  async function moveTo(ids) {
    const m = await ask(`Chuyển ${ids.length} mục đến`, `<select id="dest" style="width:100%">${folderOptions(st.dir)}</select>`, "Chuyển");
    if (!m) return;
    const dest = m.querySelector("#dest").value;
    await run("Đang chuyển…", "Đã chuyển", async () => { await S.move(ids, dest); st.sel.clear(); });
  }
  async function removeIds(ids, label) {
    if (!await ask("Xóa " + label + "?", `<p>Ở bản thật, file sẽ vào Thùng rác của Drive.</p>`, "Xóa", true)) return false;
    return run("Đang xóa…", "Đã xóa", async () => { await S.remove(ids); ids.forEach(i => st.sel.delete(i)); });
  }

  // ---------- lọc ----------
  function filtered() {
    const q = fold($("#q").value.trim()), tag = $("#tag").value, o = $("#orient").value, time = $("#time").value, deep = $("#deep").checked;
    const d = new Date(); d.setHours(0, 0, 0, 0);
    let from = 0;
    if (time === "day") from = +d;
    if (time === "week") from = d.setDate(d.getDate() - 6);
    if (time === "month") from = d.setDate(1);
    if (time === "year") from = d.setMonth(0, 1);
    return files().filter(f =>
      (deep || f.parent === st.dir) &&
      (!q || fold(f.name).includes(q)) &&
      (!tag || f.tags.includes(tag)) &&
      (st.type === "all" || (st.type === "img" ? isImg(f) : st.type === "txt" ? isTxt(f) : !isImg(f) && !isTxt(f))) &&
      (!o || (isImg(f) && f.w && (o === "p" ? f.h > f.w : f.w >= f.h))) &&
      f.created >= from
    ).sort((a, b) => b.created - a.created);
  }

  // ---------- vẽ giao diện ----------
  const thumb = f => isImg(f) && f.url ? `<div class="thumb"><img loading="lazy" src="${esc(f.url)}" alt="" referrerpolicy="no-referrer"></div>`
    : isTxt(f) ? `<div class="thumb text">${esc((f.content || "").split("\n").slice(0, 3).join("\n"))}</div>`
    : `<div class="thumb"><span class="ext">${esc(f.name.split(".").pop().slice(0, 4).toUpperCase())}</span></div>`;
  const tagsHtml = f => `<div class="tags">${f.tags.map(t => `<span>#${esc(t)}</span>`).join("")}</div>`;

  const side = f => f.device === "pc" || f.device === "phone" ? f.device : "other";
  function renderFeed() {
    const box = $("#stream"), stuck = box.scrollHeight - box.scrollTop - box.clientHeight < 60, pos = box.scrollTop;
    const q = fold($("#fq").value.trim());
    const all = files().filter(f => (st.from === "all" || side(f) === st.from) && (!q || fold(f.name + " " + (f.content || "")).includes(q))).sort((a, b) => a.created - b.created);
    const list = all.slice(-200); // quá nhiều file thì chỉ vẽ 200 mục mới nhất
    st.feed = list;
    document.querySelectorAll("[data-from]").forEach(b => b.setAttribute("aria-pressed", b.dataset.from === st.from));
    let day = "";
    box.innerHTML = list.map(f => {
      const d = new Date(f.created).toLocaleDateString("vi-VN"), head = d !== day ? `<div class="day">${day = d}</div>` : "";
      return `${head}<article class="msg ${side(f)}" data-id="${f.id}">
        <div class="from"><b>${side(f) === "other" ? "drive" : side(f)}@hub</b>:~$<span>${new Date(f.created).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</span></div>
        <div class="name">cat ${esc(f.name)}</div>
        ${isTxt(f) ? `<pre>${esc(f.content ?? "Bấm Mở để đọc nội dung")}</pre>` : isImg(f) && f.url ? `<img loading="lazy" src="${esc(f.url)}" alt="${esc(f.name)}" referrerpolicy="no-referrer" data-act="open">` : `<div class="hint">${size(f.size)}</div>`}
        ${tagsHtml(f)}
        <div class="row"><span class="hint where">${esc(S.get(f.parent)?.name || C.ROOT_NAME)}</span>
        ${isTxt(f) ? `<button class="btn" data-act="copy">Copy</button>` : ""}<button class="btn" data-act="open">Mở</button></div></article>`;
    }).join("") || `<p class="empty">${q ? "Không tìm thấy gì khớp." : "Chưa có gì ở đây. Gõ ghi chú ở ô bên dưới."}</p>`;
    box.scrollTop = stuck ? box.scrollHeight : pos;
  }

  function renderTree() {
    $("#tree").innerHTML = allFolders().map(f => `<button data-dir="${f.id}" aria-current="${f.id === st.dir}" style="padding-left:${6 + f.depth * 14}px">${f.depth ? "└─ " : ""}${esc(f.name)}${f.depth ? "/" : ""}</button>`).join("");
  }
  function renderFiles() {
    renderTree();
    $("#crumbs").innerHTML = [{ id: "root", name: C.ROOT_NAME }, ...path(st.dir)].map(f => `<button class="link" data-dir="${f.id}">${esc(f.name)}</button>`).join(" / ")
      + (st.dir !== "root" ? ` <button class="link" id="rndir">Đổi tên</button><button class="link" id="rmdir">Xóa thư mục</button>` : "");
    const cur = $("#tag").value;
    const tags = [...new Set([...C.TAGS, ...files().flatMap(f => f.tags)])];
    $("#tag").innerHTML = `<option value="">Mọi tag</option>` + tags.map(t => `<option value="${esc(t)}">#${esc(t)}</option>`).join("");
    $("#tag").value = cur;
    $("#types").innerHTML = [["all", "Tất cả"], ["img", "Ảnh"], ["txt", ".txt / .md"], ["other", "Khác"]]
      .map(([v, l]) => `<button data-type="${v}" aria-pressed="${st.type === v}">${l}</button>`).join("");

    st.shown = filtered();
    const visible = new Set(st.shown.map(f => f.id));
    [...st.sel].forEach(id => visible.has(id) || st.sel.delete(id)); // không thao tác lên file đang bị ẩn
    const filtering = $("#q").value || $("#tag").value || $("#orient").value || $("#time").value || st.type !== "all" || $("#deep").checked;
    const subs = filtering ? [] : S.all().filter(f => f.folder && f.parent === st.dir);
    $("#count").textContent = `${st.shown.length} file`;
    $("#grid").innerHTML = subs.map(f => `<div class="tile"><button class="open" data-dir="${f.id}"><div class="thumb"><span class="ext">DIR</span></div><div class="meta"><span class="name">${esc(f.name)}</span><span class="hint">Thư mục</span></div></button></div>`).join("")
      + st.shown.map(f => `<div class="tile ${st.sel.has(f.id) ? "sel" : ""}" data-id="${f.id}">
        <input type="checkbox" aria-label="Chọn ${esc(f.name)}" ${st.sel.has(f.id) ? "checked" : ""}>
        <button class="open" data-act="open">${thumb(f)}<div class="meta"><span class="name">${esc(f.name)}</span><span class="hint">${size(f.size)}</span>${tagsHtml(f)}</div></button></div>`).join("")
      || `<p class="empty">Không có file nào khớp. Thử xóa bộ lọc hoặc bật “Tìm xuyên thư mục”.</p>`;
    renderBatch();
  }
  function renderBatch() {
    $("#batch").hidden = !st.sel.size || st.tab !== "files";
    $("#nsel").textContent = `Đã chọn ${st.sel.size}`;
  }
  function render() {
    if (st.dir !== "root" && !S.get(st.dir)) st.dir = "root";
    const t = $("#target").value || "note";
    $("#target").innerHTML = folderOptions(S.get(t) ? t : "root");
    document.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === st.tab));
    $("#feed").hidden = st.tab !== "feed"; $("#files").hidden = st.tab !== "files";
    document.body.dataset.view = st.tab;
    renderTree(); renderDisk();
    st.tab === "feed" ? renderFeed() : renderFiles();
    renderBatch();
  }
  let follow = true; // đang ở cuối thì giữ ở cuối, kể cả khi ảnh tải xong làm dài thêm
  const toBottom = () => { const s = $("#stream"); follow = true; s.scrollTop = s.scrollHeight; };
  $("#stream").addEventListener("scroll", e => { const s = e.target; follow = s.scrollHeight - s.scrollTop - s.clientHeight < 60; });
  $("#stream").addEventListener("load", () => { if (follow) toBottom(); }, true);

  // ---------- xem / sửa ----------
  let list = [], at = 0, dirty = false;
  const v = () => $("#viewer");
  async function show(i) {
    at = (i + list.length) % list.length; dirty = false;
    const f = S.get(list[at]);
    if (!f) return v().close();
    const pending = isTxt(f) && f.content == null;
    const overlays = [...v().children].filter(x => x.id === "toast" || x.id === "gate");
    v().innerHTML = `<div class="row"><strong class="name" style="margin-right:auto">${esc(f.name)}</strong><button class="btn" data-v="prev" aria-label="File trước">‹</button><span class="hint">${at + 1}/${list.length}</span><button class="btn" data-v="next" aria-label="File sau">›</button><button class="btn" data-v="close">Đóng</button></div>
      <div style="margin-top:12px">${isTxt(f) ? `<textarea id="edit" aria-label="Nội dung file" ${pending ? "disabled" : ""}>${pending ? "Đang tải nội dung…" : esc(f.content)}</textarea>` : isImg(f) && f.url ? `<img id="full" src="${esc(f.url)}" alt="${esc(f.name)}" referrerpolicy="no-referrer">` : f.link ? `<p><a class="btn" href="${esc(f.link)}" target="_blank" rel="noopener">Mở trên Drive</a></p>` : `<p class="hint">Bản dùng Drive sẽ có nút mở file này.</p>`}</div>
      <dl><dt>Dung lượng</dt><dd>${size(f.size)}</dd><dt>Ngày tạo</dt><dd>${when(f.created)}</dd><dt>Đường dẫn</dt><dd>${esc(pathText(f.parent))}</dd>${f.w ? `<dt>Kích thước</dt><dd>${f.w} × ${f.h}</dd>` : ""}</dl>
      <div class="chips">${[...new Set([...C.TAGS, ...f.tags])].map(t => `<button data-t="${esc(t)}" aria-pressed="${f.tags.includes(t)}">#${esc(t)}</button>`).join("")}<button data-v="newtag">+ tag</button></div>
      <div class="row" style="margin-top:12px">${isTxt(f) ? `<button class="btn primary" data-v="save" ${pending ? "disabled" : ""}>Lưu đè</button><button class="btn" data-v="copy">Copy</button>` : ""}<button class="btn" data-v="rename">Đổi tên</button><button class="btn" data-v="move">Chuyển</button><button class="btn" data-v="download">Tải về</button><button class="btn danger" data-v="delete">Xóa</button></div>`;
    v().append(...overlays);
    if (!v().open) v().showModal();
    const current = () => v().open && list[at] === f.id;
    if (pending) {
      try { await S.loadContent(f.id); if (current()) show(at); }
      catch (e) { toast("Lỗi: " + e.message, () => show(at)); }
    } else if (S.mode === "drive" && isImg(f)) {
      try { const url = URL.createObjectURL(await S.blob(f.id)); if (current()) $("#full").src = url; } catch (e) {}
    }
  }
  async function leave(then) {
    if (dirty && !await ask("Bỏ thay đổi chưa lưu?", "", "Bỏ", true)) return;
    dirty = false; then();
  }
  async function viewerAction(a, tag) {
    const f = S.get(list[at]), text = $("#edit")?.value;
    // giữ lại chữ đang sửa khi phải vẽ lại khung xem
    const redraw = () => { const keep = dirty ? $("#edit")?.value : null; show(at); if (keep != null) { $("#edit").value = keep; dirty = true; } };
    if (tag) { await run("Đang gắn tag…", "Đã lưu tag", () => S.setTags(f.id, f.tags.includes(tag) ? f.tags.filter(x => x !== tag) : [...f.tags, tag])); redraw(); }
    else if (a === "close") leave(() => v().close());
    else if (a === "prev") leave(() => show(at - 1));
    else if (a === "next") leave(() => show(at + 1));
    else if (a === "copy") { if (f.content != null) copy(text); }
    else if (a === "download") download(dirty ? { ...f, content: text } : f);
    else if (a === "save") { if (f.content == null) return; if (await run("Đang lưu…", "Đã lưu (dữ liệu mẫu)", () => S.updateText(f.id, text))) dirty = false; }
    else if (a === "newtag") { const t = fold(await askName("Tag mới")).replace(/[^a-z0-9_]+/g, "_"); if (t && !f.tags.includes(t)) { await run("Đang gắn tag…", "Đã lưu tag", () => S.setTags(f.id, [...f.tags, t])); redraw(); } }
    else if (a === "rename") { const n = await askName("Đổi tên file", f.name); if (n) { await run("Đang đổi tên…", "Đã đổi tên", () => S.rename(f.id, n)); redraw(); } }
    else if (a === "move") { await moveTo([f.id]); redraw(); }
    else if (a === "delete") { if (await removeIds([f.id], "“" + f.name + "”")) { dirty = false; v().close(); } }
  }

  // ---------- tải lên ----------
  let busy = false; // đang tải lên thì tạm dừng tự làm mới
  const junk = n => n === ".DS_Store" || n === "Thumbs.db" || n === "desktop.ini";
  // jobs: [{ file, dirs: ["Ảnh", "2026"] }], file = null nghĩa là thư mục rỗng
  async function uploadJobs(jobs) {
    jobs = jobs.filter(j => !j.file || !junk(j.file.name));
    if (!jobs.length) return toast("Không có file nào để tải");
    if (busy) return toast("Đang tải đợt trước, chờ một chút");
    const dest = st.tab === "feed" ? $("#target").value : st.dir;
    const total = jobs.filter(j => j.file).length, made = new Map();
    let next = 0, sent = 0;
    async function folderFor(dirs) {
      let parent = dest, key = "";
      for (const name of dirs) {
        key += "/" + name;
        if (!made.has(key)) {
          const old = S.all().find(f => f.folder && f.parent === parent && f.name === name);
          made.set(key, old ? old.id : (await S.createFolder(parent, name)).id);
        }
        parent = made.get(key);
      }
      return parent;
    }
    busy = true;
    await run(`Đang chuẩn bị ${total} file…`, `Đã tải lên ${total} file`, async () => {
      busy = true;
      try {
        while (next < jobs.length) {
          const j = jobs[next], parent = await folderFor(j.dirs);
          if (j.file) { toast(`Đang tải ${sent + 1}/${total}: ${j.file.name}`); await S.upload(parent, j.file); sent++; }
          next++;
        }
      } finally { busy = false; }
    });
    busy = false; quota = null; renderDisk(true);
    if (st.tab === "feed") toBottom();
  }
  const upload = list => uploadJobs([...list].map(file => ({ file, dirs: (file.webkitRelativePath || "").split("/").slice(0, -1) })));

  // đọc file và thư mục được kéo thả vào
  async function walk(entry, dirs, out) {
    if (entry.isFile) out.push({ file: await new Promise((ok, no) => entry.file(ok, no)), dirs });
    else {
      const reader = entry.createReader(), inside = [...dirs, entry.name];
      let found = 0;
      for (;;) {
        const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
        if (!batch.length) break;
        found += batch.length;
        for (const e of batch) await walk(e, inside, out);
      }
      if (!found) out.push({ file: null, dirs: inside });
    }
  }
  async function dropped(dt) {
    const entries = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
    if (!entries.length) return upload(dt.files);
    const out = [];
    try { for (const e of entries) await walk(e, [], out); }
    catch (e) { return toast("Không đọc được thư mục này"); }
    uploadJobs(out);
  }

  // ---------- dung lượng ----------
  let quota = null, quotaAt = 0;
  function drawDisk() {
    if (!quota) return;
    const { used, limit, trash } = quota;
    const html = limit
      ? `<span>Đã dùng <b>${size(used)}</b> / ${size(limit)}</span><i><u style="width:${Math.min(100, used / limit * 100)}%"></u></i><span>Còn <b>${size(Math.max(0, limit - used))}</b>${trash ? ` · thùng rác ${size(trash)}` : ""}</span>`
      : `<span>Đã dùng <b>${size(used)}</b> · không giới hạn</span>`;
    document.querySelectorAll(".disk").forEach(x => x.innerHTML = html);
  }
  async function renderDisk(force) {
    drawDisk();
    if (!force && quota && Date.now() - quotaAt < 60000) return;
    quotaAt = Date.now();
    try { quota = await S.quota(); drawDisk(); } catch (e) {}
  }

  // ---------- giao diện ----------
  function applyLook() { document.documentElement.style.setProperty("--tile", pref("grid", C.GRID_SIZE) + "px"); }
  function openSettings() {
    ask("Cài đặt", `<p><label>Máy này là <select id="dv"><option value="pc" ${Device.get() === "pc" ? "selected" : ""}>PC</option><option value="phone" ${Device.get() === "phone" ? "selected" : ""}>Điện thoại</option></select></label></p>
      ${S.mode === "drive" ? `<p class="hint">${esc(S.user?.emailAddress || "")}</p><button type="button" class="btn danger" id="logout">Đăng xuất</button>` : `<p class="hint">Đang dùng dữ liệu mẫu.</p>`}
      <p><label>Cỡ ô lưới <input type="range" id="gs" min="120" max="300" step="10" value="${pref("grid", C.GRID_SIZE)}"></label></p>`, "Xong");
    const m = $("#modal");
    m.querySelector("#dv").onchange = e => Device.set(e.target.value);
    m.querySelector("#logout")?.addEventListener("click", () => { S.logout(); location.reload(); });
    m.querySelector("#gs").oninput = e => { setPref("grid", +e.target.value); applyLook(); };
  }

  // ---------- sự kiện ----------
  document.addEventListener("click", async e => {
    const el = e.target.closest("button,img,input"); if (!el) return;
    const d = el.dataset;
    if (el.closest("#viewer")) return viewerAction(d.v, d.t);
    if (el.closest("#modal") || el.closest("#gate")) return;
    if (d.tab) { st.tab = d.tab; setPref("tab", d.tab); render(); toBottom(); }
    else if (d.dir) { st.dir = d.dir; st.tab = "files"; st.sel.clear(); render(); }
    else if (d.quick) {
      st.tab = "files"; st.dir = "root"; $("#deep").checked = true; $("#q").value = ""; $("#tag").value = ""; $("#orient").value = "";
      st.type = d.quick === "day" ? "all" : d.quick; $("#time").value = d.quick === "day" ? "day" : ""; render();
    }
    else if ("folder" in d) $("#dirpicker").click();
    else if (d.from) { st.from = d.from; renderFeed(); toBottom(); }
    else if (d.type) { st.type = d.type; renderFiles(); }
    else if ("upload" in d) $("#picker").click();
    else if (el.type === "checkbox" && el.closest(".tile")) { const id = el.closest(".tile").dataset.id; el.checked ? st.sel.add(id) : st.sel.delete(id); el.closest(".tile").classList.toggle("sel", el.checked); renderBatch(); }
    else if (d.act) {
      const id = el.closest("[data-id]").dataset.id;
      if (d.act === "copy") { const f = S.get(id); if (f.content != null) copy(f.content); else { await S.loadContent(id); renderFeed(); toast("Đã tải nội dung, bấm Copy lần nữa"); } }
      else { list = (st.tab === "feed" ? st.feed : st.shown).map(f => f.id); show(list.indexOf(id)); }
    }
    else if (d.batch) {
      const ids = [...st.sel];
      if (d.batch === "move") moveTo(ids);
      else if (d.batch === "delete") removeIds(ids, ids.length + " file");
      else if (d.batch === "download") ids.forEach(i => download(S.get(i)));
      else { st.sel.clear(); renderFiles(); }
    }
    else if (el.id === "refresh") run("Đang làm mới…", "Kho đã cập nhật", () => S.refresh(true)).then(ok => ok && stamp());
    else if (el.id === "settings") openSettings();
    else if (el.id === "selall") { st.shown.forEach(f => st.sel.add(f.id)); renderFiles(); }
    else if (el.id === "clear") { ["#q", "#tag", "#orient", "#time"].forEach(s => $(s).value = ""); $("#deep").checked = false; st.type = "all"; renderFiles(); }
    else if (el.id === "mkdir") { const n = await askName("Thư mục mới"); if (n) run("Đang tạo…", "Đã tạo thư mục", () => S.createFolder(st.dir, n)); }
    else if (el.id === "rndir") { const n = await askName("Đổi tên thư mục", S.get(st.dir).name); if (n) run("Đang đổi tên…", "Đã đổi tên", () => S.rename(st.dir, n)); }
    else if (el.id === "rmdir") { const id = st.dir, up = S.get(id).parent; if (await removeIds([id], "thư mục này và mọi file bên trong")) { st.dir = up; render(); } }
  });
  $("#q").addEventListener("input", renderFiles);
  ["#tag", "#orient", "#time", "#deep"].forEach(s => $(s).addEventListener("change", renderFiles));

  let sending = false;
  $("#composer").addEventListener("submit", async e => {
    e.preventDefault();
    const text = $("#draft").value, dest = $("#target").value;
    if (!text.trim() || sending) return;
    sending = true; $("#send").disabled = true;
    const name = txtName(text);
    const ok = await run("Đang gửi…", "Đã lưu (dữ liệu mẫu)", async () => {
      await S.createText(dest, name, text);
      if ($("#draft").value === text) $("#draft").value = "";
    });
    sending = false; $("#send").disabled = false;
    if (ok) toBottom();
  });
  $("#draft").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#composer").requestSubmit(); } });
  ["#picker", "#dirpicker"].forEach(s => $(s).addEventListener("change", e => { upload(e.target.files); e.target.value = ""; }));
  $("#fq").addEventListener("input", () => { renderFeed(); toBottom(); });
  addEventListener("beforeunload", e => { if (busy) { e.preventDefault(); e.returnValue = ""; } });

  const hasFiles = e => e.dataTransfer?.types.includes("Files");
  addEventListener("dragover", e => { if (hasFiles(e)) { e.preventDefault(); $("#drop").hidden = false; } });
  addEventListener("dragleave", e => { if (!e.relatedTarget) $("#drop").hidden = true; });
  addEventListener("drop", e => { if (hasFiles(e)) { e.preventDefault(); $("#drop").hidden = true; dropped(e.dataTransfer); } });

  v().addEventListener("input", e => { if (e.target.id === "edit") dirty = true; });
  v().addEventListener("cancel", e => { e.preventDefault(); leave(() => v().close()); });
  v().addEventListener("keydown", e => {
    if (e.target.tagName === "TEXTAREA") return;
    if (e.key === "ArrowLeft") viewerAction("prev");
    if (e.key === "ArrowRight") viewerAction("next");
  });
  let x0 = null, y0 = 0;
  v().addEventListener("touchstart", e => { x0 = e.target.tagName === "TEXTAREA" ? null : e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  v().addEventListener("touchend", e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) viewerAction(dx > 0 ? "prev" : "next");
  });

  // ---------- tự làm mới ----------
  const stamp = () => $("#sync").textContent = "Cập nhật " + new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  let polling = false;
  async function poll() {
    if (!ready || busy || polling || document.hidden || document.querySelector("dialog[open]") || !gate.hidden) return;
    polling = true;
    try { if (await S.refresh()) render(); renderDisk(); stamp(); } catch (e) { $("#sync").textContent = "Mất kết nối"; }
    polling = false;
  }
  setInterval(poll, C.POLL_SECONDS * 1000);
  document.addEventListener("visibilitychange", poll);
  addEventListener("focus", poll);
  addEventListener("online", poll);

  // ---------- đăng nhập ----------
  const gate = $("#gate");
  let ready = false;
  const note = msg => $("#gatemsg").textContent = msg;
  async function enter() {
    note("Đang đọc kho trên Drive…");
    try { await S.init(); ready = true; gate.hidden = true; note(""); render(); toBottom(); stamp(); }
    catch (e) { gate.hidden = false; note(e.message); }
  }
  // đã nhớ tài khoản: thử tự đăng nhập lại; nếu trình duyệt chặn cửa sổ thì chỉ cần bấm một nút
  let resuming = false;
  async function resume() {
    const email = S.remembered();
    if (!email || resuming) return;
    resuming = true;
    $("#glogin").lastChild.textContent = "Tiếp tục với " + email;
    note("Đang đăng nhập lại…");
    try { await S.prepare(); await S.login(); await enter(); }
    catch (e) { note("Bấm nút trên để tiếp tục."); }
    resuming = false;
  }
  $("#glogin").onclick = async e => {
    e.stopPropagation();
    if (S.mode !== "drive") return note("Chưa có CLIENT_ID trong config.js. Xem file HUONG-DAN.md, hoặc bấm dùng thử bên dưới.");
    note("Đang mở cửa sổ Google…");
    try { await S.login(); await enter(); } catch (err) { note(err.message); }
  };
  $("#gdemo").onclick = e => { e.stopPropagation(); gate.hidden = true; try { sessionStorage.setItem("mch-demo-ok", "1"); } catch (x) {} toBottom(); };
  addEventListener("auth-expired", () => {
    document.querySelectorAll("dialog[open]#modal").forEach(d => d.close());
    // giữ khung sửa file đang mở; bảng đăng nhập nằm trong dialog để không bị che
    (v().open ? v() : document.body).append(gate);
    gate.hidden = false; note("Phiên đăng nhập đã hết. Đăng nhập lại để tiếp tục.");
    resume();
  });

  if (C.LOCK_SCREEN) {
    const l = document.createElement("div"); l.className = "lock";
    l.innerHTML = `<h2>${esc(C.ROOT_NAME)}</h2><button class="btn primary">Mở khóa</button>`;
    l.querySelector("button").onclick = e => { e.stopPropagation(); l.remove(); };
    document.body.append(l);
  }
  applyLook(); render(); stamp();
  if (S.mode === "drive") {
    $("#gdemo").hidden = true; $("#demo").hidden = true;
    S.prepare().catch(e => note(e.message));
    if (S.hasSession()) enter(); else { gate.hidden = false; resume(); }
  } else {
    ready = true;
    let seen; try { seen = sessionStorage.getItem("mch-demo-ok"); } catch (e) {}
    gate.hidden = !!seen; toBottom();
  }
})();
if ("serviceWorker" in navigator && location.protocol === "https:" && document.querySelector('link[rel="manifest"]')) navigator.serviceWorker.register("sw.js");
