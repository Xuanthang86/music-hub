const $ = s => document.querySelector(s), au = $("#au"), view = $("#view");
let queue = [], at = -1, me = null, tab = "songs", page = 0, counted = false, heard = 0, last = 0, timer;
async function api(path, opt) { const r = await fetch("/api/" + path, opt), d = await r.json(); if (!r.ok) throw Error(d.error); return d; }
const post = (p, b) => api(p, { method: "POST", body: b instanceof FormData ? b : JSON.stringify(b ?? {}) });
function el(tag, text, fn) { const e = document.createElement(tag); e.textContent = text ?? ""; if (fn) e.onclick = () => Promise.resolve(fn()).catch(x => alert(x.message)); return e; }
function play(i) {
  const s = queue[i]; if (!s) return; at = i; counted = false; heard = last = 0;
  au.src = "/api/audio/" + s.id; au.play().catch(() => {}); $("#now").textContent = `${s.title}, ${s.artist}`;
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: s.artist });
}
function step(d) { const n = at + d; play($("#mode").value === "all" ? (n + queue.length) % queue.length : n); }
au.onended = () => { if ($("#sleep").value === "end") { $("#sleep").value = ""; return; } const m = $("#mode").value; if (m === "one") play(at); else if (m !== "single") step(1); };
au.onerror = () => $("#now").textContent = "Không tải được bài này";
au.ontimeupdate = () => {
  const d = au.currentTime - last; last = au.currentTime; if (d > 0 && d < 2) heard += d;
  if (me && !counted && queue[at] && heard >= Math.min(30, au.duration / 2)) { counted = true; post("history/" + queue[at].id).catch(() => {}); }
};
$("#prev").onclick = () => step(-1); $("#next").onclick = () => step(1);
$("#shuffle").onclick = () => { for (let i = queue.length - 1; i > at + 1; i--) { const j = at + 1 + Math.floor(Math.random() * (i - at)); [queue[i], queue[j]] = [queue[j], queue[i]]; } if (tab === "queue") show(); };
if ("mediaSession" in navigator) { navigator.mediaSession.setActionHandler("previoustrack", () => step(-1)); navigator.mediaSession.setActionHandler("nexttrack", () => step(1)); }
function link(text, href) { const a = el("a", text); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a; }
function row(s, list, i) {
  const r = el("div"); r.className = "row";
  const info = el("small", s.attribution + " "); info.append(link(s.license, s.license_url), " ", link("Nguồn", s.source_url));
  r.append(el("strong", s.title), el("small", s.artist), info, el("button", "Phát", () => { if (tab !== "queue") queue = [...list]; play(i); }));
  if (tab === "queue") r.append(el("button", "Xóa", () => { queue.splice(i, 1); if (i <= at) at--; show(); }));
  else r.append(el("button", "Thêm vào hàng đợi", () => { queue.push(s); }), el("button", "Phát tiếp theo", () => { queue.splice(at + 1, 0, s); }));
  if (tab === "queue" && i) r.append(el("button", "Chuyển lên", () => { [queue[i - 1], queue[i]] = [queue[i], queue[i - 1]]; if (at === i) at--; else if (at === i - 1) at++; show(); }));
  r.append(el("button", "Thêm / bỏ khỏi playlist", async () => {
    const all = await api("playlists");
    if (!all.length) throw Error("Hãy tạo playlist ở mục Playlist trước");
    const n = prompt(all.map((l, k) => `${k + 1}. ${l.name}`).join("\n") + "\nNhập số:");
    if (all[n - 1]) await post(`playlists/${all[n - 1].id}/${s.id}`);
  }));
  r.append(el("button", "Thích / bỏ thích", async () => { await post("favorites/" + s.id); if (tab === "favorites") await show(); }));
  return r;
}
function form(fields, label, send) {
  const f = el("form");
  for (const [name, hint, type = "text"] of fields) { const i = el("input"); i.name = name; i.placeholder = hint; i.type = type; i.setAttribute("aria-label", hint); i.required = name !== "genre"; f.append(i); }
  f.append(el("button", label));
  f.onsubmit = e => { e.preventDefault(); send(new FormData(f)).catch(x => alert(x.message)); };
  return f;
}
async function account() {
  if (!me) {
    const auth = path => async d => { await post(path, Object.fromEntries(d)); me = await api("me"); await show(); };
    const creds = [["email", "Email", "email"], ["password", "Mật khẩu (từ 8 ký tự)", "password"]];
    view.replaceChildren(el("h2", "Đăng nhập"), form(creds, "Đăng nhập", auth("login")), el("h2", "Tạo tài khoản"), form(creds, "Đăng ký", auth("register")));
    return;
  }
  view.replaceChildren(el("p", me.email), el("button", "Đăng xuất", async () => { await post("logout"); me = null; await show(); }));
  if (me.role !== "admin") return;
  view.append(el("h2", "Tải nhạc lên"), form([["file", "File âm thanh", "file"], ["title", "Tên bài"], ["artist", "Nghệ sĩ"], ["genre", "Thể loại"], ["source_url", "URL nguồn", "url"], ["license", "Tên giấy phép"], ["license_url", "URL giấy phép", "url"], ["attribution", "Ghi công, chủ sở hữu quyền"], ["ai_declaration", "Khai báo về AI"]], "Tải lên để chờ duyệt", async d => { await post("admin/songs", d); await show(); }), el("h2", "Kiểm duyệt"));
  for (const s of await api("admin/songs")) {
    const r = el("div"); r.className = "row";
    const review = (rights, ai) => async () => { const notes = prompt("Bằng chứng / lý do:"); if (notes) { await post("admin/review/" + s.id, { rights, ai, notes }); await show(); } };
    r.append(el("strong", `${s.title}, ${s.artist}`), el("small", s.published ? "Đang công khai" : "Chưa công khai"), el("small", "Khai báo AI: " + s.ai_declaration), link("Nguồn", s.source_url), " ", link(s.license, s.license_url), " ", link("Nghe thử", "/api/audio/" + s.id), el("br"),
      el("button", "Đủ quyền, người làm: xuất bản", review("verified", "human_verified")), el("button", "Nghi AI: giữ lại", review("pending", "ai_suspected")), el("button", "Từ chối / gỡ", review("rejected", "needs_review")));
    view.append(r);
  }
}
async function show(more) {
  $("#q").hidden = tab !== "songs";
  if (tab === "browse") return browse();
  if (tab === "playlists" && me) return playlists();
  if (tab === "account") return account();
  if (tab !== "songs" && tab !== "queue" && !me) return view.replaceChildren(el("p", "Đăng nhập ở mục Tài khoản để dùng phần này."));
  page = more ? page + 1 : 0;
  const t = tab, list = t === "queue" ? queue : await api(t === "songs" ? `songs?page=${page}&q=${encodeURIComponent($("#q").value)}` : t);
  if (t !== tab) return;
  if (!more) view.replaceChildren(); else view.lastChild.remove();
  list.forEach((s, i) => view.append(row(s, list, i)));
  if (!view.children.length) view.append(el("p", "Chưa có bài nào."));
  if (t === "songs" && list.length === 20) view.append(el("button", "Xem thêm", () => show(true)));
}
function songList(title, list, ...extra) { view.replaceChildren(el("h2", title), ...extra); list.forEach((s, i) => view.append(row(s, list, i))); if (!list.length) view.append(el("p", "Chưa có bài nào.")); }
async function browse() {
  const all = await api("browse");
  view.replaceChildren();
  for (const [kind, title] of [["artist", "Nghệ sĩ"], ["genre", "Thể loại"]]) {
    view.append(el("h2", title));
    for (const x of all.filter(a => a.kind === kind)) view.append(el("button", `${x.name} (${x.n})`, async () => {
      let n = 0, list = [], part;
      do { part = await api(`songs?${kind}=${encodeURIComponent(x.name)}&page=${n++}`); list.push(...part); } while (part.length === 20 && n < 5);
      songList(x.name, list);
    }));
  }
}
async function openList(id) {
  const l = await api("playlists/" + id), bar = el("div");
  bar.append(el("button", "Phát tất cả", () => { queue = [...l.songs]; play(0); }));
  if (l.mine) bar.append(
    el("button", l.public ? "Đặt riêng tư" : "Công khai", async () => { await post(`playlists/${id}/share`); await openList(id); }),
    el("button", "Xóa playlist", async () => { if (confirm("Xóa playlist này?")) { await post(`playlists/${id}/delete`); await show(); } }));
  if (l.public) bar.append(el("p", "Liên kết chia sẻ: " + location.origin + "/?pl=" + id));
  songList(l.name, l.songs, bar);
}
async function playlists() {
  const all = await api("playlists");
  view.replaceChildren(form([["name", "Tên playlist mới"]], "Tạo playlist", async d => { await post("playlists", Object.fromEntries(d)); await show(); }));
  for (const l of all) view.append(el("button", l.name, () => openList(l.id)));
}
let sleeper;
$("#sleep").onchange = e => {
  clearTimeout(sleeper);
  let v = e.target.value;
  if (v === "custom") v = prompt("Tắt sau bao nhiêu phút?");
  if (Number(v) > 0) sleeper = setTimeout(() => { au.pause(); e.target.value = ""; }, v * 60000);
};
const fail = x => view.replaceChildren(el("p", x.message));
document.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { tab = b.dataset.v; show().catch(fail); });
$("#q").oninput = () => { clearTimeout(timer); timer = setTimeout(() => show().catch(fail), 300); };
let prompted; addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompted = e; });
$("#install").onclick = () => prompted ? prompted.prompt() : alert("iPhone: mở bằng Safari, bấm Chia sẻ, chọn Thêm vào MH chính. Android: mở menu trình duyệt, chọn Cài đặt ứng dụng.");
navigator.serviceWorker?.register("/sw.js");
api("me").then(u => { me = u; const id = new URLSearchParams(location.search).get("pl"); return id ? openList(id) : show(); }).catch(fail);
