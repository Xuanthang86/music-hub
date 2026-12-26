interface Env { DB: D1Database; R2: R2Bucket }
type User = { id: number; role: string; email: string };
const MAX_FILE = 15e6, MAX_TOTAL = 9e9; // chừa biên dưới 10 GB miễn phí của R2
const json = (d: unknown, status = 200, h: HeadersInit = {}) => Response.json(d, { status, headers: h });
const fail = (m: string, s = 400) => json({ error: m }, s);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").toLowerCase();
const COLS = "id,title,artist,genre,license,license_url,attribution,source_url";
async function hash(pw: string, salt: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 }, k, 256));
}
async function session(env: Env, id: number) {
  const t = crypto.randomUUID() + crypto.randomUUID();
  await env.DB.prepare("INSERT INTO sessions VALUES(?,?,?)").bind(t, id, Date.now() + 30 * 864e5).run();
  return { "Set-Cookie": `sid=${t}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000` };
}
async function api(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url), p = url.pathname.slice(5), m = req.method, db = env.DB;
  if (m !== "GET" && req.headers.get("Origin") !== url.origin) return fail("Origin không hợp lệ", 403);
  const sid = req.headers.get("Cookie")?.match(/(?:^|; )sid=([\w-]+)/)?.[1];
  const me = sid ? await db.prepare("SELECT u.id,u.role,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE token=? AND expires>?").bind(sid, Date.now()).first<User>() : null;
  if (m === "POST" && (p === "register" || p === "login")) {
    const key = `${req.headers.get("CF-Connecting-IP")}:${Math.floor(Date.now() / 6e5)}`;
    const n = await db.prepare("INSERT INTO rate_limits VALUES(?,1) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n").bind(key).first<number>("n");
    if ((n ?? 0) > 10) return fail("Thử quá nhiều lần, hãy đợi 10 phút", 429);
    const { email = "", password = "" } = await req.json<{ email?: string; password?: string }>();
    const e = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(e) || password.length < 8 || password.length > 128) return fail("Email sai hoặc mật khẩu dưới 8 ký tự");
    if (p === "register") {
      const salt = crypto.randomUUID();
      const r = await db.prepare("INSERT OR IGNORE INTO users(email,pass,salt) VALUES(?,?,?)").bind(e, await hash(password, salt), salt).run();
      if (!r.meta.changes) return fail("Email đã được dùng", 409);
      return json({ ok: true }, 201, await session(env, r.meta.last_row_id));
    }
    const u = await db.prepare("SELECT id,pass,salt FROM users WHERE email=?").bind(e).first<{ id: number; pass: string; salt: string }>();
    if (!u || (await hash(password, u.salt)) !== u.pass) return fail("Sai email hoặc mật khẩu", 401);
    return json({ ok: true }, 200, await session(env, u.id));
  }
  if (p === "me") return json(me);
  if (p === "logout" && m === "POST") {
    await db.prepare("DELETE FROM sessions WHERE token=?").bind(sid ?? "").run();
    return json({ ok: true }, 200, { "Set-Cookie": "sid=; Path=/; Max-Age=0" });
  }
  if (p === "songs" && m === "GET") {
    const g = (k: string) => url.searchParams.get(k) ?? "", page = Math.max(0, Number(g("page")) || 0);
    return json((await db.prepare(`SELECT ${COLS} FROM songs WHERE published=1 AND instr(search,?1)>0 AND (?2='' OR artist=?2) AND (?3='' OR genre=?3) ORDER BY id DESC LIMIT 20 OFFSET ?4`).bind(fold(g("q")).slice(0, 80), g("artist"), g("genre"), page * 20).all()).results);
  }
  if (p === "browse") return json((await db.prepare("SELECT 'artist' kind,artist name,COUNT(*) n FROM songs WHERE published=1 GROUP BY artist UNION ALL SELECT 'genre',genre,COUNT(*) FROM songs WHERE published=1 AND genre<>'' GROUP BY genre ORDER BY 1,2 LIMIT 500").all()).results);
  const view = p.match(/^playlists\/(\d+)$/);
  if (view && m === "GET") {
    const l = await db.prepare("SELECT id,name,public,user_id FROM playlists WHERE id=?").bind(view[1]).first<{ name: string; public: number; user_id: number }>();
    if (!l || (!l.public && l.user_id !== me?.id)) return fail("Không tìm thấy", 404);
    const songs = (await db.prepare(`SELECT ${COLS} FROM songs JOIN playlist_items i ON i.song_id=songs.id WHERE i.playlist_id=? AND published=1 ORDER BY i.added LIMIT 200`).bind(view[1]).all()).results;
    return json({ name: l.name, public: l.public, mine: l.user_id === me?.id, songs });
  }
  const audio = p.match(/^audio\/(\d+)$/);
  if (audio) {
    const s = await db.prepare("SELECT r2_key,mime,size,published FROM songs WHERE id=?").bind(audio[1]).first<{ r2_key: string; mime: string; size: number; published: number }>();
    if (!s || (!s.published && me?.role !== "admin")) return fail("Không tìm thấy", 404);
    const range = req.headers.get("Range")?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0, end = range?.[2] ? Math.min(Number(range[2]), s.size - 1) : s.size - 1;
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${s.size}` } });
    const o = await env.R2.get(s.r2_key, { range: { offset: start, length: end - start + 1 } });
    if (!o) return fail("Thiếu file", 404);
    const h: Record<string, string> = { "Content-Type": s.mime, "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), "Cache-Control": "private, no-store" };
    if (range) h["Content-Range"] = `bytes ${start}-${end}/${s.size}`;
    return new Response(o.body, { status: range ? 206 : 200, headers: h });
  }
  if (!me) return fail("Hãy đăng nhập", 401);
  if (p === "favorites" && m === "GET") return json((await db.prepare(`SELECT ${COLS} FROM songs JOIN favorites f ON f.song_id=id WHERE f.user_id=? AND published=1 LIMIT 200`).bind(me.id).all()).results);
  if (p === "history" && m === "GET") return json((await db.prepare(`SELECT ${COLS} FROM songs JOIN (SELECT song_id,MAX(id) last FROM listening_history WHERE user_id=? GROUP BY song_id) h ON h.song_id=songs.id WHERE published=1 ORDER BY last DESC LIMIT 50`).bind(me.id).all()).results);
  const act = p.match(/^(favorites|history)\/(\d+)$/);
  if (act && m === "POST") {
    if (!(await db.prepare("SELECT 1 FROM songs WHERE id=? AND published=1").bind(act[2]).first())) return fail("Không tìm thấy", 404);
    if (act[1] === "history") await db.prepare("INSERT INTO listening_history(user_id,song_id) VALUES(?,?)").bind(me.id, act[2]).run();
    else {
      const d = await db.prepare("DELETE FROM favorites WHERE user_id=? AND song_id=?").bind(me.id, act[2]).run();
      if (!d.meta.changes) await db.prepare("INSERT INTO favorites VALUES(?,?)").bind(me.id, act[2]).run();
    }
    return json({ ok: true });
  }
  if (p === "playlists" && m === "GET") return json((await db.prepare("SELECT id,name,public FROM playlists WHERE user_id=? ORDER BY id DESC").bind(me.id).all()).results);
  if (p === "playlists" && m === "POST") {
    const name = String((await req.json<{ name?: string }>()).name ?? "").trim().slice(0, 80);
    if (!name) return fail("Cần tên playlist");
    await db.prepare("INSERT INTO playlists(user_id,name) VALUES(?,?)").bind(me.id, name).run();
    return json({ ok: true }, 201);
  }
  const pl = p.match(/^playlists\/(\d+)\/(share|delete|\d+)$/);
  if (pl && m === "POST") {
    const [, id, op] = pl;
    if (!(await db.prepare("SELECT 1 FROM playlists WHERE id=? AND user_id=?").bind(id, me.id).first())) return fail("Không tìm thấy", 404);
    if (op === "share") await db.prepare("UPDATE playlists SET public=1-public WHERE id=?").bind(id).run();
    else if (op === "delete") await db.prepare("DELETE FROM playlists WHERE id=?").bind(id).run();
    else {
      const d = await db.prepare("DELETE FROM playlist_items WHERE playlist_id=? AND song_id=?").bind(id, op).run();
      if (!d.meta.changes) await db.prepare("INSERT INTO playlist_items SELECT ?,id,? FROM songs WHERE id=? AND published=1").bind(id, Date.now(), op).run();
    }
    return json({ ok: true });
  }
  if (me.role !== "admin") return fail("Không có quyền", 403);
  if (p === "admin/songs" && m === "GET") return json((await db.prepare("SELECT * FROM songs ORDER BY published,id DESC LIMIT 100").all()).results);
  if (p === "admin/songs" && m === "POST") {
    if (Number(req.headers.get("Content-Length")) > MAX_FILE + 1e5) return fail("File quá 15 MB", 413);
    const f = await req.formData(), file = f.get("file") as unknown as File;
    const v = ["title", "artist", "genre", "source_url", "license", "license_url", "attribution", "ai_declaration"].map(k => String(f.get(k) ?? "").trim().slice(0, 500));
    if (!file?.size || file.size > MAX_FILE || v.some((x, i) => !x && i !== 2)) return fail("Thiếu thông tin hoặc file quá 15 MB");
    if (![v[3], v[5]].every(u => /^https:\/\//.test(u))) return fail("URL nguồn và giấy phép phải là https");
    const buf = await file.arrayBuffer(), head = String.fromCharCode(...new Uint8Array(buf, 0, Math.min(4, buf.byteLength)));
    const mime = ["ID3", "\xff\xfb", "\xff\xf3"].some(x => head.startsWith(x)) ? "audio/mpeg" : head === "OggS" ? "audio/ogg" : head === "fLaC" ? "audio/flac" : "";
    if (!mime) return fail("Chỉ nhận MP3, OGG, FLAC");
    const used = await db.prepare("SELECT COALESCE(SUM(size),0) n FROM songs").first<number>("n");
    if ((used ?? 0) + file.size > MAX_TOTAL) return fail("Đã chạm ngưỡng dung lượng miễn phí", 507);
    const sum = hex(await crypto.subtle.digest("SHA-256", buf));
    if (await db.prepare("SELECT 1 FROM songs WHERE checksum=?").bind(sum).first()) return fail("File trùng", 409);
    await env.R2.put(sum, buf);
    await db.prepare("INSERT INTO songs(title,artist,genre,source_url,license,license_url,attribution,ai_declaration,search,r2_key,checksum,mime,size) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(...v, fold(`${v[0]} ${v[1]} ${v[2]}`), sum, sum, mime, file.size).run();
    return json({ ok: true }, 201);
  }
  const rv = p.match(/^admin\/review\/(\d+)$/);
  if (rv && m === "POST") {
    const b = await req.json<{ rights: string; ai: string; notes: string }>();
    if (!b.notes?.trim()) return fail("Cần ghi bằng chứng kiểm duyệt");
    await db.prepare("UPDATE songs SET rights_status=?1,ai_status=?2,ai_notes=?3,reviewed_by=?4,reviewed_at=CURRENT_TIMESTAMP,published=(?1='verified' AND ?2='human_verified') WHERE id=?5")
      .bind(b.rights, b.ai, b.notes, me.id, rv[1]).run();
    return json({ ok: true });
  }
  return fail("Không tìm thấy", 404);
}
export default {
  fetch: (req: Request, env: Env) => api(req, env).catch(e => { console.error(e); return fail("Lỗi máy chủ hoặc dữ liệu không hợp lệ", 500); }),
};
