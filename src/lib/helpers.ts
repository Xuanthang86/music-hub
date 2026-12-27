export const MAX_TOTAL_BYTES = 9e9; // chừa biên dưới 10 GB miễn phí của R2
export const MAX_IMAGE_BYTES = 3e6; // 3 MB cho ảnh bìa / avatar
export const SONG_COLS =
  "s.id,s.title,s.artist,s.genre,COALESCE((SELECT GROUP_CONCAT(g.name, ' · ') FROM song_genres sg JOIN genres g ON g.id=sg.genre_id WHERE sg.song_id=s.id),s.genre) AS genre_tags,s.license,s.license_url,s.attribution,s.source_url,s.artist_id,s.album_id,s.source_id,s.duration,s.description,s.cover_key,s.play_count,s.created_at,s.source_type,s.youtube_id,a.title AS album_title,a.cover_key AS album_cover_key,a.cover_url AS album_cover_url";

export const json = (d: unknown, status = 200, h: HeadersInit = {}) =>
  Response.json(d, { status, headers: h });

export const fail = (m: string, s = 400) => json({ error: m }, s);

export const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export const fold = (s: string) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();

export const slugify = (s: string) =>
  fold(s)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "item";

export const isHttpsUrl = (u: string): boolean => {
  if (!u) return false;
  try {
    const parsed = new URL(u);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
};

export const safeExternalUrl = (u: string): string => {
  const v = String(u ?? "").trim();
  if (!v) return "";
  return isHttpsUrl(v) ? v.slice(0, 500) : "";
};

export const extractYouTubeId = (input: string): string => {
  const v = String(input ?? "").trim();
  if (!v) return "";
  if (/^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
  try {
    const u = new URL(v);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const id = u.pathname.replace(/^\/+/, "").split("/")[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : "";
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
      const vParam = u.searchParams.get("v");
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})(?:\/|$)/);
      if (m) return m[1];
    }
  } catch {
    return "";
  }
  return "";
};

export const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

export async function hashPassword(pw: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 },
      k,
      256
    )
  );
}

export async function createSessionCookie(env: Env, userId: number) {
  const t = crypto.randomUUID() + crypto.randomUUID();
  await env.DB.prepare("INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)")
    .bind(t, userId, Date.now() + 30 * 864e5)
    .run();
  return {
    "Set-Cookie": `sid=${t}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000`,
  };
}

export async function getSetting(db: D1Database, key: string, fallback = ""): Promise<string> {
  const row = await db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(key)
    .first<{ value: string }>();
  return row ? row.value : fallback;
}

export async function getAllSettings(db: D1Database): Promise<Record<string, string>> {
  const rows = (
    await db.prepare("SELECT key,value FROM settings").all<{ key: string; value: string }>()
  ).results;
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export async function logAudit(
  db: D1Database,
  actor: User | null,
  action: string,
  entityType: string,
  entityId: string | number,
  summary: string,
  details = ""
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO audit_logs(actor_id,actor_email,action,entity_type,entity_id,summary,details) VALUES(?,?,?,?,?,?,?)"
    )
    .bind(
      actor?.id ?? null,
      actor?.email ?? "system",
      action.slice(0, 60),
      entityType.slice(0, 60),
      String(entityId ?? "").slice(0, 60),
      summary.slice(0, 240),
      details.slice(0, 1000)
    )
    .run();
}

export function detectAudioMime(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf, 0, Math.min(12, buf.byteLength));
  if (bytes.length < 3) return "";
  // MP3: ID3 tag or MPEG frame sync
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return "audio/mpeg";
  if (bytes[0] === 0xff && (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2))
    return "audio/mpeg";
  // OGG
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53)
    return "audio/ogg";
  // FLAC
  if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43)
    return "audio/flac";
  // WAV (RIFF....WAVE)
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  )
    return "audio/wav";
  return "";
}

export function detectImageMime(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf, 0, Math.min(12, buf.byteLength));
  if (b.length < 4) return "";
  // JPEG
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  // PNG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  // WebP
  if (
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  )
    return "image/webp";
  // GIF
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  return "";
}

