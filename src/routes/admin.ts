import {
  ensureArtistId,
  ensureGenre,
  extractYouTubeId,
  fail,
  fold,
  getAllSettings,
  getSetting,
  isHttpsUrl,
  json,
  logAudit,
  parseJsonBody,
  safeExternalUrl,
  slugify,
} from "../lib/helpers.ts";
import { ensureCatalogIngestionSchema, runCatalogIngestion } from "../lib/catalog-ingestion.ts";
import { diffDaysInclusive, getVisitAnalytics, getVisitSummaryCounts, isValidDateStr, vnDateString } from "../lib/analytics.ts";
import { fetchYouTubeVideoMeta } from "../lib/youtube-meta.ts";

const ALLOWED_RIGHTS = new Set(["pending", "verified", "rejected"]);
const ALLOWED_AI = new Set([
  "not_checked",
  "human_verified",
  "ai_suspected",
  "ai_confirmed",
  "needs_review",
]);
const ALLOWED_REPORT_STATUS = new Set(["open", "reviewing", "resolved", "dismissed"]);
const EDITABLE_SETTINGS = new Set([
  "site_name",
  "site_tagline",
  "site_notice",
  "allow_registration",
  "max_upload_mb",
  "default_page_size",
  "contact_email",
  "ios_store_url",
  "android_store_url",
  "footer_text",
]);

