// QUẢN LÝ CÁ NHÂN. Mọi dữ liệu ở đây được mã hóa trong trình duyệt (AES-GCM) trước khi lưu lên Drive.
(function () {
  const S = window.Store, $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ITER = 600000, IDLE = 5 * 60000;
  const F = (key, label, type = "text", options) => ({ key, label, type, options });
  const MODS = {
    accounts: { label: "Tài khoản", title: "name", fields: [F("name", "Tên dịch vụ"), F("url", "Trang đăng nhập", "url"), F("username", "Tên đăng nhập", "copy"), F("password", "Mật khẩu", "secret"), F("email", "Email", "email"), F("phone", "Số điện thoại"), F("category", "Danh mục"), F("note", "Ghi chú", "area")] },
    emails: { label: "Email", title: "address", fields: [F("address", "Địa chỉ email", "copy"), F("provider", "Nhà cung cấp"), F("recovery", "Email khôi phục"), F("phone", "Số điện thoại liên kết"), F("category", "Loại", "select", ["Cá nhân", "Công việc", "Game"]), F("note", "Ghi chú", "area")] },
    notes: { label: "Ghi chú", title: "title", fields: [F("title", "Tiêu đề"), F("folder", "Thư mục"), F("body", "Nội dung (gõ - [ ] để tạo checklist)", "area")] },
    tasks: { label: "Công việc", title: "title", fields: [F("title", "Tên công việc"), F("desc", "Mô tả", "area"), F("project", "Dự án"), F("start", "Bắt đầu", "date"), F("due", "Hạn", "date"), F("priority", "Ưu tiên", "select", ["Thường", "Cao", "Thấp"]), F("status", "Trạng thái", "select", ["Cần làm", "Đang làm", "Xong"])] },
    events: { label: "Lịch", title: "title", fields: [F("title", "Tên sự kiện"), F("date", "Ngày", "date"), F("kind", "Loại", "select", ["Sự kiện", "Sinh nhật", "Kỷ niệm", "Thanh toán"]), F("repeat", "Lặp lại", "select", ["Không", "Hằng tuần", "Hằng tháng", "Hằng năm"]), F("note", "Ghi chú", "area")] },
    finance: { label: "Tài chính", title: "title", fields: [F("title", "Nội dung"), F("amount", "Số tiền (đ)", "number"), F("kind", "Thu / chi", "select", ["Chi", "Thu"]), F("category", "Phân loại"), F("wallet", "Ví", "select", ["Tiền mặt", "Ngân hàng", "Ví điện tử"]), F("date", "Ngày", "date"), F("note", "Ghi chú", "area")] },
    subs: { label: "Đăng ký", title: "name", fields: [F("name", "Tên dịch vụ"), F("price", "Giá (đ)", "number"), F("cycle", "Chu kỳ", "select", ["Hằng tháng", "Hằng năm"]), F("next", "Ngày thanh toán tiếp", "date"), F("status", "Trạng thái", "select", ["Đang dùng", "Đã hủy"]), F("category", "Phân loại"), F("note", "Ghi chú", "area")] },
    software: { label: "Phần mềm", title: "name", fields: [F("name", "Tên phần mềm"), F("version", "Phiên bản"), F("developer", "Nhà phát triển"), F("site", "Website", "url"), F("download", "Link tải", "url"), F("installed", "Ngày cài / cập nhật", "date"), F("license", "Key bản quyền", "secret"), F("expires", "Hết hạn", "date"), F("category", "Phân loại"), F("note", "Ghi chú", "area")] },
    games: { label: "Game", title: "name", fields: [F("name", "Tên game"), F("genre", "Thể loại"), F("platform", "Nền tảng", "select", ["PC", "Mobile"]), F("status", "Trạng thái", "select", ["Đang chơi", "Đã xong", "Muốn chơi"]), F("hours", "Số giờ chơi", "number"), F("account", "Tài khoản game"), F("site", "Website", "url"), F("note", "Ghi chú", "area")] },
    clips: { label: "Clipboard", title: "title", fields: [F("title", "Tên"), F("kind", "Loại", "select", ["Văn bản", "Link", "Email", "Code"]), F("content", "Nội dung", "area")] }
  };

  let key = null, salt = null, records = [], view = "dash", query = "", shell = false, lastUse = Date.now(), chain = Promise.resolve();

  // ---------- mã hóa ----------
  const b64 = bytes => { let s = ""; const a = new Uint8Array(bytes); for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function derive(password, saltBytes) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: ITER }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function seal(list, k = key, s = salt) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(JSON.stringify({ records: list })));
    return JSON.stringify({ app: "bzinh-vault", v: 1, iter: ITER, salt: b64(s), iv: b64(iv), data: b64(data) });
  }
  async function unseal(box, k) {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, k, unb64(box.data));
    return JSON.parse(new TextDecoder().decode(plain)).records;
  }
  // bản mới hơn thắng (theo từng mục), để hai máy không ghi đè lẫn nhau
  function merge(a, b) {
    const map = new Map();
    for (const r of [...a, ...b]) if (!map.has(r.id) || map.get(r.id).u < r.u) map.set(r.id, r);
    return [...map.values()];
  }
  async function sync() {
    const k = key, s = salt;
    if (!k) throw new Error("Kho đã khóa");
    const remote = await S.vaultRead();
    if (remote) {
      const box = JSON.parse(remote);
      if (box.salt !== b64(s)) throw new Error("Kho trên Drive đã đổi, hãy khóa rồi mở lại");
      const theirs = await unseal(box, k);
      if (key !== k) throw new Error("Kho đã khóa");
      records = merge(records, theirs);
      return theirs;
    }
    return null;
  }
  // lưu: gộp với bản trên Drive rồi mới ghi; các lần lưu xếp hàng
  function save() {
    const job = chain.then(async () => {
      const k = key, s = salt;
      await sync();
      await S.vaultWrite(await seal(records, k, s));
    });
    chain = job.catch(() => {});
    say("Đang lưu…");
    job.then(() => say("Đã lưu (đã mã hóa)"), e => say("Chưa lưu được: " + e.message, true));
    return job;
  }

  // ---------- tiện ích ----------
  let sayTimer;
  function say(msg, stay) {
    const el = $("#hubmsg"); if (!el) return;
    el.textContent = msg; clearTimeout(sayTimer);
    if (!stay) sayTimer = setTimeout(() => el.textContent = "", 2500);
  }
  const uid = () => b64(crypto.getRandomValues(new Uint8Array(9)));
  const live = type => records.filter(r => !r.del && !r.purged && (!type || r.type === type));
  const titleOf = r => r.f?.[MODS[r.type]?.title] || "(không tên)";
  const safeUrl = u => /^https?:\/\//i.test(String(u).trim()) ? String(u).trim() : "";
  const money = n => Math.round(n).toLocaleString("vi-VN") + " đ";
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const fold = s => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  const haystack = r => fold([...MODS[r.type].fields.filter(f => f.type !== "secret").map(f => r.f[f.key] || ""), ...(r.tags || [])].join(" "));
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); say("Đã copy"); }
    catch (e) { say("Trình duyệt chặn copy", true); }
  }
  // ngày diễn ra kế tiếp của sự kiện (tính cả lặp lại)
  function nextDate(r) {
    const { date, repeat } = r.f; if (!date) return "";
    const today = ymd(new Date());
    if (!repeat || repeat === "Không" || date >= today) return date;
    const [y, m, d] = date.split("-").map(Number);
    for (let i = 1; i < 6000; i++) {
      let next;
      if (repeat === "Hằng tuần") next = new Date(y, m - 1, d + 7 * i);
      else {
        const month = m - 1 + (repeat === "Hằng tháng" ? i : 12 * i);
        next = new Date(y, month, Math.min(d, new Date(y, month + 1, 0).getDate()));
      }
      if (ymd(next) >= today) return ymd(next);
    }
    return date;
  }

  // ---------- khóa ----------
  const root = () => $("#hub");
  function lock() {
    key = null; salt = null; records = []; query = "";
    const d = $("#hubdlg"); if (d.open) d.close(); d.innerHTML = "";
    if (shell) { shell = false; show(); }
  }
  function touched() { lastUse = Date.now(); }
  setInterval(() => { if (key && Date.now() - lastUse > IDLE) lock(); }, 10000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && key && Date.now() - lastUse > IDLE) lock(); });
  ["pointerdown", "keydown"].forEach(t => document.addEventListener(t, () => { if (key && Date.now() - lastUse > IDLE) lock(); else touched(); }, true));

  async function gateView() {
    root().innerHTML = `<div class="vault"><p class="hint">Đang kiểm tra kho…</p></div>`;
    let remote;
    try { remote = await S.vaultRead(); }
    catch (e) { root().innerHTML = `<div class="vault"><p>Không đọc được kho: ${esc(e.message)}</p><button class="btn" data-h="retry">Thử lại</button></div>`; return; }
    if (key) return;
    root().innerHTML = `<form class="vault" id="unlock">
      <h2>${remote ? "Mở kho cá nhân" : "Tạo mật khẩu chính"}</h2>
      <p class="hint">${remote ? "Dữ liệu được mã hóa. Nhập mật khẩu chính để mở." : "Mật khẩu này dùng để mã hóa dữ liệu. Không ai lấy lại được nếu bạn quên, kể cả Google."}</p>
      <input type="password" id="mp" placeholder="Mật khẩu chính" aria-label="Mật khẩu chính" required minlength="${remote ? 1 : 10}" autocomplete="${remote ? "current-password" : "new-password"}">
      ${remote ? "" : `<input type="password" id="mp2" placeholder="Nhập lại (ít nhất 10 ký tự)" aria-label="Nhập lại mật khẩu" required autocomplete="new-password">`}
      <button class="btn primary">${remote ? "Mở khóa" : "Tạo kho"}</button>
      <p class="hint" id="gatehint" role="status"></p></form>`;
    $("#unlock").onsubmit = async e => {
      e.preventDefault();
      const pw = $("#mp").value, note = m => { const h = $("#gatehint"); if (h) h.textContent = m; };
      if (!remote && pw !== $("#mp2").value) return note("Hai lần nhập không giống nhau.");
      note("Đang xử lý…");
      try {
        const box = remote ? JSON.parse(remote) : null;
        const s = box ? unb64(box.salt) : crypto.getRandomValues(new Uint8Array(16));
        const k = await derive(pw, s);
        const list = box ? await unseal(box, k) : [];
        if (!box && await S.vaultRead()) return gateView(); // máy khác vừa tạo kho
        key = k; salt = s; records = list; touched();
        if (!box) await save();
        shell = false; show();
      } catch (err) { note(err.name === "OperationError" ? "Sai mật khẩu." : "Lỗi: " + err.message); }
    };
  }

  // ---------- giao diện ----------
  function show() {
    if (!key) { if (!$("#unlock")) gateView(); return; }
    if (shell) return;
    shell = true;
    const nav = [["dash", "Tổng quan"], ...Object.entries(MODS).map(([k, m]) => [k, m.label]), ["gen", "Tạo mật khẩu"], ["trash", "Thùng rác"], ["backup", "Sao lưu"]];
    root().innerHTML = `<nav class="hubnav">${nav.map(([k, l]) => `<button data-view="${k}">${l}</button>`).join("")}<button data-h="lock">🔒 Khóa</button></nav>
      <div class="hubmain"><div class="bar"><input type="search" id="hq" placeholder="Tìm trong kho cá nhân" aria-label="Tìm trong kho cá nhân"><span class="hint" id="hubmsg" role="status"></span><button class="btn primary" data-h="new">+ Thêm</button></div><div id="hubbody"></div></div>`;
    $("#hq").value = query;
    $("#hq").oninput = e => { query = e.target.value; draw(); };
    draw();
  }

  function card(r) {
    const mod = MODS[r.type];
    const rows = mod.fields.filter(f => f.key !== mod.title && r.f[f.key]).map(f => {
      const v = r.f[f.key];
      if (f.type === "secret") return `<div class="kv"><span>${f.label}</span><code data-secret>••••••••</code><button class="link" data-h="reveal" data-k="${f.key}">Hiện</button><button class="link" data-h="copy" data-k="${f.key}">Copy</button></div>`;
      if (f.type === "url") return `<div class="kv"><span>${f.label}</span>${safeUrl(v) ? `<a href="${esc(safeUrl(v))}" target="_blank" rel="noopener noreferrer">${esc(v)}</a>` : `<code>${esc(v)}</code>`}</div>`;
      if (f.type === "area") {
        let n = 0;
        return `<div class="text">${String(v).split("\n").map(line => {
          const m = line.match(/^\s*- \[([ xX])\] (.*)$/);
          return m ? `<label class="check"><input type="checkbox" data-h="check" data-k="${f.key}" data-n="${n++}" ${m[1] === " " ? "" : "checked"}> ${esc(m[2])}</label>` : esc(line) + "<br>";
        }).join("")}</div>${r.type === "clips" || r.type === "notes" ? `<button class="link" data-h="copy" data-k="${f.key}">Copy nội dung</button>` : ""}`;
      }
      return `<div class="kv"><span>${f.label}</span><code>${esc(f.type === "number" && f.key !== "hours" ? money(+v) : v)}</code>${f.type === "copy" || f.type === "email" ? `<button class="link" data-h="copy" data-k="${f.key}">Copy</button>` : ""}</div>`;
    }).join("");
    return `<article class="rec" data-id="${esc(r.id)}"><div class="row"><button class="link star" data-h="fav" aria-label="Yêu thích" aria-pressed="${!!r.fav}">${r.fav ? "★" : "☆"}</button><h3>${esc(titleOf(r))}</h3><span class="hint">${mod.label}</span></div>${rows}
      <div class="tags">${(r.tags || []).map(t => `<span>#${esc(t)}</span>`).join("")}</div>
      <div class="row end"><button class="btn" data-h="edit">Sửa</button><button class="btn danger" data-h="del">Xóa</button></div></article>`;
  }

  function dashboard() {
    const today = ymd(new Date()), soon = n => ymd(new Date(Date.now() + n * 864e5)), month = today.slice(0, 7);
    const sum = kind => live("finance").filter(r => r.f.kind === kind && (r.f.date || "").startsWith(month)).reduce((n, r) => n + (+r.f.amount || 0), 0);
    const all = live("finance").reduce((n, r) => n + (r.f.kind === "Thu" ? 1 : -1) * (+r.f.amount || 0), 0);
    const monthly = live("subs").filter(r => r.f.status !== "Đã hủy").reduce((n, r) => n + (+r.f.price || 0) / (r.f.cycle === "Hằng năm" ? 12 : 1), 0);
    const due = [
      ...live("tasks").filter(r => r.f.status !== "Xong" && r.f.due && r.f.due <= soon(7)).map(r => [r.f.due, "Công việc", r]),
      ...live("events").map(r => [nextDate(r), r.f.kind || "Sự kiện", r]).filter(([d]) => d >= today && d <= soon(30)),
      ...live("subs").filter(r => r.f.status !== "Đã hủy" && r.f.next && r.f.next <= soon(7)).map(r => [r.f.next, "Gia hạn", r]),
      ...live("software").filter(r => r.f.expires && r.f.expires <= soon(30)).map(r => [r.f.expires, "Bản quyền", r])
    ].sort((a, b) => a[0].localeCompare(b[0]));
    const seen = new Map();
    for (const r of live("accounts")) {
      const id = fold((r.f.url || r.f.name || "").replace(/^https?:\/\/(www\.)?/i, "").split("/")[0]) + "|" + fold(r.f.username || r.f.email || "");
      seen.set(id, [...(seen.get(id) || []), titleOf(r)]);
    }
    const dup = [...seen.values()].filter(x => x.length > 1);
    const recent = live().sort((a, b) => b.u - a.u).slice(0, 6);
    const line = (a, b) => `<li><span>${a}</span><em>${b}</em></li>`;
    return `<div class="stats">${Object.entries(MODS).map(([k, m]) => `<button data-view="${k}"><b>${live(k).length}</b>${m.label}</button>`).join("")}</div>
      <div class="panels">
        <section class="rec"><h3>Tháng này</h3><ul>${line("Thu", money(sum("Thu")))}${line("Chi", money(sum("Chi")))}${line("Số dư tất cả", money(all))}${line("Đăng ký mỗi tháng", money(monthly))}${line("Đăng ký mỗi năm", money(monthly * 12))}</ul></section>
        <section class="rec"><h3>Sắp đến hạn</h3><ul>${due.map(([d, k, r]) => line(`${esc(titleOf(r))} <small>${esc(k)}</small>`, `${d < today ? "Quá hạn " : ""}${d.split("-").reverse().join("/")}`)).join("") || "<li>Không có gì.</li>"}</ul></section>
        <section class="rec"><h3>Sửa gần đây</h3><ul>${recent.map(r => line(esc(titleOf(r)), MODS[r.type].label)).join("") || "<li>Kho còn trống. Chọn một mục rồi bấm + Thêm.</li>"}</ul></section>
        ${dup.length ? `<section class="rec"><h3>Tài khoản bị trùng</h3><ul>${dup.map(d => line(d.map(esc).join(", "), d.length + " mục")).join("")}</ul></section>` : ""}
      </div>`;
  }

  function draw() {
    if (!key || !shell) return;
    document.querySelectorAll(".hubnav [data-view]").forEach(b => b.setAttribute("aria-current", b.dataset.view === view));
    const body = $("#hubbody"), q = fold(query.trim());
    $('[data-h="new"]').hidden = !MODS[view];
    if (view === "gen" && !q) return generator(body);
    if (view === "backup" && !q) return backup(body);
    if (view === "trash" && !q) {
      const gone = records.filter(r => r.del && !r.purged).sort((a, b) => b.del - a.del);
      body.innerHTML = gone.map(r => `<article class="rec" data-id="${esc(r.id)}"><div class="row"><h3>${esc(titleOf(r))}</h3><span class="hint">${MODS[r.type].label}</span></div><div class="row end"><button class="btn" data-h="restore">Khôi phục</button><button class="btn danger" data-h="purge">Xóa vĩnh viễn</button></div></article>`).join("") || `<p class="empty">Thùng rác trống.</p>`;
      return;
    }
    if (view === "dash" && !q) { body.innerHTML = dashboard(); return; }
    // đang gõ ở trang tổng quan thì tìm trong mọi mục
    const list = live(MODS[view] ? view : null).filter(r => MODS[r.type] && (!q || haystack(r).includes(q)))
      .sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || b.u - a.u);
    body.innerHTML = `<div class="recs">${list.map(card).join("") || `<p class="empty">${q ? "Không tìm thấy." : "Chưa có gì. Bấm + Thêm."}</p>`}</div>`;
  }

  function dialog(html) {
    const d = $("#hubdlg"); d.innerHTML = html;
    if (!d.open) d.showModal();
    return d;
  }
  function confirmBox(title, text, ok) {
    const d = dialog(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="row end"><button class="btn" data-no>Hủy</button><button class="btn danger" data-yes>${esc(ok)}</button></div>`);
    return new Promise(res => {
      d.querySelector("[data-no]").onclick = () => { d.close(); res(false); };
      d.querySelector("[data-yes]").onclick = () => { d.close(); res(true); };
      d.oncancel = () => res(false);
    });
  }
  function edit(type, record, preset = {}) {
    const mod = MODS[type], v = record ? record.f : preset;
    const input = f => {
      const val = esc(v[f.key] ?? ""), id = "f-" + f.key;
      if (f.type === "area") return `<textarea id="${id}" rows="5">${val}</textarea>`;
      if (f.type === "select") return `<select id="${id}">${f.options.map(o => `<option ${o === v[f.key] ? "selected" : ""}>${o}</option>`).join("")}</select>`;
      if (f.type === "secret") return `<span class="row nowrap"><input type="password" id="${id}" value="${val}" autocomplete="new-password"><button type="button" class="btn" data-eye="${id}">Hiện</button></span>`;
      const t = { date: "date", number: "number" }[f.type] || "text";
      return `<input type="${t}" id="${id}" value="${val}" ${t === "number" ? 'min="0" step="any"' : ""} ${f.type === "email" ? 'list="maillist"' : ""} ${f.key === mod.title ? "required" : ""} autocomplete="off">`;
    };
    const d = dialog(`<form id="editor"><h3>${record ? "Sửa" : "Thêm"} ${mod.label.toLowerCase()}</h3>${mod.fields.map(f => `<label class="field"><span>${f.label}</span>${input(f)}</label>`).join("")}
      <label class="field"><span>Thẻ (cách nhau bằng dấu phẩy)</span><input type="text" id="f-tags" value="${esc((record?.tags || []).join(", "))}"></label>
      <datalist id="maillist">${live("emails").map(e => `<option value="${esc(e.f.address)}">`).join("")}</datalist>
      <div class="row end"><button type="button" class="btn" data-no>Hủy</button><button class="btn primary">Lưu</button></div></form>`);
    d.querySelector("[data-no]").onclick = () => d.close();
    d.querySelectorAll("[data-eye]").forEach(b => b.onclick = () => { const i = d.querySelector("#" + b.dataset.eye); i.type = i.type === "password" ? "text" : "password"; b.textContent = i.type === "password" ? "Hiện" : "Ẩn"; });
    d.querySelector("#editor").onsubmit = e => {
      e.preventDefault();
      if (!key) return;
      const values = Object.fromEntries(mod.fields.map(f => [f.key, d.querySelector("#f-" + f.key).value]));
      const tags = d.querySelector("#f-tags").value.split(",").map(t => t.trim().replace(/^#/, "")).filter(Boolean);
      const old = record && records.find(r => r.id === record.id);
      if (old) Object.assign(old, { f: values, tags, u: Date.now() });
      else records.push({ id: uid(), type, f: values, tags, c: Date.now(), u: Date.now() });
      d.close(); draw(); save().then(draw, () => {});
    };
  }

  // ---------- tạo mật khẩu ----------
  const SETS = { upper: "ABCDEFGHJKLMNPQRSTUVWXYZ", lower: "abcdefghijkmnopqrstuvwxyz", digit: "23456789", special: "!@#$%^&*-_=+?" };
  function random(n) { // số ngẫu nhiên 0..n-1, không lệch
    const max = Math.floor(2 ** 32 / n) * n, a = new Uint32Array(1);
    do crypto.getRandomValues(a); while (a[0] >= max);
    return a[0] % n;
  }
  function generate(length, sets) {
    const pool = sets.join("");
    const out = sets.map(s => s[random(s.length)]);
    while (out.length < length) out.push(pool[random(pool.length)]);
    for (let i = out.length - 1; i > 0; i--) { const j = random(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out.join("");
  }
  function generator(body) {
    if ($("#gen")) return;
    body.innerHTML = `<form id="gen" class="rec"><label class="field"><span>Độ dài <b id="lenv">18</b></span><input type="range" id="len" min="8" max="64" value="18"></label>
      <div class="row">${[["upper", "Chữ hoa"], ["lower", "Chữ thường"], ["digit", "Số"], ["special", "Ký tự đặc biệt"]].map(([k, l]) => `<label class="switch"><input type="checkbox" value="${k}" checked> ${l}</label>`).join("")}</div>
      <label class="field"><span>Số lượng</span><input type="number" id="num" min="1" max="20" value="3"></label>
      <button class="btn primary">Tạo</button><div id="out"></div></form>`;
    $("#len").oninput = e => $("#lenv").textContent = e.target.value;
    $("#gen").onsubmit = e => {
      e.preventDefault();
      const sets = [...body.querySelectorAll("input[type=checkbox]:checked")].map(c => SETS[c.value]);
      if (!sets.length) return say("Chọn ít nhất một loại ký tự", true);
      const len = +$("#len").value, bits = Math.round(len * Math.log2(sets.join("").length));
      const count = Math.min(20, Math.max(1, +$("#num").value || 1));
      $("#out").innerHTML = `<p class="hint">Độ mạnh: ${bits >= 100 ? "rất mạnh" : bits >= 70 ? "mạnh" : "trung bình"} (khoảng ${bits} bit)</p>` + Array.from({ length: count }, () => generate(len, sets))
        .map(p => `<div class="kv"><code>${esc(p)}</code><button type="button" class="link" data-h="gcopy">Copy</button><button type="button" class="link" data-h="gsave">Lưu vào Tài khoản</button></div>`).join("");
    };
  }

  // ---------- sao lưu ----------
  function download(name, text) {
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function backup(body) {
    body.innerHTML = `<div class="rec"><h3>Sao lưu</h3><p class="hint">Bản mã hóa mở bằng mật khẩu chính hiện tại.</p><div class="row"><button class="btn primary" data-h="exportenc">Tải bản mã hóa</button><button class="btn" data-h="exportraw">Tải JSON không mã hóa</button></div></div>
      <div class="rec"><h3>Khôi phục</h3><p class="hint">Chọn file sao lưu. Dữ liệu được gộp vào kho, mục mới hơn được giữ.</p><input type="file" id="imp" accept=".json,.bzinh"></div>`;
    $("#imp").onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        let list = data.records;
        if (data.app === "bzinh-vault") {
          const d = dialog(`<form><h3>Mật khẩu của bản sao lưu</h3><input type="password" id="bpw" required><div class="row end"><button type="button" class="btn" data-no>Hủy</button><button class="btn primary">Mở</button></div></form>`);
          const pw = await new Promise(res => { d.querySelector("form").onsubmit = ev => { ev.preventDefault(); res($("#bpw").value); d.close(); }; d.querySelector("[data-no]").onclick = () => { res(null); d.close(); }; d.oncancel = () => res(null); });
          if (pw === null) return;
          list = await unseal(data, await derive(pw, unb64(data.salt)));
        }
        const ok = Array.isArray(list) && list.every(r => r && typeof r.id === "string" && MODS[r.type] && Number.isFinite(r.u) && (r.purged || (r.f && typeof r.f === "object")) && (!r.tags || Array.isArray(r.tags)));
        if (!ok) return say("File không đúng định dạng sao lưu", true);
        if (!await confirmBox("Khôi phục dữ liệu?", `File có ${list.filter(r => !r.purged).length} mục. Gộp vào kho hiện tại?`, "Khôi phục")) return;
        records = merge(records, list); await save(); say("Đã khôi phục");
      } catch (err) { say(err.name === "OperationError" ? "Sai mật khẩu của bản sao lưu" : "Không đọc được file", true); }
      e.target.value = "";
    };
  }

  // ---------- sự kiện ----------
  $("#hub").addEventListener("click", async e => {
    const el = e.target.closest("button,input[type=checkbox]"); if (!el) return;
    const act = el.dataset.h;
    if (el.dataset.view) { view = el.dataset.view; query = ""; $("#hq").value = ""; $("#hubbody").innerHTML = ""; return draw(); }
    if (act === "retry") return gateView();
    if (act === "lock") return lock();
    if (!key) return;
    const id = el.closest("[data-id]")?.dataset.id, r = records.find(x => x.id === id);
    const change = patch => { Object.assign(r, patch, { u: Date.now() }); draw(); save().then(draw, () => {}); };
    if (act === "new") edit(view);
    else if (act === "gcopy") copy(el.parentNode.querySelector("code").textContent);
    else if (act === "gsave") edit("accounts", null, { password: el.parentNode.querySelector("code").textContent });
    else if (act === "exportenc") download(`bzinh-sao-luu-${ymd(new Date())}.bzinh`, await seal(records));
    else if (act === "exportraw") { if (await confirmBox("Tải bản không mã hóa?", "File này đọc được mật khẩu bằng mắt thường. Đừng gửi cho ai hay đưa lên GitHub.", "Vẫn tải")) download(`bzinh-KHONG-MA-HOA-${ymd(new Date())}.json`, JSON.stringify({ records }, null, 1)); }
    else if (!r) return;
    else if (act === "edit") edit(r.type, r);
    else if (act === "fav") change({ fav: !r.fav });
    else if (act === "del") change({ del: Date.now() });
    else if (act === "restore") change({ del: 0 });
    else if (act === "purge") { if (await confirmBox("Xóa vĩnh viễn?", titleOf(r) + " sẽ không khôi phục được.", "Xóa")) change({ purged: 1, f: {}, tags: [] }); }
    else if (act === "copy") copy(r.f[el.dataset.k]);
    else if (act === "reveal") {
      const code = el.parentNode.querySelector("code"), hidden = el.textContent === "Hiện";
      code.textContent = hidden ? r.f[el.dataset.k] : "••••••••"; el.textContent = hidden ? "Ẩn" : "Hiện";
    } else if (act === "check") {
      let n = -1;
      const k = el.dataset.k, text = r.f[k].split("\n").map(line => /^\s*- \[[ xX]\] /.test(line) && ++n === +el.dataset.n ? line.replace(/\[[ xX]\]/, el.checked ? "[x]" : "[ ]") : line).join("\n");
      change({ f: { ...r.f, [k]: text } });
    }
  });

  // mở lại tab: lấy thay đổi từ máy khác
  async function refresh() {
    if (!key || $("#hubdlg").open) return;
    const before = JSON.stringify(records.map(r => [r.id, r.u]));
    try { await chain; await sync(); if (before !== JSON.stringify(records.map(r => [r.id, r.u]))) draw(); } catch (e) { say(e.message, true); }
  }
  setInterval(() => { if (!document.hidden && !root().hidden) refresh(); }, 30000);

  window.Hub = { show() { show(); }, lock, refresh };
})();