export async function saveImageToR2(env: Env, file: File): Promise<{ key: string; mime: string }> {
  if (file.size > MAX_IMAGE_BYTES) throw new Error("Ảnh bìa vượt quá 3 MB");
  const buf = await file.arrayBuffer();
  const mime = detectImageMime(buf);
  if (!mime) throw new Error("Ảnh chỉ hỗ trợ JPG, PNG, WebP hoặc GIF");
  const digest = hex(await crypto.subtle.digest("SHA-256", buf)).slice(0, 32);
  const ext =
    mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/gif" ? "gif" : "jpg";
  const key = `img_${digest}_${ext}`;
  if (!env.R2) throw new Error("Tính năng tải ảnh lên đã tắt. Hãy dùng URL ảnh HTTPS bên ngoài.");
  await env.R2.put(key, buf);
  return { key, mime };
}

export function mimeFromImageKey(key: string): string {
  if (key.endsWith("_png")) return "image/png";
  if (key.endsWith("_webp")) return "image/webp";
  if (key.endsWith("_gif")) return "image/gif";
  return "image/jpeg";
}

export async function checkRateLimit(db: D1Database, req: Request, bucket: string, max = 12): Promise<boolean> {
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  const slot = Math.floor(Date.now() / 6e5);
  const key = `${bucket}:${ip}:${slot}`;
  const n = await db
    .prepare("INSERT INTO rate_limits(key,n) VALUES(?,1) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n")
    .bind(key)
    .first<number>("n");
  // Opportunistic cleanup of old buckets (keep DB small without cron cost)
  if ((n ?? 0) === 1) {
    await db
      .prepare("DELETE FROM rate_limits WHERE key NOT LIKE ?")
      .bind(`%:${slot}`)
      .run()
      .catch(() => {});
  }
  return (n ?? 0) <= max;
}

export async function ensureArtistId(db: D1Database, artistName: string): Promise<number | null> {
  const name = artistName.trim().slice(0, 120);
  if (!name) return null;
  const existing = await db
    .prepare("SELECT id FROM artists WHERE name=?")
    .bind(name)
    .first<{ id: number }>();
  if (existing) return existing.id;
  const baseSlug = slugify(name);
  let slug = baseSlug;
  let i = 1;
  while (await db.prepare("SELECT 1 FROM artists WHERE slug=?").bind(slug).first()) {
    slug = `${baseSlug}-${++i}`;
  }
  const r = await db
    .prepare("INSERT INTO artists(name,slug) VALUES(?,?)")
    .bind(name, slug)
    .run();
  return r.meta.last_row_id || null;
}

export async function ensureGenre(db: D1Database, genreName: string): Promise<void> {
  const name = genreName.trim().slice(0, 80);
  if (!name) return;
  const baseSlug = slugify(name);
  const existing = await db.prepare("SELECT 1 FROM genres WHERE name=?").bind(name).first();
  if (existing) return;
  let slug = baseSlug;
  let i = 1;
  while (await db.prepare("SELECT 1 FROM genres WHERE slug=?").bind(slug).first()) {
    slug = `${baseSlug}-${++i}`;
  }
  await db.prepare("INSERT OR IGNORE INTO genres(name,slug) VALUES(?,?)").bind(name, slug).run();
}

export async function parseJsonBody<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}