export async function handleAdminRoutes(
  req: Request,
  env: Env,
  path: string,
  method: string,
  url: URL,
  me: User
): Promise<Response | null> {
  if (!path.startsWith("admin/")) return null;
  if (me.role !== "admin") return fail("Bạn không có quyền quản trị", 403);

  const db = env.DB;
  const sub = path.slice(6);
  if (sub.startsWith("ingestion/")) await ensureCatalogIngestionSchema(db);

  // DASHBOARD
  if (sub === "dashboard" && method === "GET") {
    const [counts, visitCounts, genreStats, recentSongs, recentAudit, openReports] = await Promise.all([
      db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM songs) AS total_songs,
            (SELECT COUNT(*) FROM songs WHERE published=1) AS published_songs,
            (SELECT COUNT(*) FROM songs WHERE published=0 AND rights_status<>'rejected') AS pending_songs,
            (SELECT COUNT(*) FROM songs WHERE rights_status='rejected') AS rejected_songs,
            (SELECT COUNT(*) FROM songs WHERE ai_status IN ('ai_suspected','ai_confirmed')) AS ai_flagged_songs,
            (SELECT COUNT(*) FROM artists) AS artists,
            (SELECT COUNT(*) FROM albums) AS albums,
            (SELECT COUNT(*) FROM genres) AS genres,
            (SELECT COUNT(*) FROM sources) AS sources,
            (SELECT COUNT(*) FROM users) AS users,
            (SELECT COUNT(*) FROM users WHERE role='admin') AS admins,
            (SELECT COUNT(*) FROM playlists) AS playlists,
            (SELECT COUNT(*) FROM copyright_reports WHERE status IN ('open','reviewing')) AS open_reports,
            (SELECT COALESCE(SUM(size),0) FROM songs) AS storage_bytes,
            (SELECT COUNT(*) FROM songs WHERE COALESCE(source_type,'audio')<>'youtube') AS legacy_audio_songs,
            (SELECT COALESCE(SUM(play_count),0) FROM songs) AS total_plays`
        )
        .first<Record<string, number>>(),
      getVisitSummaryCounts(db),
      db
        .prepare(
          `SELECT COALESCE(NULLIF(genre,''), 'Chưa phân loại') AS name, COUNT(*) AS count
           FROM songs GROUP BY name ORDER BY count DESC LIMIT 8`
        )
        .all(),
      db
        .prepare(
          "SELECT id,title,artist,genre,rights_status,ai_status,published,play_count,size,created_at FROM songs ORDER BY id DESC LIMIT 6"
        )
        .all(),
      db
        .prepare(
          "SELECT id,actor_email,action,entity_type,entity_id,summary,created_at FROM audit_logs ORDER BY id DESC LIMIT 8"
        )
        .all(),
      db
        .prepare(
          `SELECT r.id,r.song_id,s.title AS song_title,r.reporter_email,r.reason,r.status,r.created_at
           FROM copyright_reports r LEFT JOIN songs s ON s.id=r.song_id
           WHERE r.status IN ('open','reviewing') ORDER BY r.id DESC LIMIT 5`
        )
        .all(),
    ]);

    return json({
      counts: { ...(counts ?? {}), ...visitCounts },
      storage_quota_bytes: 0,
      media_storage_mode: "official_embeds_only",
      genres: genreStats.results,
      recent_songs: recentSongs.results,
      recent_audit: recentAudit.results,
      open_reports: openReports.results,
    });
  }

  // VISIT ANALYTICS
  if (sub === "analytics" && method === "GET") {
    const from = (url.searchParams.get("from") ?? "").trim();
    const to = (url.searchParams.get("to") ?? "").trim();
    if (from || to) {
      if (!isValidDateStr(from) || !isValidDateStr(to)) {
        return fail("Định dạng ngày không hợp lệ (cần YYYY-MM-DD)");
      }
      if (from > to) {
        return fail("Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc");
      }
      if (diffDaysInclusive(from, to) > 90) {
        return fail("Chỉ hỗ trợ xem thống kê tối đa 90 ngày mỗi lần");
      }
      const today = vnDateString();
      const clampedTo = to > today ? today : to;
      if (from > clampedTo) {
        return fail("Ngày bắt đầu không thể lớn hơn ngày hôm nay");
      }
      const data = await getVisitAnalytics(db, { from, to: clampedTo });
      return json(data, 200, { "Cache-Control": "no-store" });
    }
    const rawDays = Number(url.searchParams.get("days")) || 14;
    const days = rawDays === 7 || rawDays === 30 ? rawDays : 14;
    const data = await getVisitAnalytics(db, { days });
    return json(data, 200, { "Cache-Control": "no-store" });
  }

  // SONGS LIST
  if (sub === "songs" && method === "GET") {
    const g = (k: string) => (url.searchParams.get(k) ?? "").trim();
    const q = fold(g("q")).slice(0, 80);
    const status = g("status");
    const ai = g("ai");
    const genre = g("genre").slice(0, 80);
    const sort = g("sort");
    const limit = Math.max(1, Math.min(100, Number(g("limit")) || 20));
    const page = Math.max(0, Number(g("page")) || 0);

    const clauses: string[] = ["1=1"];
    const params: unknown[] = [];
    if (q) {
      clauses.push("instr(s.search, ?) > 0");
      params.push(q);
    }
    if (status === "published") clauses.push("s.published = 1");
    else if (status === "pending") clauses.push("s.published = 0 AND s.rights_status <> 'rejected'");
    else if (status === "rejected") clauses.push("s.rights_status = 'rejected'");
    else if (status === "unpublished") clauses.push("s.published = 0");
    if (ai && ALLOWED_AI.has(ai)) {
      clauses.push("s.ai_status = ?");
      params.push(ai);
    }
    if (genre) {
      clauses.push("s.genre = ?");
      params.push(genre);
    }

    let orderBy = "s.published ASC, s.id DESC";
    if (sort === "newest") orderBy = "s.id DESC";
    else if (sort === "title") orderBy = "LOWER(s.title) ASC";
    else if (sort === "popular") orderBy = "s.play_count DESC, s.id DESC";
    else if (sort === "size") orderBy = "s.size DESC";

    const where = "WHERE " + clauses.join(" AND ");
    const [total, rows] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS n FROM songs s ${where}`)
        .bind(...params)
        .first<number>("n"),
      db
        .prepare(
          `SELECT s.*, a.title AS album_title, src.name AS source_name
           FROM songs s
           LEFT JOIN albums a ON a.id=s.album_id
           LEFT JOIN sources src ON src.id=s.source_id
           ${where}
           ORDER BY ${orderBy}
           LIMIT ? OFFSET ?`
        )
        .bind(...params, limit, page * limit)
        .all(),
    ]);

    return json({ items: rows.results, total: total ?? 0, page, limit });
  }

  // SONGS CREATE (DIRECT AUDIO URL OR OFFICIAL YOUTUBE EMBED; NO SERVER MEDIA STORAGE)
  if (sub === "songs" && method === "POST") {
    const ct = req.headers.get("Content-Type") || "";
    const fields: Record<string, string> = {};
    if (ct.includes("multipart/form-data")) {
      const form = await req.formData();
      for (const [key, value] of form.entries()) if (typeof value === "string") fields[key] = value.trim();
    } else {
      const body = await parseJsonBody<Record<string, unknown>>(req);
      if (!body) return fail("Dữ liệu không hợp lệ");
      for (const [key, value] of Object.entries(body)) fields[key] = String(value ?? "").trim();
    }
    const getStr = (key: string, max = 500) => (fields[key] ?? "").slice(0, max);
    const sourceType = getStr("source_type", 20) === "audio" ? "audio" : "youtube";
    const youtubeId = sourceType === "youtube" ? extractYouTubeId(getStr("youtube_id", 300) || getStr("source_url", 500)) : "";
    const title = getStr("title", 200);
    const artist = getStr("artist", 120);
    const genre = getStr("genre", 80);
    const genreNames = [...new Set((getStr("genres", 500) || genre).split(",").map((v) => v.trim().slice(0, 80)).filter(Boolean))];
    const rawSourceUrl = getStr("source_url", 500);
    const sourceUrl = sourceType === "youtube"
      ? (rawSourceUrl || (youtubeId ? `https://www.youtube.com/watch?v=${youtubeId}` : ""))
      : rawSourceUrl;
    const license = getStr("license", 160);
    const licenseUrl = getStr("license_url", 500);
    const attribution = getStr("attribution", 500);
    const aiDeclaration = getStr("ai_declaration", 500);
    const description = getStr("description", 1000);
    const duration = Math.max(0, Math.min(36000, Math.round(Number(getStr("duration", 12)) || 0)));
    const albumId = Number(getStr("album_id", 12)) || null;
    const sourceId = Number(getStr("source_id", 12)) || null;
    const coverUrl = safeExternalUrl(getStr("cover_url", 500));

    if (sourceType === "youtube" && (!youtubeId || extractYouTubeId(sourceUrl) !== youtubeId)) {
      return fail("Chỉ hỗ trợ liên kết hoặc mã video YouTube hợp lệ.");
    }
    if (sourceType === "audio" && extractYouTubeId(sourceUrl)) {
      return fail("Nguồn Audio phải là URL luồng âm thanh trực tiếp, không phải liên kết YouTube.");
    }
    if (!title || !artist || !attribution || !aiDeclaration || !license || !licenseUrl) {
      return fail("Vui lòng điền tên bài hát, nghệ sĩ, giấy phép, ghi công và khai báo AI.");
    }
    if (!isHttpsUrl(sourceUrl) || !isHttpsUrl(licenseUrl)) {
      return fail("URL nguồn và URL giấy phép phải bắt đầu bằng https://");
    }
    if (await db.prepare("SELECT 1 FROM songs WHERE source_url=? AND source_type=?").bind(sourceUrl, sourceType).first()) {
      return fail("Nguồn phát này đã tồn tại trong thư viện", 409);
    }

    const artistId = await ensureArtistId(db, artist);
    for (const name of genreNames) await ensureGenre(db, name);
    const search = fold(`${title} ${artist} ${genreNames.join(" ")} ${description}`);
    const checksum = sourceType === "youtube" ? `yt_${youtubeId}` : `audio_${sourceUrl}`;
    const mime = sourceType === "youtube" ? "video/youtube" : "audio/mpeg";
    const r2Key = sourceType === "youtube" ? `yt_${youtubeId}` : `audio_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const ytMeta = sourceType === "youtube" ? await fetchYouTubeVideoMeta(youtubeId) : { publishedAt: null, viewCount: null };
    const r = await db.prepare(`INSERT INTO songs(title,artist,genre,source_url,license,license_url,attribution,ai_declaration,search,r2_key,checksum,mime,size,artist_id,album_id,source_id,duration,description,cover_key,source_type,youtube_id,play_count,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,COALESCE(?,CURRENT_TIMESTAMP))`)
      .bind(title,artist,genre,sourceUrl,license,licenseUrl,attribution,aiDeclaration,search,r2Key,checksum,mime,0,artistId,albumId,sourceId,duration,description,coverUrl,sourceType,youtubeId,ytMeta.viewCount ?? 0,ytMeta.publishedAt).run();
    for (const name of genreNames) {
      const g = await db.prepare("SELECT id FROM genres WHERE name=?").bind(name).first<{id:number}>();
      if (g) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(r.meta.last_row_id,g.id).run();
    }
    const action = sourceType === "youtube" ? "song.add_youtube" : "song.add_audio";
    await logAudit(db, me, action, "song", r.meta.last_row_id, `Thêm ${sourceType === "youtube" ? "video YouTube" : "nguồn Audio"}: ${title} — ${artist}`);
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }
  // SONG UPDATE / DELETE
  const songMatch = sub.match(/^songs\/(\d+)$/);
  if (songMatch && (method === "PATCH" || method === "DELETE")) {
    const id = Number(songMatch[1]);
    const existing = await db
      .prepare("SELECT id,title,r2_key,cover_key,source_type,youtube_id FROM songs WHERE id=?")
      .bind(id)
      .first<{ id: number; title: string; r2_key: string; cover_key: string; source_type?: string; youtube_id?: string }>();
    if (!existing) return fail("Không tìm thấy bài hát", 404);

    if (method === "DELETE") {
      await db.prepare("DELETE FROM favorites WHERE song_id=?").bind(id).run();
      await db.prepare("DELETE FROM listening_history WHERE song_id=?").bind(id).run();
      await db.prepare("DELETE FROM playlist_items WHERE song_id=?").bind(id).run();
      await db.prepare("DELETE FROM songs WHERE id=?").bind(id).run();
      if (env.R2 && existing.source_type !== "youtube" && existing.r2_key && !existing.r2_key.startsWith("yt_")) {
        await env.R2.delete(existing.r2_key).catch(() => {});
      }
      await logAudit(db, me, "song.delete", "song", id, `Xóa bài hát: ${existing.title}`);
      return json({ ok: true });
    }

    const ct = req.headers.get("Content-Type") || "";
    let fields: Record<string, string> = {};
    if (ct.includes("multipart/form-data")) {
      const f = await req.formData();
      for (const [k, v] of f.entries()) {
        if (typeof v === "string") fields[k] = v.trim();
      }
    } else {
      const b = await parseJsonBody<Record<string, unknown>>(req);
      if (!b) return fail("Dữ liệu không hợp lệ");
      for (const [k, v] of Object.entries(b)) fields[k] = String(v ?? "").trim();
    }

    const title = (fields.title ?? "").slice(0, 200);
    const artist = (fields.artist ?? "").slice(0, 120);
    const genre = (fields.genre ?? "").slice(0, 80);
    const genreNames = [...new Set((fields.genres || genre).split(",").map((v) => v.trim().slice(0, 80)).filter(Boolean))];
    const sourceUrl = (fields.source_url ?? "").slice(0, 500);
    const license = (fields.license ?? "").slice(0, 160);
    const licenseUrl = (fields.license_url ?? "").slice(0, 500);
    const attribution = (fields.attribution ?? "").slice(0, 500);
    const aiDeclaration = (fields.ai_declaration ?? "").slice(0, 500);
    const description = (fields.description ?? "").slice(0, 1000);
    const duration = Math.max(0, Math.min(36000, Math.round(Number(fields.duration) || 0)));
    const albumId = Number(fields.album_id) || null;
    const sourceId = Number(fields.source_id) || null;

    if (!title || !artist || !sourceUrl || !license || !licenseUrl || !attribution || !aiDeclaration) {
      return fail("Thiếu thông tin bài hát bắt buộc");
    }
    if (!isHttpsUrl(sourceUrl) || !isHttpsUrl(licenseUrl)) {
      return fail("URL nguồn và giấy phép phải là https://");
    }

    if (fields.cover_url && !isHttpsUrl(fields.cover_url)) return fail("URL ảnh bìa phải bắt đầu bằng https://");
    const coverKey = fields.remove_cover === "1" ? "" : safeExternalUrl(fields.cover_url ?? "") || existing.cover_key || "";

    const artistId = await ensureArtistId(db, artist);
    for (const name of genreNames) await ensureGenre(db, name);
    const search = fold(`${title} ${artist} ${genreNames.join(" ")} ${description}`);

    const sourceType = fields.source_type === "audio" ? "audio" : "youtube";
    const youtubeId = sourceType === "youtube" ? extractYouTubeId(fields.youtube_id ?? sourceUrl) : "";
    if (sourceType === "youtube" && !youtubeId) return fail("Vui lòng nhập liên kết hoặc mã video YouTube hợp lệ.");
    if (sourceType === "audio" && extractYouTubeId(sourceUrl)) return fail("Nguồn Audio phải là URL luồng âm thanh trực tiếp, không phải liên kết YouTube.");
    const normalizedSourceUrl = sourceType === "youtube" ? `https://www.youtube.com/watch?v=${youtubeId}` : sourceUrl;
    const checksum = sourceType === "youtube" ? `yt_${youtubeId}` : `audio_${normalizedSourceUrl}`;
    const r2Key = sourceType === "youtube" ? `yt_${youtubeId}` : `audio_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const mime = sourceType === "youtube" ? "video/youtube" : "audio/mpeg";

    await db
      .prepare(
        `UPDATE songs SET title=?,artist=?,genre=?,source_url=?,license=?,license_url=?,attribution=?,ai_declaration=?,
          search=?,artist_id=?,album_id=?,source_id=?,duration=?,description=?,cover_key=?,youtube_id=?,source_type=?,r2_key=?,checksum=?,mime=?,size=0,updated_at=CURRENT_TIMESTAMP
         WHERE id=?`
      )
      .bind(
        title,
        artist,
        genre,
        normalizedSourceUrl,
        license,
        licenseUrl,
        attribution,
        aiDeclaration,
        search,
        artistId,
        albumId,
        sourceId,
        duration,
        description,
        coverKey,
        youtubeId,
        sourceType,
        r2Key,
        checksum,
        mime,
        id
      )
      .run();

    await db.prepare("DELETE FROM song_genres WHERE song_id=?").bind(id).run();
    for (const name of genreNames) {
      const g = await db.prepare("SELECT id FROM genres WHERE name=?").bind(name).first<{id:number}>();
      if (g) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(id,g.id).run();
    }
    await logAudit(db, me, "song.update", "song", id, `Cập nhật metadata bài hát: ${title}`);
    return json({ ok: true });
  }

  // REVIEW / MODERATION
  const rv = sub.match(/^review\/(\d+)$/);
  if (rv && method === "POST") {
    const id = Number(rv[1]);
    const b = await parseJsonBody<{ rights?: string; ai?: string; notes?: string }>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const rights = String(b.rights ?? "").trim();
    const ai = String(b.ai ?? "").trim();
    const notes = String(b.notes ?? "").trim().slice(0, 1000);
    if (!ALLOWED_RIGHTS.has(rights) || !ALLOWED_AI.has(ai)) {
      return fail("Trạng thái kiểm duyệt không hợp lệ");
    }
    if (!notes) return fail("Cần ghi bằng chứng hoặc lý do kiểm duyệt");
    const song = await db.prepare("SELECT title FROM songs WHERE id=?").bind(id).first<{ title: string }>();
    if (!song) return fail("Không tìm thấy bài hát", 404);

    await db
      .prepare(
        "UPDATE songs SET rights_status=?1,ai_status=?2,ai_notes=?3,reviewed_by=?4,reviewed_at=CURRENT_TIMESTAMP,published=(?1='verified' AND ?2='human_verified'),updated_at=CURRENT_TIMESTAMP WHERE id=?5"
      )
      .bind(rights, ai, notes, me.id, id)
      .run();

    await logAudit(
      db,
      me,
      "song.review",
      "song",
      id,
      `Kiểm duyệt "${song.title}": quyền=${rights}, AI=${ai}`,
      notes
    );
    return json({ ok: true });
  }

  // ARTISTS CRUD
  if (sub === "artists" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT ar.*, (SELECT COUNT(*) FROM songs s WHERE s.artist_id=ar.id OR s.artist=ar.name) AS song_count,
          (SELECT COUNT(*) FROM albums al WHERE al.artist_id=ar.id) AS album_count
         FROM artists ar ORDER BY ar.featured DESC, ar.name ASC`
      )
      .all();
    return json({ items: rows.results });
  }

  if (sub === "artists" && method === "POST") {
    const f = await parseArtistPayload(req, env);
    if (f instanceof Response) return f;
    const baseSlug = slugify(f.name);
    let slug = baseSlug;
    let i = 1;
    while (await db.prepare("SELECT 1 FROM artists WHERE slug=?").bind(slug).first()) {
      slug = `${baseSlug}-${++i}`;
    }
    try {
      const r = await db
        .prepare(
          "INSERT INTO artists(name,slug,bio,country,website_url,avatar_key,avatar_url,featured) VALUES(?,?,?,?,?,?,?,?)"
        )
        .bind(f.name, slug, f.bio, f.country, f.website_url, f.avatar_key, f.avatar_url, f.featured)
        .run();
      await logAudit(db, me, "artist.create", "artist", r.meta.last_row_id, `Thêm nghệ sĩ: ${f.name}`);
      return json({ ok: true, id: r.meta.last_row_id }, 201);
    } catch {
      return fail("Tên nghệ sĩ đã tồn tại", 409);
    }
  }

  const artistMatch = sub.match(/^artists\/(\d+)$/);
  if (artistMatch && (method === "PATCH" || method === "DELETE")) {
    const id = Number(artistMatch[1]);
    const existing = await db
      .prepare("SELECT id,name,avatar_key FROM artists WHERE id=?")
      .bind(id)
      .first<{ id: number; name: string; avatar_key: string }>();
    if (!existing) return fail("Không tìm thấy nghệ sĩ", 404);
    if (method === "DELETE") {
      await db.prepare("DELETE FROM artists WHERE id=?").bind(id).run();
      await logAudit(db, me, "artist.delete", "artist", id, `Xóa nghệ sĩ: ${existing.name}`);
      return json({ ok: true });
    }
    const f = await parseArtistPayload(req, env, existing.avatar_key);
    if (f instanceof Response) return f;
    try {
      await db
        .prepare(
          "UPDATE artists SET name=?,bio=?,country=?,website_url=?,avatar_key=?,avatar_url=?,featured=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
        )
        .bind(f.name, f.bio, f.country, f.website_url, f.avatar_key, f.avatar_url, f.featured, id)
        .run();
      await logAudit(db, me, "artist.update", "artist", id, `Cập nhật nghệ sĩ: ${f.name}`);
      return json({ ok: true });
    } catch {
      return fail("Tên nghệ sĩ bị trùng", 409);
    }
  }

  // ALBUMS CRUD
  if (sub === "albums" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT a.*, (SELECT COUNT(*) FROM songs s WHERE s.album_id=a.id) AS song_count
         FROM albums a ORDER BY a.id DESC`
      )
      .all();
    return json({ items: rows.results });
  }

  if (sub === "albums" && method === "POST") {
    const f = await parseAlbumPayload(req, env);
    if (f instanceof Response) return f;
    let artistName = f.artist_name;
    if (f.artist_id) {
      const ar = await db.prepare("SELECT name FROM artists WHERE id=?").bind(f.artist_id).first<{ name: string }>();
      if (ar) artistName = ar.name;
    }
    const r = await db
      .prepare(
        "INSERT INTO albums(title,artist_id,artist_name,release_year,description,cover_key,cover_url) VALUES(?,?,?,?,?,?,?)"
      )
      .bind(f.title, f.artist_id, artistName, f.release_year, f.description, f.cover_key, f.cover_url)
      .run();
    await logAudit(db, me, "album.create", "album", r.meta.last_row_id, `Thêm album: ${f.title}`);
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }

  const albumMatch = sub.match(/^albums\/(\d+)$/);
  if (albumMatch && (method === "PATCH" || method === "DELETE")) {
    const id = Number(albumMatch[1]);
    const existing = await db
      .prepare("SELECT id,title,cover_key FROM albums WHERE id=?")
      .bind(id)
      .first<{ id: number; title: string; cover_key: string }>();
    if (!existing) return fail("Không tìm thấy album", 404);
    if (method === "DELETE") {
      await db.prepare("DELETE FROM albums WHERE id=?").bind(id).run();
      await logAudit(db, me, "album.delete", "album", id, `Xóa album: ${existing.title}`);
      return json({ ok: true });
    }
    const f = await parseAlbumPayload(req, env, existing.cover_key);
    if (f instanceof Response) return f;
    let artistName = f.artist_name;
    if (f.artist_id) {
      const ar = await db.prepare("SELECT name FROM artists WHERE id=?").bind(f.artist_id).first<{ name: string }>();
      if (ar) artistName = ar.name;
    }
    await db
      .prepare(
        "UPDATE albums SET title=?,artist_id=?,artist_name=?,release_year=?,description=?,cover_key=?,cover_url=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
      )
      .bind(f.title, f.artist_id, artistName, f.release_year, f.description, f.cover_key, f.cover_url, id)
      .run();
    await logAudit(db, me, "album.update", "album", id, `Cập nhật album: ${f.title}`);
    return json({ ok: true });
  }

  // GENRES CRUD
  if (sub === "genres" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT g.*, (SELECT COUNT(DISTINCT sg.song_id) FROM song_genres sg WHERE sg.genre_id=g.id) AS song_count
         FROM genres g ORDER BY g.name ASC`
      )
      .all();
    return json({ items: rows.results });
  }

  if (sub === "genres" && method === "POST") {
    const b = await parseJsonBody<{ name?: string; description?: string }>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const name = String(b.name ?? "").trim().slice(0, 80);
    const description = String(b.description ?? "").trim().slice(0, 400);
    if (!name) return fail("Cần nhập tên thể loại");
    const baseSlug = slugify(name);
    let slug = baseSlug;
    let i = 1;
    while (await db.prepare("SELECT 1 FROM genres WHERE slug=?").bind(slug).first()) {
      slug = `${baseSlug}-${++i}`;
    }
    try {
      const r = await db
        .prepare("INSERT INTO genres(name,slug,description) VALUES(?,?,?)")
        .bind(name, slug, description)
        .run();
      await logAudit(db, me, "genre.create", "genre", r.meta.last_row_id, `Thêm thể loại: ${name}`);
      return json({ ok: true, id: r.meta.last_row_id }, 201);
    } catch {
      return fail("Thể loại đã tồn tại", 409);
    }
  }

  const genreMatch = sub.match(/^genres\/(\d+)$/);
  if (genreMatch && (method === "PATCH" || method === "DELETE")) {
    const id = Number(genreMatch[1]);
    const existing = await db.prepare("SELECT id,name FROM genres WHERE id=?").bind(id).first<{ id: number; name: string }>();
    if (!existing) return fail("Không tìm thấy thể loại", 404);
    if (method === "DELETE") {
      await db.prepare("DELETE FROM genres WHERE id=?").bind(id).run();
      await logAudit(db, me, "genre.delete", "genre", id, `Xóa thể loại: ${existing.name}`);
      return json({ ok: true });
    }
    const b = await parseJsonBody<{ name?: string; description?: string }>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const name = String(b.name ?? "").trim().slice(0, 80);
    const description = String(b.description ?? "").trim().slice(0, 400);
    if (!name) return fail("Tên thể loại không được trống");
    try {
      await db
        .prepare("UPDATE genres SET name=?, description=? WHERE id=?")
        .bind(name, description, id)
        .run();
      if (name !== existing.name) {
        await db.prepare("UPDATE songs SET genre=? WHERE genre=?").bind(name, existing.name).run();
      }
      await logAudit(db, me, "genre.update", "genre", id, `Cập nhật thể loại: ${name}`);
      return json({ ok: true });
    } catch {
      return fail("Tên thể loại đã tồn tại", 409);
    }
  }

  // CONTINUOUS CATALOG INGESTION
  if (sub === "ingestion/feeds" && method === "GET") {
    const rows = await db.prepare(
      `SELECT f.*,src.name AS source_name,
        (SELECT COUNT(*) FROM catalog_candidates c WHERE c.feed_id=f.id AND c.status='pending_review') AS pending_count
       FROM source_feeds f JOIN sources src ON src.id=f.source_id ORDER BY f.id DESC`
    ).all();
    return json({ items: rows.results });
  }

  if (sub === "ingestion/feeds" && method === "POST") {
    const b = await parseJsonBody<{source_id?:number;channel_name?:string;channel_id?:string;genre?:string;enabled?:boolean}>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const sourceId = Number(b.source_id) || 0;
    const channelName = String(b.channel_name ?? "").trim().slice(0,120);
    const channelId = String(b.channel_id ?? "").trim();
    const genre = String(b.genre ?? "Nhạc Việt Nam").trim().slice(0,80) || "Nhạc Việt Nam";
    if (!sourceId || !channelName || !/^[A-Za-z0-9_-]{10,40}$/.test(channelId)) {
      return fail("Cần chọn nguồn, tên kênh và Channel ID YouTube hợp lệ");
    }
    const source = await db.prepare("SELECT id FROM sources WHERE id=?").bind(sourceId).first();
    if (!source) return fail("Nguồn nhạc không tồn tại",404);
    const feedUrl = "https://www.youtube.com/feeds/videos.xml?channel_id=" + channelId;
    try {
      const result = await db.prepare(
        "INSERT INTO source_feeds(source_id,channel_name,channel_id,feed_url,genre,enabled) VALUES(?,?,?,?,?,?)"
      ).bind(sourceId,channelName,channelId,feedUrl,genre,b.enabled ? 1 : 0).run();
      await logAudit(db,me,"ingestion.feed.create","source_feed",result.meta.last_row_id,"Thêm kênh theo dõi: "+channelName);
      return json({ok:true,id:result.meta.last_row_id,feed_url:feedUrl},201);
    } catch {
      return fail("Kênh này đã được đăng ký hoặc dữ liệu bị trùng",409);
    }
  }

  const feedMatch = sub.match(/^ingestion\/feeds\/(\d+)$/);
  if (feedMatch && method === "PATCH") {
    const id = Number(feedMatch[1]);
    const b = await parseJsonBody<{enabled?:boolean;genre?:string}>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const existing = await db.prepare("SELECT id FROM source_feeds WHERE id=?").bind(id).first();
    if (!existing) return fail("Không tìm thấy kênh theo dõi",404);
    if (typeof b.enabled === "boolean") {
      await db.prepare("UPDATE source_feeds SET enabled=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(b.enabled ? 1 : 0,id).run();
    }
    if (typeof b.genre === "string") {
      await db.prepare("UPDATE source_feeds SET genre=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(b.genre.trim().slice(0,80) || "Nhạc Việt Nam",id).run();
    }
    await logAudit(db,me,"ingestion.feed.update","source_feed",id,"Cập nhật kênh theo dõi #"+id);
    return json({ok:true});
  }

  if (sub === "ingestion/candidates" && method === "GET") {
    const status = String(url.searchParams.get("status") ?? "pending_review");
    const allowed = ["pending_review","imported","rejected","all"];
    const filter = allowed.includes(status) && status !== "all" ? "WHERE c.status=?" : "";
    const rows = await db.prepare(
      `SELECT c.*,src.name AS source_name FROM catalog_candidates c
       JOIN sources src ON src.id=c.source_id ${filter}
       ORDER BY c.discovered_at DESC LIMIT 200`
    ).bind(...(filter ? [status] : [])).all();
    const counts = await db.prepare(
      "SELECT status,COUNT(*) AS count FROM catalog_candidates GROUP BY status"
    ).all();
    return json({items:rows.results,counts:counts.results});
  }

  const candidateMatch = sub.match(/^ingestion\/candidates\/(\d+)$/);
  if (candidateMatch && method === "POST") {
    const id = Number(candidateMatch[1]);
    const b = await parseJsonBody<{action?:string;genre?:string;confirm_embed?:boolean}>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const candidate = await db.prepare(
      "SELECT * FROM catalog_candidates WHERE id=?"
    ).bind(id).first<{
      id:number;external_id:string;source_id:number;title:string;artist:string;
      channel_name:string;genre:string;source_url:string;status:string;embed_status:string;
    }>();
    if (!candidate) return fail("Không tìm thấy bài hát được phát hiện",404);
    if (candidate.status !== "pending_review") return fail("Bài hát này đã được xử lý",409);

    if (b.action === "reject") {
      await db.prepare("UPDATE catalog_candidates SET status='rejected',reviewed_at=CURRENT_TIMESTAMP WHERE id=?").bind(id).run();
      await logAudit(db,me,"ingestion.candidate.reject","catalog_candidate",id,"Từ chối ứng viên: "+candidate.title);
      return json({ok:true,status:"rejected"});
    }
    const publishNow = b.action === "import_publish";
    if (b.action !== "import" && !publishNow) return fail("Thao tác không hợp lệ");
    if (candidate.embed_status !== "verified" && b.confirm_embed !== true) {
      return fail("Video chưa được xác minh khả năng nhúng. Hãy mở video và xác nhận video cho phép nhúng trước khi nhập.");
    }

    const youtubeId = candidate.external_id;
    if (!/^[A-Za-z0-9_-]{11}$/.test(youtubeId) || candidate.source_url !== "https://www.youtube.com/watch?v="+youtubeId) {
      return fail("Liên kết ứng viên không hợp lệ");
    }
    const genre = String(b.genre ?? candidate.genre ?? "Nhạc Việt Nam").trim().slice(0,80) || "Nhạc Việt Nam";
    await ensureGenre(db,genre);
    const artistId = await ensureArtistId(db,candidate.artist || candidate.channel_name);
    const existingSong = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind(youtubeId).first<{id:number}>();
    let songId = existingSong?.id ?? 0;
    const rightsStatus = publishNow ? "verified" : "pending";
    const aiStatus = publishNow ? "human_verified" : "needs_review";
    const published = publishNow ? 1 : 0;
    if (!songId) {
      const inserted = await db.prepare(
        `INSERT OR IGNORE INTO songs
         (title,artist,search,genre,source_url,license,license_url,attribution,ai_declaration,
          r2_key,checksum,mime,size,rights_status,ai_status,published,artist_id,source_id,duration,
          description,cover_key,play_count,source_type,youtube_id)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        candidate.title,candidate.artist || candidate.channel_name,
        fold(candidate.title+" "+(candidate.artist || candidate.channel_name)+" "+genre),genre,
        candidate.source_url,publishNow ? "YouTube Official Embed" : "YouTube Embed — chờ xác minh quyền","https://www.youtube.com/t/terms",
        "Video được nhúng từ kênh "+candidate.channel_name+". Phát qua trình phát YouTube, không lưu trữ bản ghi trên Music Hub.",
        publishNow ? "Nguồn video do nghệ sĩ/kênh phát hành đăng tải; không tải xuống hoặc phân phối lại tệp media." : "Ứng viên được phát hiện tự động; trạng thái AI và quyền sử dụng chưa được xác minh.",
        "yt_"+youtubeId,"yt_"+youtubeId,"video/youtube",0,rightsStatus,aiStatus,published,
        artistId,candidate.source_id,0,"Video âm nhạc được phát trực tiếp bằng trình phát nhúng YouTube.",
        "",0,"youtube",youtubeId
      ).run();
      const saved = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind(youtubeId).first<{id:number}>();
      songId = saved?.id ?? inserted.meta.last_row_id;
    } else if (publishNow) {
      await db.prepare("UPDATE songs SET rights_status='verified',ai_status='human_verified',published=1,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(me.id,songId).run();
    }
    if (!songId) return fail("Không thể tạo bản ghi bài hát",500);
    const genreRow = await db.prepare("SELECT id FROM genres WHERE name=?").bind(genre).first<{id:number}>();
    if (genreRow) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(songId,genreRow.id).run();
    await db.prepare(
      "UPDATE catalog_candidates SET status='imported',song_id=?,embed_status=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(songId,publishNow ? "verified" : candidate.embed_status,id).run();
    await logAudit(db,me,publishNow ? "ingestion.candidate.publish" : "ingestion.candidate.import","song",songId,(publishNow ? "Xuất bản ứng viên: " : "Nhập ứng viên chờ duyệt: ")+candidate.title);
    return json({ok:true,song_id:songId,status:publishNow ? "published" : "pending_review"},201);
  }

  if (sub === "ingestion/run" && method === "POST") {
    const result = await runCatalogIngestion(db, env.YOUTUBE_API_KEY || "");
    await logAudit(db,me,"ingestion.run","catalog","",`Đồng bộ thủ công: ${result.feeds_checked} nguồn, ${result.candidates_added} ứng viên mới, ${result.errors} lỗi`);
    return json({ok:true,...result});
  }

  // SOURCES CRUD
  if (sub === "sources" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT src.*, (SELECT COUNT(*) FROM songs s WHERE s.source_id=src.id) AS song_count
         FROM sources src ORDER BY src.trusted DESC, src.name ASC`
      )
      .all();
    return json({ items: rows.results });
  }

  if (sub === "sources" && method === "POST") {
    const b = await parseJsonBody<{
      name?: string;
      website_url?: string;
      default_license?: string;
      default_license_url?: string;
      verification_notes?: string;
      trusted?: boolean;
    }>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const name = String(b.name ?? "").trim().slice(0, 120);
    if (!name) return fail("Cần nhập tên nguồn nhạc");
    const website = safeExternalUrl(String(b.website_url ?? ""));
    const defLic = String(b.default_license ?? "").trim().slice(0, 160);
    const defLicUrl = safeExternalUrl(String(b.default_license_url ?? ""));
    const notes = String(b.verification_notes ?? "").trim().slice(0, 800);
    const trusted = b.trusted ? 1 : 0;
    try {
      const r = await db
        .prepare(
          "INSERT INTO sources(name,website_url,default_license,default_license_url,verification_notes,trusted) VALUES(?,?,?,?,?,?)"
        )
        .bind(name, website, defLic, defLicUrl, notes, trusted)
        .run();
      await logAudit(db, me, "source.create", "source", r.meta.last_row_id, `Thêm nguồn nhạc: ${name}`);
      return json({ ok: true, id: r.meta.last_row_id }, 201);
    } catch {
      return fail("Nguồn nhạc đã tồn tại", 409);
    }
  }

  const srcMatch = sub.match(/^sources\/(\d+)$/);
  if (srcMatch && (method === "PATCH" || method === "DELETE")) {
    const id = Number(srcMatch[1]);
    const existing = await db.prepare("SELECT id,name FROM sources WHERE id=?").bind(id).first<{ id: number; name: string }>();
    if (!existing) return fail("Không tìm thấy nguồn nhạc", 404);
    if (method === "DELETE") {
      await db.prepare("DELETE FROM sources WHERE id=?").bind(id).run();
      await logAudit(db, me, "source.delete", "source", id, `Xóa nguồn nhạc: ${existing.name}`);
      return json({ ok: true });
    }
    const b = await parseJsonBody<{
      name?: string;
      website_url?: string;
      default_license?: string;
      default_license_url?: string;
      verification_notes?: string;
      trusted?: boolean;
    }>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const name = String(b.name ?? "").trim().slice(0, 120);
    if (!name) return fail("Tên nguồn nhạc không được trống");
    try {
      await db
        .prepare(
          "UPDATE sources SET name=?,website_url=?,default_license=?,default_license_url=?,verification_notes=?,trusted=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
        )
        .bind(
          name,
          safeExternalUrl(String(b.website_url ?? "")),
          String(b.default_license ?? "").trim().slice(0, 160),
          safeExternalUrl(String(b.default_license_url ?? "")),
          String(b.verification_notes ?? "").trim().slice(0, 800),
          b.trusted ? 1 : 0,
          id
        )
        .run();
      await logAudit(db, me, "source.update", "source", id, `Cập nhật nguồn nhạc: ${name}`);
      return json({ ok: true });
    } catch {
      return fail("Tên nguồn nhạc đã tồn tại", 409);
    }
  }

  // COPYRIGHT REPORTS
  if (sub === "reports" && method === "GET") {
    const status = (url.searchParams.get("status") ?? "").trim();
    const where = status && ALLOWED_REPORT_STATUS.has(status) ? "WHERE r.status = ?" : "";
    const params = where ? [status] : [];
    const rows = await db
      .prepare(
        `SELECT r.*, s.title AS song_title, s.artist AS song_artist, s.published AS song_published
         FROM copyright_reports r
         LEFT JOIN songs s ON s.id=r.song_id
         ${where}
         ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'reviewing' THEN 1 ELSE 2 END, r.id DESC
         LIMIT 200`
      )
      .bind(...params)
      .all();
    return json({ items: rows.results });
  }

  const repMatch = sub.match(/^reports\/(\d+)$/);
  if (repMatch && method === "PATCH") {
    const id = Number(repMatch[1]);
    const existing = await db
      .prepare("SELECT id,song_id,reason FROM copyright_reports WHERE id=?")
      .bind(id)
      .first<{ id: number; song_id: number | null; reason: string }>();
    if (!existing) return fail("Không tìm thấy báo cáo", 404);
    const b = await parseJsonBody<{ status?: string; resolution_notes?: string; unpublish_song?: boolean }>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const status = String(b.status ?? "").trim();
    const notes = String(b.resolution_notes ?? "").trim().slice(0, 1000);
    if (!ALLOWED_REPORT_STATUS.has(status)) return fail("Trạng thái báo cáo không hợp lệ");

    await db
      .prepare(
        "UPDATE copyright_reports SET status=?, resolution_notes=?, resolved_by=?, resolved_at=CURRENT_TIMESTAMP WHERE id=?"
      )
      .bind(status, notes, me.id, id)
      .run();

    if (b.unpublish_song && existing.song_id) {
      await db
        .prepare(
          "UPDATE songs SET published=0, rights_status='rejected', ai_notes=?, reviewed_by=?, reviewed_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=?"
        )
        .bind(notes || `Gỡ tạm theo báo cáo bản quyền #${id}`, me.id, existing.song_id)
        .run();
    }

    await logAudit(
      db,
      me,
      "report.update",
      "report",
      id,
      `Cập nhật báo cáo bản quyền #${id} → ${status}${b.unpublish_song ? " (đã gỡ bài hát)" : ""}`,
      notes
    );
    return json({ ok: true });
  }

  // USERS MANAGEMENT
  if (sub === "users" && method === "GET") {
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const role = (url.searchParams.get("role") ?? "").trim();
    const status = (url.searchParams.get("status") ?? "").trim();
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 25));
    const page = Math.max(0, Number(url.searchParams.get("page")) || 0);

    const clauses: string[] = ["1=1"];
    const params: unknown[] = [];
    if (q) {
      clauses.push("(LOWER(u.email) LIKE ? OR LOWER(u.display_name) LIKE ?)");
      params.push(`%${q}%`, `%${q}%`);
    }
    if (role === "admin" || role === "user") {
      clauses.push("u.role = ?");
      params.push(role);
    }
    if (status === "active" || status === "suspended") {
      clauses.push("u.status = ?");
      params.push(status);
    }
    const where = "WHERE " + clauses.join(" AND ");
    const [total, rows] = await Promise.all([
      db.prepare(`SELECT COUNT(*) AS n FROM users u ${where}`).bind(...params).first<number>("n"),
      db
        .prepare(
          `SELECT u.id,u.email,u.display_name,u.role,u.status,u.created_at,
            (SELECT COUNT(*) FROM playlists p WHERE p.user_id=u.id) AS playlist_count,
            (SELECT COUNT(*) FROM favorites f WHERE f.user_id=u.id) AS favorite_count
           FROM users u ${where}
           ORDER BY u.role DESC, u.id DESC
           LIMIT ? OFFSET ?`
        )
        .bind(...params, limit, page * limit)
        .all(),
    ]);
    return json({ items: rows.results, total: total ?? 0, page, limit });
  }

  const userMatch = sub.match(/^users\/(\d+)$/);
  if (userMatch && method === "PATCH") {
    const id = Number(userMatch[1]);
    const target = await db
      .prepare("SELECT id,email,role,status FROM users WHERE id=?")
      .bind(id)
      .first<{ id: number; email: string; role: string; status: string }>();
    if (!target) return fail("Không tìm thấy người dùng", 404);
    const b = await parseJsonBody<{ role?: string; status?: string; display_name?: string }>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const role = b.role === "admin" || b.role === "user" ? b.role : target.role;
    const status = b.status === "active" || b.status === "suspended" ? b.status : target.status;
    if (id === me.id && role !== "admin") return fail("Không thể tự gỡ quyền quản trị của chính mình");
    if (id === me.id && status !== "active") return fail("Không thể tự khóa tài khoản của chính mình");
    if (target.role === "admin" && role !== "admin") {
      const adminCount = (await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").first<number>("n")) ?? 0;
      if (adminCount <= 1) return fail("Phải giữ lại ít nhất 1 quản trị viên trong hệ thống");
    }
    const name = b.display_name !== undefined ? String(b.display_name).trim().slice(0, 80) : null;
    await db
      .prepare(
        "UPDATE users SET role=?, status=?, display_name=COALESCE(?, display_name), updated_at=CURRENT_TIMESTAMP WHERE id=?"
      )
      .bind(role, status, name, id)
      .run();
    if (status === "suspended") {
      await db.prepare("DELETE FROM sessions WHERE user_id=?").bind(id).run();
    }
    await logAudit(db, me, "user.update", "user", id, `Cập nhật tài khoản ${target.email}: vai trò=${role}, trạng thái=${status}`);
    return json({ ok: true });
  }

  // SETTINGS
  if (sub === "settings" && method === "GET") {
    const rows = await db
      .prepare("SELECT key,value,description,updated_at FROM settings ORDER BY key ASC")
      .all();
    return json({ items: rows.results, map: await getAllSettings(db) });
  }

  if (sub === "settings" && method === "PATCH") {
    const b = await parseJsonBody<Record<string, unknown>>(req);
    if (!b) return fail("Dữ liệu không hợp lệ");
    const updatedKeys: string[] = [];
    for (const [k, raw] of Object.entries(b)) {
      if (!EDITABLE_SETTINGS.has(k)) continue;
      let val = String(raw ?? "").trim().slice(0, 400);
      if (k === "allow_registration") val = val === "1" || val === "true" ? "1" : "0";
      if (k === "max_upload_mb") val = String(Math.max(1, Math.min(15, Math.round(Number(val) || 15))));
      if (k === "default_page_size") val = String(Math.max(6, Math.min(50, Math.round(Number(val) || 20))));
      if (k === "contact_email" && val && !/^\S+@\S+\.\S+$/.test(val)) {
        return fail("Email liên hệ chưa đúng định dạng");
      }
      if ((k === "ios_store_url" || k === "android_store_url") && val && !isHttpsUrl(val)) {
        return fail("Liên kết cửa hàng ứng dụng phải bắt đầu bằng https://");
      }
      await db
        .prepare(
          "INSERT INTO settings(key,value,updated_by,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP"
        )
        .bind(k, val, me.id)
        .run();
      updatedKeys.push(k);
    }
    if (updatedKeys.length) {
      await logAudit(db, me, "settings.update", "settings", "global", `Cập nhật cấu hình: ${updatedKeys.join(", ")}`);
    }
    return json({ ok: true, updated: updatedKeys });
  }

  // SITE LOGO UPLOAD / RESET (auto background removal runs client-side, server strictly validates PNG magic bytes)
  if (sub === "logo" && method === "POST") {
    if (!env.R2) return fail("Kho lưu trữ tệp chưa sẵn sàng", 500);
    const ct = req.headers.get("Content-Type") || "";
    if (!ct.includes("multipart/form-data")) return fail("Dữ liệu tải lên không hợp lệ");
    const form = await req.formData();
    const file = form.get("logo");
    if (!(file instanceof File)) return fail("Vui lòng chọn tệp logo PNG");
    if (file.type && file.type !== "image/png") return fail("Logo đã tách nền phải ở định dạng PNG");
    if (file.size < 100 || file.size > 2 * 1024 * 1024) {
      return fail("Dung lượng logo phải từ 100 byte đến 2 MB");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const isPng =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
    if (!isPng) return fail("Tệp logo không phải ảnh PNG hợp lệ");

    const prevKey = (await getSetting(db, "site_logo_key", "")).trim();
    const version = String(Date.now());
    const newKey = `site_logo_${version}`;
    await env.R2.put(newKey, bytes);

    await db
      .prepare(
        "INSERT INTO settings(key,value,description,updated_by,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP"
      )
      .bind("site_logo_key", newKey, "Khóa lưu trữ logo nền tảng đã tách nền", me.id)
      .run();
    await db
      .prepare(
        "INSERT INTO settings(key,value,description,updated_by,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP"
      )
      .bind("site_logo_updated_at", version, "Phiên bản cập nhật logo nền tảng", me.id)
      .run();

    if (prevKey && prevKey !== newKey && /^site_logo_[0-9]+$/.test(prevKey)) {
      await env.R2.delete(prevKey).catch(() => {});
    }
    await logAudit(db, me, "settings.logo.update", "settings", "logo", "Cập nhật logo nền tảng (tự tách nền)");
    return json({ ok: true, logo_url: `/api/logo?v=${version}`, is_custom_logo: true });
  }

  if (sub === "logo" && method === "DELETE") {
    const prevKey = (await getSetting(db, "site_logo_key", "")).trim();
    if (prevKey && /^site_logo_[0-9]+$/.test(prevKey) && env.R2) {
      await env.R2.delete(prevKey).catch(() => {});
    }
    await db.prepare("DELETE FROM settings WHERE key IN ('site_logo_key', 'site_logo_updated_at')").run();
    await logAudit(db, me, "settings.logo.reset", "settings", "logo", "Khôi phục logo mặc định Music Hub");
    return json({ ok: true, logo_url: "/assets/logo-music-hub.png?v=39", is_custom_logo: false });
  }

  // AUDIT LOGS
  if (sub === "audit" && method === "GET") {
    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const entity = (url.searchParams.get("entity") ?? "").trim();
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 30));
    const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
    const clauses: string[] = ["1=1"];
    const params: unknown[] = [];
    if (q) {
      clauses.push("(LOWER(summary) LIKE ? OR LOWER(actor_email) LIKE ? OR LOWER(action) LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (entity) {
      clauses.push("entity_type = ?");
      params.push(entity);
    }
    const where = "WHERE " + clauses.join(" AND ");
    const [total, rows] = await Promise.all([
      db.prepare(`SELECT COUNT(*) AS n FROM audit_logs ${where}`).bind(...params).first<number>("n"),
      db
        .prepare(`SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .bind(...params, limit, page * limit)
        .all(),
    ]);
    return json({ items: rows.results, total: total ?? 0, page, limit });
  }

  return fail("Không tìm thấy đường dẫn quản trị", 404);
}

async function parseArtistPayload(req: Request, _env: Env, currentAvatarKey = "") {
  const ct = req.headers.get("Content-Type") || "";
  const fields: Record<string, string> = {};
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    for (const [key, value] of form.entries()) if (typeof value === "string") fields[key] = value.trim();
  } else {
    const body = await parseJsonBody<Record<string, unknown>>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");
    for (const [key, value] of Object.entries(body)) fields[key] = String(value ?? "").trim();
  }
  const name = (fields.name ?? "").slice(0, 120);
  if (!name) return fail("Cần nhập tên nghệ sĩ");
  if (fields.avatar_url && !isHttpsUrl(fields.avatar_url)) return fail("URL ảnh đại diện phải bắt đầu bằng https://");
  return { name, bio: (fields.bio ?? "").slice(0, 1500), country: (fields.country ?? "").slice(0, 80), website_url: safeExternalUrl(fields.website_url ?? ""), avatar_key: fields.remove_avatar === "1" ? "" : currentAvatarKey, avatar_url: safeExternalUrl(fields.avatar_url ?? ""), featured: fields.featured === "1" || fields.featured === "true" ? 1 : 0 };
}

async function parseAlbumPayload(req: Request, _env: Env, currentCoverKey = "") {
  const ct = req.headers.get("Content-Type") || "";
  const fields: Record<string, string> = {};
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    for (const [key, value] of form.entries()) if (typeof value === "string") fields[key] = value.trim();
  } else {
    const body = await parseJsonBody<Record<string, unknown>>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");
    for (const [key, value] of Object.entries(body)) fields[key] = String(value ?? "").trim();
  }
  const title = (fields.title ?? "").slice(0, 160);
  if (!title) return fail("Cần nhập tên album");
  if (fields.cover_url && !isHttpsUrl(fields.cover_url)) return fail("URL ảnh bìa album phải bắt đầu bằng https://");
  const rawYear = Number(fields.release_year);
  const releaseYear = Number.isInteger(rawYear) && rawYear >= 1900 && rawYear <= 2100 ? rawYear : null;
  return { title, artist_id: Number(fields.artist_id) || null, artist_name: (fields.artist_name ?? "").slice(0, 120), release_year: releaseYear, description: (fields.description ?? "").slice(0, 1000), cover_key: fields.remove_cover === "1" ? "" : currentCoverKey, cover_url: safeExternalUrl(fields.cover_url ?? "") };
}