export async function ensureMissingColumns(db: D1Database): Promise<void> {
  // Additive compatibility repair for older D1 schemas. Never drops data or relationships.
  // Restore foundational tables before dependent catalog tables. Additive and repeatable.
  const coreTables = [
    "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,salt TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'user' CHECK(role IN('user','admin')),display_name TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','suspended')),created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT)",
    "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS songs(id INTEGER PRIMARY KEY,title TEXT NOT NULL,artist TEXT NOT NULL,search TEXT NOT NULL,genre TEXT NOT NULL DEFAULT '',source_url TEXT NOT NULL DEFAULT '',license TEXT NOT NULL DEFAULT '',license_url TEXT NOT NULL DEFAULT '',attribution TEXT NOT NULL DEFAULT '',ai_declaration TEXT NOT NULL DEFAULT '',r2_key TEXT NOT NULL DEFAULT '',checksum TEXT NOT NULL DEFAULT '',mime TEXT NOT NULL DEFAULT 'video/youtube',size INTEGER NOT NULL DEFAULT 0,rights_status TEXT NOT NULL DEFAULT 'pending' CHECK(rights_status IN('pending','verified','rejected')),ai_status TEXT NOT NULL DEFAULT 'not_checked' CHECK(ai_status IN('not_checked','human_verified','ai_suspected','ai_confirmed','needs_review')),ai_notes TEXT,reviewed_by INTEGER REFERENCES users(id),reviewed_at TEXT,published INTEGER NOT NULL DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,artist_id INTEGER REFERENCES artists(id) ON DELETE SET NULL,album_id INTEGER REFERENCES albums(id) ON DELETE SET NULL,source_id INTEGER REFERENCES sources(id) ON DELETE SET NULL,duration INTEGER NOT NULL DEFAULT 0,description TEXT NOT NULL DEFAULT '',cover_key TEXT NOT NULL DEFAULT '',play_count INTEGER NOT NULL DEFAULT 0,updated_at TEXT,source_type TEXT NOT NULL DEFAULT 'audio' CHECK(source_type IN('audio','youtube')),youtube_id TEXT NOT NULL DEFAULT '',CHECK(published=0 OR (rights_status='verified' AND ai_status='human_verified')))",
    "CREATE TABLE IF NOT EXISTS favorites(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,PRIMARY KEY(user_id,song_id))",
    "CREATE TABLE IF NOT EXISTS listening_history(id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,song_id INTEGER REFERENCES songs(id) ON DELETE CASCADE,played_at TEXT DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY,n INTEGER NOT NULL DEFAULT 0)"
  ];
  for (const sql of coreTables) await db.prepare(sql).run();

  const createTables = [
    `CREATE TABLE IF NOT EXISTS artists(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL,slug TEXT UNIQUE NOT NULL,bio TEXT NOT NULL DEFAULT '',country TEXT NOT NULL DEFAULT '',website_url TEXT NOT NULL DEFAULT '',avatar_key TEXT NOT NULL DEFAULT '',avatar_url TEXT NOT NULL DEFAULT '',featured INTEGER NOT NULL DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE IF NOT EXISTS albums(id INTEGER PRIMARY KEY,title TEXT NOT NULL,artist_id INTEGER REFERENCES artists(id) ON DELETE SET NULL,artist_name TEXT NOT NULL DEFAULT '',release_year INTEGER,description TEXT NOT NULL DEFAULT '',cover_key TEXT NOT NULL DEFAULT '',cover_url TEXT NOT NULL DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE IF NOT EXISTS genres(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL,slug TEXT UNIQUE NOT NULL,description TEXT NOT NULL DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE IF NOT EXISTS sources(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL,website_url TEXT NOT NULL DEFAULT '',default_license TEXT NOT NULL DEFAULT '',default_license_url TEXT NOT NULL DEFAULT '',verification_notes TEXT NOT NULL DEFAULT '',trusted INTEGER NOT NULL DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE IF NOT EXISTS playlists(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,public INTEGER NOT NULL DEFAULT 0,description TEXT NOT NULL DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS playlist_items(playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,song_id INTEGER NOT NULL REFERENCES songs(id),added INTEGER NOT NULL,PRIMARY KEY(playlist_id,song_id))`,
    `CREATE TABLE IF NOT EXISTS audit_logs(id INTEGER PRIMARY KEY,actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,actor_email TEXT NOT NULL DEFAULT '',action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL DEFAULT '',summary TEXT NOT NULL,details TEXT NOT NULL DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE IF NOT EXISTS copyright_reports(id INTEGER PRIMARY KEY,song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,reporter_email TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL,details TEXT NOT NULL,evidence_url TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'open',resolution_notes TEXT NOT NULL DEFAULT '',resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,resolved_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)`,
    `CREATE TABLE IF NOT EXISTS page_visits(id INTEGER PRIMARY KEY AUTOINCREMENT,visit_date TEXT NOT NULL,path TEXT NOT NULL,visitor_hash TEXT NOT NULL,user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,device_type TEXT NOT NULL DEFAULT 'desktop',referrer_host TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  ];
  for (const sql of createTables) {
    try { await db.prepare(sql).run(); } catch { /* optional legacy table may depend on base schema */ }
  }

  const addColumns = [
    "ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'",
    "ALTER TABLE users ADD COLUMN updated_at TEXT",
    "ALTER TABLE playlists ADD COLUMN description TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE playlists ADD COLUMN updated_at TEXT",
    "ALTER TABLE settings ADD COLUMN description TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE settings ADD COLUMN updated_by INTEGER",
    "ALTER TABLE settings ADD COLUMN updated_at TEXT",
    "ALTER TABLE albums ADD COLUMN artist_id INTEGER REFERENCES artists(id) ON DELETE SET NULL",
    "ALTER TABLE songs ADD COLUMN artist_id INTEGER REFERENCES artists(id) ON DELETE SET NULL",
    "ALTER TABLE songs ADD COLUMN album_id INTEGER REFERENCES albums(id) ON DELETE SET NULL",
    "ALTER TABLE songs ADD COLUMN source_id INTEGER REFERENCES sources(id) ON DELETE SET NULL",
    "ALTER TABLE songs ADD COLUMN duration INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE songs ADD COLUMN description TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE songs ADD COLUMN cover_key TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE songs ADD COLUMN play_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE songs ADD COLUMN updated_at TEXT",
    "ALTER TABLE songs ADD COLUMN source_type TEXT NOT NULL DEFAULT 'audio' CHECK(source_type IN('audio','youtube'))",
    "ALTER TABLE songs ADD COLUMN youtube_id TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE artists ADD COLUMN bio TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE artists ADD COLUMN country TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE artists ADD COLUMN website_url TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE artists ADD COLUMN avatar_key TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE artists ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE artists ADD COLUMN featured INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE albums ADD COLUMN artist_name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE albums ADD COLUMN release_year INTEGER",
    "ALTER TABLE albums ADD COLUMN description TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE albums ADD COLUMN cover_key TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE albums ADD COLUMN cover_url TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE genres ADD COLUMN description TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE sources ADD COLUMN website_url TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE sources ADD COLUMN default_license TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE sources ADD COLUMN default_license_url TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE sources ADD COLUMN verification_notes TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE sources ADD COLUMN trusted INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE sources ADD COLUMN updated_at TEXT",
  ];
  for (const sql of addColumns) {
    try { await db.prepare(sql).run(); } catch { /* duplicate column or missing base table */ }
  }

  try {
    await db.prepare("CREATE TABLE IF NOT EXISTS song_genres(song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,genre_id INTEGER NOT NULL REFERENCES genres(id) ON DELETE CASCADE,PRIMARY KEY(song_id,genre_id))").run();
    await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) SELECT s.id,g.id FROM songs s JOIN genres g ON g.name=s.genre WHERE COALESCE(s.genre,'')<>''").run();
  } catch { /* initialized by catalog bootstrap */ }

  const indexes = [
    "CREATE INDEX IF NOT EXISTS song_genres_genre_idx ON song_genres(genre_id,song_id)",
    "CREATE INDEX IF NOT EXISTS songs_source_type_idx ON songs(source_type, published)",
    "CREATE INDEX IF NOT EXISTS songs_artist_idx ON songs(artist_id, published)",
    "CREATE INDEX IF NOT EXISTS songs_album_idx ON songs(album_id, published)",
    "CREATE INDEX IF NOT EXISTS songs_genre_idx ON songs(genre, published)",
    "CREATE INDEX IF NOT EXISTS songs_plays_idx ON songs(published, play_count DESC)",
  ];
  for (const sql of indexes) {
    try { await db.prepare(sql).run(); } catch { /* create once base columns are available */ }
  }

  const defaults = [
    ["site_name", "Music Hub", "Tên hiển thị của nền tảng"],
    ["site_tagline", "Nghe nhạc trực tuyến", "Khẩu hiệu ngắn hiển thị ở trang chủ"],
    ["site_notice", "", "Thông báo ngắn đầu trang"],
    ["allow_registration", "1", "Cho phép đăng ký tài khoản"],
    ["default_page_size", "20", "Số bài hát mỗi trang"],
    ["contact_email", "", "Email liên hệ"],
    ["footer_text", "Music Hub - Không gian nghe nhạc trực tuyến dành cho mọi thiết bị.", "Nội dung chân trang"],
  ];
  for (const [key, value, description] of defaults) {
    try { await db.prepare("INSERT OR IGNORE INTO settings(key,value,description) VALUES(?,?,?)").bind(key,value,description).run(); }
    catch { /* base settings table not available */ }
  }
}

