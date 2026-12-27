import { ensureCatalogIngestionSchema } from "../lib/catalog-ingestion.ts";
import {
  SONG_COLS,
  checkRateLimit,
  fail,
  fold,
  getAllSettings,
  isHttpsUrl,
  json,
  mimeFromImageKey,
  parseJsonBody,
} from "../lib/helpers.ts";

const OFFICIAL_YOUTUBE_SOURCE = "YouTube – Kênh nghệ sĩ/kênh phát hành chính thức";
const CATALOG_GENRES = [
  ["V-Pop", "Nhạc Việt Nam hiện đại"], ["Nhạc Tết", "Nhạc xuân, ca khúc Tết và mùa đoàn viên"],
  ["Ballad", "Nhạc tình cảm, giai điệu nhẹ nhàng"], ["Nhạc trẻ", "Pop, R&B và các ca khúc trẻ"],
  ["Hot trend", "Ca khúc đang được quan tâm, cập nhật theo thời điểm"], ["Acoustic", "Phiên bản mộc, trình diễn tối giản"],
  ["Guitar", "Ca khúc và bản phối nổi bật với guitar"], ["Piano", "Piano solo và phiên bản phối piano"],
  ["Bolero", "Nhạc trữ tình, bolero"], ["Nhạc quê hương", "Ca khúc về quê hương và đất nước"],
  ["Nhạc xuân", "Ca khúc mùa xuân và không khí năm mới"], ["Nhạc trữ tình", "Nhạc trữ tình Việt Nam"],
  ["Dân ca", "Dân ca và âm nhạc truyền thống"], ["Nhạc cách mạng", "Ca khúc cách mạng và truyền thống"],
  ["Nhạc thiếu nhi", "Âm nhạc dành cho thiếu nhi"], ["Remix", "Các phiên bản remix được phát hành hợp lệ"],
  ["Indie Việt", "Âm nhạc độc lập Việt Nam"], ["Rock Việt", "Rock Việt Nam"],
  ["R&B Việt", "R&B và Soul Việt Nam"], ["EDM Việt", "Nhạc điện tử Việt Nam"],
  ["Nhạc phim", "Nhạc phim và nhạc chủ đề"], ["Nhạc không lời", "Nhạc hòa tấu và không lời"],
  ["Lofi", "Các phiên bản lofi được phát hành hợp lệ"],
] as const;
const OFFICIAL_YOUTUBE_CATALOG = [
  { title: "Đừng Làm Trái Tim Anh Đau", artist: "Sơn Tùng M-TP", slug: "son-tung-mtp", channel: "Sơn Tùng M-TP Official", youtubeId: "abPmZCZZrFA", genres: ["V-Pop", "Nhạc trẻ", "Hot trend"] },
  { title: "See Tình", artist: "Hoàng Thùy Linh", slug: "hoang-thuy-linh", channel: "Hoàng Thùy Linh", youtubeId: "gJHSDZfJrRY", genres: ["V-Pop", "Nhạc trẻ", "Hot trend"] },
  { title: "Exit Sign", artist: "HIEUTHUHAI", slug: "hieuthuhai", channel: "HIEUTHUHAI", youtubeId: "sJt_i0hOugA", genres: ["V-Pop", "Nhạc trẻ", "Hot trend"] },
  { title: "Từ Đầu", artist: "Chillies", slug: "chillies", channel: "Chillies", youtubeId: "0lqvSEdZ3oU", genres: ["V-Pop", "Ballad", "Acoustic"] },
  { title: "Mình Ơi (Our Story Version)", artist: "Ninh Dương Story", slug: "ninh-duong-story", channel: "Ninh Dương Story", youtubeId: "ywE35AaXKqI", genres: ["V-Pop", "Ballad"] },
  { title: "Tết Ta Về", artist: "Đông Nhi", slug: "dong-nhi", channel: "ĐÔNG NHI", youtubeId: "HEblLwDSBSE", genres: ["Nhạc Tết", "Nhạc trẻ", "Hot trend"] },
  { title: "Lạc Trôi (Piano Version)", artist: "Sơn Tùng M-TP", slug: "son-tung-mtp", channel: "Sơn Tùng M-TP Official", youtubeId: "GhPS0eBqQCk", genres: ["Piano", "V-Pop"] },
  { title: "Bước Qua Nhau", artist: "Vũ.", slug: "vu", channel: "Vũ Official", youtubeId: "ixdSsW5n2rI", genres: ["Ballad", "Acoustic", "Nhạc trẻ"] },
  { title: "Em Gái Mưa", artist: "Hương Tràm", slug: "huong-tram", channel: "Hương Tràm Official", youtubeId: "Y29OrOVJUKs", genres: ["Ballad", "V-Pop"] },
  { title: "Việt Nam Trong Tôi Là (Acoustic Version)", artist: "Yến Lê", slug: "yen-le", channel: "Yến Lê Official", youtubeId: "AtiaMszdb3I", genres: ["Acoustic", "Guitar", "Nhạc quê hương"] },
  { title: "Phố Thị (Acoustic Version)", artist: "Phạm Anh Duy", slug: "pham-anh-duy", channel: "Phạm Anh Duy", youtubeId: "H86eKu6ZmcI", genres: ["Acoustic", "Guitar", "Ballad"] },
];
async function ensureMusicCatalogSchema(db: D1Database): Promise<void> {
  await db.prepare("CREATE TABLE IF NOT EXISTS song_genres(song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,genre_id INTEGER NOT NULL REFERENCES genres(id) ON DELETE CASCADE,PRIMARY KEY(song_id,genre_id))").run();
  const key = "song_genres_primary_backfill_v1";
  const done = await db.prepare("SELECT value FROM settings WHERE key=?").bind(key).first<{value:string}>();
  if (done?.value !== "1") {
    await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) SELECT s.id,g.id FROM songs s JOIN genres g ON g.name=s.genre WHERE COALESCE(s.genre,'')<>''").run();
    await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)").bind(key,"1","Backfill thể loại chính sang quan hệ nhiều thể loại.").run();
  }
}
async function ensureOfficialYouTubeCatalog(db: D1Database): Promise<void> {
  await ensureMusicCatalogSchema(db);
  const repairKey = "music_hub_utf8_repair_v1";
  const repaired = await db.prepare("SELECT value FROM settings WHERE key=?").bind(repairKey).first<{value:string}>();
  if (repaired?.value !== "1") {
    const fixes = [
      { id: "abPmZCZZrFA", title: "Đừng Làm Trái Tim Anh Đau", artist: "Sơn Tùng M-TP", channel: "Sơn Tùng M-TP Official" },
      { id: "gJHSDZfJrRY", title: "See Tình", artist: "Hoàng Thùy Linh", channel: "Hoàng Thùy Linh" },
      { id: "sJt_i0hOugA", title: "Exit Sign", artist: "HIEUTHUHAI", channel: "HIEUTHUHAI" },
      { id: "0lqvSEdZ3oU", title: "Từ Đầu", artist: "Chillies", channel: "Chillies" },
      { id: "ywE35AaXKqI", title: "Mình Ơi (Our Story Version)", artist: "Ninh Dương Story", channel: "Ninh Dương Story" },
    ];
    for (const item of fixes) {
      await db.prepare("UPDATE songs SET title=?,artist=?,search=?,attribution=?,description=? WHERE youtube_id=?")
        .bind(item.title,item.artist,fold(item.title+" "+item.artist),"Video được nhúng từ kênh: "+item.channel+". Nội dung được phát bằng trình phát YouTube chính thức.","Video âm nhạc được phát trực tiếp từ YouTube; Music Hub không tải xuống hoặc lưu trữ bản ghi.",item.id).run();
    }
    const artistFixes = [
      ["Sơn Tùng M-TP","son-tung-mtp",1],["Hoàng Thùy Linh","hoang-thuy-linh",2],
      ["HIEUTHUHAI","hieuthuhai",3],["Chillies","chillies",4],["Ninh Dương Story","ninh-duong-story",5]
    ] as const;
    for (const [name,slug,id] of artistFixes) {
      await db.prepare("UPDATE artists SET name=?,slug=?,country='Việt Nam' WHERE id=?").bind(name,slug,id).run();
    }
    await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
      .bind(repairKey,"1","Chuẩn hóa UTF-8 cho dữ liệu danh mục khởi tạo đã biết.").run();
  }
  const catalogSeed = await db.prepare("SELECT value FROM settings WHERE key=?").bind("official_youtube_catalog_v2").first<{value:string}>();
  if (catalogSeed?.value === "1") return;
  for (const [name,description] of CATALOG_GENRES) {
    const slug = name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").replace(/Đ/g,"d").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
    await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)").bind(name,slug,description).run();
  }
  await db.prepare("INSERT OR IGNORE INTO sources(name,website_url,default_license,default_license_url,verification_notes,trusted) VALUES(?,?,?,?,?,1)")
    .bind(OFFICIAL_YOUTUBE_SOURCE,"https://www.youtube.com/","Video được phát qua trình nhúng YouTube; không tải xuống hoặc phân phối lại tệp media.","https://www.youtube.com/t/terms","Ưu tiên Official Artist Channel/kênh nghệ sĩ hoặc đơn vị phát hành. Việc nhúng phụ thuộc cài đặt của chủ video; cần xử lý yêu cầu gỡ bỏ bản quyền.").run();
  const source = await db.prepare("SELECT id FROM sources WHERE name=?").bind(OFFICIAL_YOUTUBE_SOURCE).first<{id:number}>();
  if (!source) return;
  for (const track of OFFICIAL_YOUTUBE_CATALOG) {
    await db.prepare("INSERT OR IGNORE INTO artists(name,slug,country,featured) VALUES(?,?,?,1)").bind(track.artist,track.slug,"Việt Nam").run();
    const artist = await db.prepare("SELECT id FROM artists WHERE name=?").bind(track.artist).first<{id:number}>();
    const videoUrl = "https://www.youtube.com/watch?v="+track.youtubeId;
    const primaryGenre = track.genres[0] || "V-Pop";
    const search = fold([track.title,track.artist,...track.genres].join(" "));
    await db.prepare("INSERT OR IGNORE INTO songs(title,artist,search,genre,source_url,license,license_url,attribution,ai_declaration,r2_key,checksum,mime,size,rights_status,ai_status,published,artist_id,source_id,duration,description,cover_key,play_count,source_type,youtube_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(track.title,track.artist,search,primaryGenre,videoUrl,"YouTube Official Embed","https://www.youtube.com/t/terms",
        "Video được nhúng từ kênh đăng tải: "+track.channel+". Phát qua trình phát YouTube, không lưu trữ bản ghi trên Music Hub.",
        "Nguồn video do nghệ sĩ/kênh phát hành đăng tải; không tải xuống hoặc phân phối lại tệp media.",
        "yt_"+track.youtubeId,"yt_"+track.youtubeId,"video/youtube",0,"verified","human_verified",1,artist?.id ?? null,source.id,0,
        "Video được phát trực tiếp bằng trình phát nhúng YouTube.", "",0,"youtube",track.youtubeId).run();
    const song = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind(track.youtubeId).first<{id:number}>();
    if (song) for (const genreName of track.genres) {
      const genre = await db.prepare("SELECT id FROM genres WHERE name=?").bind(genreName).first<{id:number}>();
      if (genre) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(song.id,genre.id).run();
    }
  }
  await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind("official_youtube_catalog_v2","1","Danh mục YouTube chính thức phiên bản 2 đã được khởi tạo.").run();
}


const OFFICIAL_YOUTUBE_CATALOG_V3 = [
  { title: "Chúng Ta Của Tương Lai", artist: "Sơn Tùng M-TP", slug: "son-tung-mtp", channel: "Sơn Tùng M-TP Official", youtubeId: "zoEtcR5EW08", genres: ["V-Pop", "Ballad", "Nhạc trẻ"] },
  { title: "Vị Nhà", artist: "Đen", slug: "den", channel: "Đen Vâu Official", youtubeId: "Hqmbo0ROBQw", genres: ["Rap Việt", "Nhạc quê hương", "Nhạc trẻ"] },
  { title: "Nước Mắt Cá Sấu", artist: "HIEUTHUHAI", slug: "hieuthuhai", channel: "HIEUTHUHAI", youtubeId: "zaYS8tiD0Og", genres: ["Rap Việt", "V-Pop", "Hot trend"] },
  { title: "Gối Gấm", artist: "Phương Mỹ Chi", slug: "phuong-my-chi", channel: "Phương Mỹ Chi", youtubeId: "4SFEYNJyYaE", genres: ["V-Pop", "Nhạc quê hương", "Nhạc trẻ"] },
  { title: "Điệu Đà", artist: "Phương Mỹ Chi", slug: "phuong-my-chi", channel: "Phương Mỹ Chi", youtubeId: "jNSIPFaz8VE", genres: ["V-Pop", "Nhạc trẻ"] },
  { title: "TRÌNH", artist: "HIEUTHUHAI", slug: "hieuthuhai", channel: "HIEUTHUHAI", youtubeId: "7kO_ALcwNAw", genres: ["Rap Việt", "V-Pop", "Hot trend"] },
  { title: "Mang Tiền Về Cho Mẹ", artist: "Đen", slug: "den", channel: "Đen Vâu Official", youtubeId: "UVbv-PJXm14", genres: ["Rap Việt", "Nhạc quê hương"] },
  { title: "Vũ Trụ Có Anh", artist: "Phương Mỹ Chi", slug: "phuong-my-chi", channel: "Phương Mỹ Chi", youtubeId: "V1ah6tmNUz8", genres: ["V-Pop", "Nhạc trẻ"] },
  { title: "Không Thể Say", artist: "HIEUTHUHAI", slug: "hieuthuhai", channel: "HIEUTHUHAI", youtubeId: "i0nd3NPJ4MI", genres: ["Rap Việt", "V-Pop", "Hot trend"] },
];
async function ensureOfficialYouTubeCatalogV3(db: D1Database): Promise<void> {
  const key = "official_youtube_catalog_v3";
  const seeded = await db.prepare("SELECT value FROM settings WHERE key=?").bind(key).first<{value:string}>();
  if (seeded?.value === "1") return;

  for (const [name, description] of [
    ["Rap Việt", "Rap và hip-hop Việt Nam"],
  ]) {
    const slug = name.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)").bind(name, slug, description).run();
  }

  const source = await db.prepare("SELECT id FROM sources WHERE name=?").bind(OFFICIAL_YOUTUBE_SOURCE).first<{id:number}>();
  if (!source) return;

  for (const track of OFFICIAL_YOUTUBE_CATALOG_V3) {
    await db.prepare("INSERT OR IGNORE INTO artists(name,slug,country,featured) VALUES(?,?,?,1)")
      .bind(track.artist, track.slug, "Việt Nam").run();
    const artist = await db.prepare("SELECT id FROM artists WHERE name=?").bind(track.artist).first<{id:number}>();
    const primaryGenre = track.genres[0] || "V-Pop";
    const videoUrl = "https://www.youtube.com/watch?v=" + track.youtubeId;
    const search = fold([track.title, track.artist, ...track.genres].join(" "));
    await db.prepare("INSERT OR IGNORE INTO songs(title,artist,search,genre,source_url,license,license_url,attribution,ai_declaration,r2_key,checksum,mime,size,rights_status,ai_status,published,artist_id,source_id,duration,description,cover_key,play_count,source_type,youtube_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(track.title, track.artist, search, primaryGenre, videoUrl, "YouTube Official Embed", "https://www.youtube.com/t/terms",
        "Video được nhúng từ kênh nghệ sĩ/kênh phát hành chính thức: " + track.channel + ". Phát bằng YouTube IFrame Player.",
        "Không tải xuống, tách luồng hoặc phân phối lại tệp media.",
        "yt_" + track.youtubeId, "yt_" + track.youtubeId, "video/youtube", 0, "verified", "human_verified", 1,
        artist?.id ?? null, source.id, 0, "Video âm nhạc được phát trực tiếp bằng trình phát nhúng YouTube.", "", 0, "youtube", track.youtubeId).run();

    const song = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind(track.youtubeId).first<{id:number}>();
    if (song) for (const genreName of track.genres) {
      const genre = await db.prepare("SELECT id FROM genres WHERE name=?").bind(genreName).first<{id:number}>();
      if (genre) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(song.id, genre.id).run();
    }
  }

  await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind(key, "1", "Danh mục bổ sung YouTube chính thức phiên bản 3 đã được khởi tạo theo cách cộng thêm.").run();
}

export async function handlePublicRoutes(
  req: Request,
  env: Env,
  path: string,
  method: string,
  url: URL,
  me: User | null
): Promise<Response | null> {
  const db = env.DB;
  await ensureMusicCatalogSchema(db);

  if (path === "config" && method === "GET") {
    const s = await getAllSettings(db);
    const adminCount = await db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'")
      .first<number>("n");
    return json({
      site_name: s.site_name || "Music Hub",
      site_tagline: s.site_tagline || "Nghe nhạc trực tuyến, không quảng cáo",
      site_notice: s.site_notice || "",
      allow_registration: s.allow_registration !== "0",
      max_upload_mb: Math.max(1, Math.min(15, Number(s.max_upload_mb) || 15)),
      default_page_size: Math.max(6, Math.min(50, Number(s.default_page_size) || 20)),
      contact_email: s.contact_email || "",
      ios_store_url: s.ios_store_url || "https://apps.apple.com/",
      android_store_url: s.android_store_url || "https://play.google.com/store",
      google_client_id: (env.GOOGLE_CLIENT_ID || "").trim(),
      footer_text:
        s.footer_text ||
        "Music Hub - Không gian nghe nhạc trực tuyến dành cho mọi thiết bị.",
      has_admin: (adminCount ?? 0) > 0,
    });
  }

  if (path === "home" && method === "GET") {
    await ensureCatalogIngestionSchema(db);
    await ensureOfficialYouTubeCatalog(db);
    await ensureOfficialYouTubeCatalogV3(db);
    const [stats, recentSongs, topSongs, artists, albums, genres, playlists] = await Promise.all([
      db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM songs WHERE published=1) AS songs,
            (SELECT COUNT(DISTINCT artist) FROM songs WHERE published=1) AS artists,
            (SELECT COUNT(*) FROM albums) AS albums,
            (SELECT COUNT(*) FROM playlists WHERE public=1) AS playlists,
            (SELECT COALESCE(SUM(play_count),0) FROM songs WHERE published=1) AS plays`
        )
        .first<{ songs: number; artists: number; albums: number; playlists: number; plays: number }>(),
      db
        .prepare(
          `SELECT ${SONG_COLS} FROM songs s LEFT JOIN albums a ON a.id=s.album_id WHERE s.published=1 ORDER BY s.id DESC LIMIT 24`
        )
        .all(),
      db
        .prepare(
          `SELECT ${SONG_COLS} FROM songs s LEFT JOIN albums a ON a.id=s.album_id WHERE s.published=1 ORDER BY s.play_count DESC, s.id DESC LIMIT 12`
        )
        .all(),
      db
        .prepare(
          `SELECT ar.id,ar.name,ar.slug,ar.country,ar.avatar_key,ar.avatar_url,ar.featured,
            (SELECT COUNT(*) FROM songs s WHERE s.published=1 AND (s.artist_id=ar.id OR s.artist=ar.name)) AS song_count
           FROM artists ar
           ORDER BY ar.featured DESC, song_count DESC, ar.name ASC
           LIMIT 8`
        )
        .all(),
      db
        .prepare(
          `SELECT a.id,a.title,a.artist_id,a.artist_name,a.release_year,a.cover_key,a.cover_url,
            (SELECT COUNT(*) FROM songs s WHERE s.album_id=a.id AND s.published=1) AS song_count
           FROM albums a
           ORDER BY a.release_year DESC, a.id DESC
           LIMIT 8`
        )
        .all(),
      db
        .prepare(
          `SELECT g.id,g.name,g.slug,g.description,
            (SELECT COUNT(DISTINCT sg.song_id) FROM song_genres sg JOIN songs s ON s.id=sg.song_id WHERE sg.genre_id=g.id AND s.published=1) AS song_count
           FROM genres g
           UNION ALL
           SELECT NULL AS id, s.genre AS name, lower(s.genre) AS slug, '' AS description, COUNT(*) AS song_count
           FROM songs s
           WHERE s.published=1 AND s.genre<>'' AND NOT EXISTS (SELECT 1 FROM genres g2 WHERE g2.name=s.genre)
           GROUP BY s.genre
           ORDER BY song_count DESC, name ASC
           LIMIT 24`
        )
        .all(),
      db
        .prepare(
          `SELECT p.id,p.name,p.description,p.created_at,
            CASE WHEN u.display_name<>'' THEN u.display_name ELSE 'Thành viên Music Hub' END AS owner_name,
            (SELECT COUNT(*) FROM playlist_items i JOIN songs s ON s.id=i.song_id WHERE i.playlist_id=p.id AND s.published=1) AS song_count
           FROM playlists p
           LEFT JOIN users u ON u.id=p.user_id
           WHERE p.public=1
           ORDER BY p.id DESC
           LIMIT 6`
        )
        .all(),
    ]);

    return json({
      stats: stats ?? { songs: 0, artists: 0, albums: 0, playlists: 0, plays: 0 },
      recent_songs: recentSongs.results,
      top_songs: topSongs.results,
      artists: artists.results,
      albums: albums.results,
      genres: genres.results,
      playlists: playlists.results,
    });
  }

  if (path === "songs" && method === "GET") {
    const g = (k: string) => (url.searchParams.get(k) ?? "").trim();
    const q = fold(g("q")).slice(0, 80);
    const artist = g("artist").slice(0, 120);
    const artistId = Number(g("artist_id")) || 0;
    const albumId = Number(g("album_id")) || 0;
    const genre = g("genre").slice(0, 80);
    const sort = g("sort");
    const limit = Math.max(1, Math.min(50, Number(g("limit")) || 20));
    const page = Math.max(0, Number(g("page")) || 0);

    let orderBy = "s.id DESC";
    if (sort === "oldest") orderBy = "s.id ASC";
    else if (sort === "title") orderBy = "LOWER(s.title) ASC, s.id DESC";
    else if (sort === "artist") orderBy = "LOWER(s.artist) ASC, LOWER(s.title) ASC";
    else if (sort === "popular") orderBy = "s.play_count DESC, s.id DESC";

    const where =
      "WHERE s.published=1 AND instr(s.search,?1)>0 AND (?2='' OR s.artist=?2) AND (?3=0 OR s.artist_id=?3) AND (?4=0 OR s.album_id=?4) AND (?5='' OR s.genre=?5 OR EXISTS (SELECT 1 FROM song_genres sg JOIN genres gx ON gx.id=sg.genre_id WHERE sg.song_id=s.id AND gx.name=?5))";

    const [totalRow, list] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS n FROM songs s ${where}`)
        .bind(q, artist, artistId, albumId, genre)
        .first<number>("n"),
      db
        .prepare(
          `SELECT ${SONG_COLS} FROM songs s LEFT JOIN albums a ON a.id=s.album_id ${where} ORDER BY ${orderBy} LIMIT ?6 OFFSET ?7`
        )
        .bind(q, artist, artistId, albumId, genre, limit, page * limit)
        .all(),
    ]);

    return json({
      items: list.results,
      total: totalRow ?? 0,
      page,
      limit,
    });
  }

  const songDetail = path.match(/^songs\/(\d+)$/);
  if (songDetail && method === "GET") {
    const id = Number(songDetail[1]);
    const song = await db
      .prepare(
        `SELECT ${SONG_COLS}, s.ai_declaration, s.rights_status, s.ai_status, s.reviewed_at,
          src.name AS source_name, src.website_url AS source_website, src.trusted AS source_trusted
         FROM songs s
         LEFT JOIN albums a ON a.id=s.album_id
         LEFT JOIN sources src ON src.id=s.source_id
         WHERE s.id=? AND s.published=1`
      )
      .bind(id)
      .first<Record<string, unknown>>();
    if (!song) return fail("Không tìm thấy bài hát", 404);

    const [related, fav] = await Promise.all([
      db
        .prepare(
          `SELECT ${SONG_COLS} FROM songs s LEFT JOIN albums a ON a.id=s.album_id
           WHERE s.published=1 AND s.id<>?1 AND (s.artist=?2 OR (s.genre<>'' AND s.genre=?3))
           ORDER BY s.play_count DESC, s.id DESC LIMIT 8`
        )
        .bind(id, String(song.artist ?? ""), String(song.genre ?? ""))
        .all(),
      me
        ? db
            .prepare("SELECT 1 FROM favorites WHERE user_id=? AND song_id=?")
            .bind(me.id, id)
            .first()
        : Promise.resolve(null),
    ]);

    return json({ song, related: related.results, is_favorite: Boolean(fav) });
  }

  if (path === "artists" && method === "GET") {
    const q = fold(url.searchParams.get("q") ?? "").slice(0, 80);
    const rows = (
      await db
        .prepare(
          `SELECT ar.id,ar.name,ar.slug,ar.bio,ar.country,ar.website_url,ar.avatar_key,ar.avatar_url,ar.featured,
            (SELECT COUNT(*) FROM songs s WHERE s.published=1 AND (s.artist_id=ar.id OR s.artist=ar.name)) AS song_count,
            (SELECT COUNT(*) FROM albums al WHERE al.artist_id=ar.id) AS album_count
           FROM artists ar
           ORDER BY ar.featured DESC, song_count DESC, ar.name ASC
           LIMIT 300`
        )
        .all<Record<string, unknown>>()
    ).results;

    const filtered = q
      ? rows.filter((r) => fold(`${r.name ?? ""} ${r.country ?? ""} ${r.bio ?? ""}`).includes(q))
      : rows;
    return json({ items: filtered });
  }

  const artistDetail = path.match(/^artists\/(\d+)$/);
  if (artistDetail && method === "GET") {
    const id = Number(artistDetail[1]);
    const artist = await db
      .prepare("SELECT id,name,slug,bio,country,website_url,avatar_key,avatar_url,featured FROM artists WHERE id=?")
      .bind(id)
      .first<{ id: number; name: string }>();
    if (!artist) return fail("Không tìm thấy nghệ sĩ", 404);
    const [songs, albums] = await Promise.all([
      db
        .prepare(
          `SELECT ${SONG_COLS} FROM songs s LEFT JOIN albums a ON a.id=s.album_id
           WHERE s.published=1 AND (s.artist_id=?1 OR s.artist=?2)
           ORDER BY s.play_count DESC, s.id DESC LIMIT 200`
        )
        .bind(id, artist.name)
        .all(),
      db
        .prepare(
          `SELECT a.id,a.title,a.artist_id,a.artist_name,a.release_year,a.description,a.cover_key,a.cover_url,
            (SELECT COUNT(*) FROM songs s WHERE s.album_id=a.id AND s.published=1) AS song_count
           FROM albums a WHERE a.artist_id=? ORDER BY a.release_year DESC, a.id DESC`
        )
        .bind(id)
        .all(),
    ]);
    return json({ artist, songs: songs.results, albums: albums.results });
  }

  if (path === "albums" && method === "GET") {
    const q = fold(url.searchParams.get("q") ?? "").slice(0, 80);
    const rows = (
      await db
        .prepare(
          `SELECT a.id,a.title,a.artist_id,a.artist_name,a.release_year,a.description,a.cover_key,a.cover_url,
            (SELECT COUNT(*) FROM songs s WHERE s.album_id=a.id AND s.published=1) AS song_count,
            (SELECT COALESCE(SUM(s.duration),0) FROM songs s WHERE s.album_id=a.id AND s.published=1) AS total_duration
           FROM albums a
           ORDER BY a.release_year DESC, a.id DESC
           LIMIT 300`
        )
        .all<Record<string, unknown>>()
    ).results;
    const filtered = q
      ? rows.filter((r) => fold(`${r.title ?? ""} ${r.artist_name ?? ""}`).includes(q))
      : rows;
    return json({ items: filtered });
  }

  const albumDetail = path.match(/^albums\/(\d+)$/);
  if (albumDetail && method === "GET") {
    const id = Number(albumDetail[1]);
    const album = await db
      .prepare("SELECT id,title,artist_id,artist_name,release_year,description,cover_key,cover_url FROM albums WHERE id=?")
      .bind(id)
      .first();
    if (!album) return fail("Không tìm thấy album", 404);
    const songs = await db
      .prepare(
        `SELECT ${SONG_COLS} FROM songs s LEFT JOIN albums a ON a.id=s.album_id
         WHERE s.published=1 AND s.album_id=? ORDER BY s.id ASC LIMIT 200`
      )
      .bind(id)
      .all();
    return json({ album, songs: songs.results });
  }

  if (path === "genres" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT g.id,g.name,g.slug,g.description,
          (SELECT COUNT(DISTINCT sg.song_id) FROM song_genres sg JOIN songs s ON s.id=sg.song_id WHERE sg.genre_id=g.id AND s.published=1) AS song_count
         FROM genres g
         UNION ALL
         SELECT NULL AS id, s.genre AS name, lower(s.genre) AS slug, '' AS description, COUNT(*) AS song_count
         FROM songs s
         WHERE s.published=1 AND s.genre<>'' AND NOT EXISTS (SELECT 1 FROM genres g2 WHERE g2.name=s.genre)
         GROUP BY s.genre
         ORDER BY song_count DESC, name ASC`
      )
      .all();
    return json({ items: rows.results });
  }

  if (path === "browse" && method === "GET") {
    const rows = await db
      .prepare(
        "SELECT 'artist' AS kind, artist AS name, COUNT(*) AS n FROM songs WHERE published=1 GROUP BY artist UNION ALL SELECT 'genre', genre, COUNT(*) FROM songs WHERE published=1 AND genre<>'' GROUP BY genre ORDER BY 1,2 LIMIT 500"
      )
      .all();
    return json(rows.results);
  }

  if (path === "playlists/public" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT p.id,p.name,p.description,p.created_at,
          CASE WHEN u.display_name<>'' THEN u.display_name ELSE 'Thành viên Music Hub' END AS owner_name,
          (SELECT COUNT(*) FROM playlist_items i JOIN songs s ON s.id=i.song_id WHERE i.playlist_id=p.id AND s.published=1) AS song_count
         FROM playlists p
         LEFT JOIN users u ON u.id=p.user_id
         WHERE p.public=1
         ORDER BY p.id DESC
         LIMIT 50`
      )
      .all();
    return json({ items: rows.results });
  }

  const playlistView = path.match(/^playlists\/(\d+)$/);
  if (playlistView && method === "GET") {
    const id = Number(playlistView[1]);
    const l = await db
      .prepare(
        `SELECT p.id,p.name,p.description,p.public,p.user_id,p.created_at,
          CASE WHEN u.display_name<>'' THEN u.display_name ELSE 'Thành viên Music Hub' END AS owner_name
         FROM playlists p LEFT JOIN users u ON u.id=p.user_id WHERE p.id=?`
      )
      .bind(id)
      .first<{
        id: number;
        name: string;
        description: string;
        public: number;
        user_id: number;
        created_at: string;
        owner_name: string;
      }>();
    if (!l || (!l.public && l.user_id !== me?.id)) return fail("Không tìm thấy playlist", 404);
    const songs = (
      await db
        .prepare(
          `SELECT ${SONG_COLS} FROM songs s
           JOIN playlist_items i ON i.song_id=s.id
           LEFT JOIN albums a ON a.id=s.album_id
           WHERE i.playlist_id=? AND s.published=1
           ORDER BY i.added ASC LIMIT 200`
        )
        .bind(id)
        .all()
    ).results;
    return json({
      id: l.id,
      name: l.name,
      description: l.description,
      public: l.public,
      owner_name: l.owner_name,
      created_at: l.created_at,
      mine: l.user_id === me?.id,
      songs,
    });
  }

  const audio = path.match(/^audio\/(\d+)$/);
  if (audio && (method === "GET" || method === "HEAD")) {
    const s = await db
      .prepare("SELECT r2_key,mime,size,published,source_type FROM songs WHERE id=?")
      .bind(Number(audio[1]))
      .first<{ r2_key: string; mime: string; size: number; published: number; source_type?: string }>();
    if (!s || (!s.published && me?.role !== "admin")) return fail("Không tìm thấy", 404);
    if (s.source_type === "youtube") return fail("Bài hát này phát bằng trình phát nhúng YouTube", 400);
    if (!env.R2) return fail("Bản ghi âm thanh cũ vẫn được giữ trong D1 nhưng không có kho lưu trữ để phát. Hãy cập nhật bài hát bằng liên kết YouTube chính thức.", 410);
    if (!s.size || s.size <= 0) return fail("File âm thanh không hợp lệ", 404);
    const range = req.headers.get("Range")?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), s.size - 1) : s.size - 1;
    if (start > end || start >= s.size) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${s.size}` } });
    }
    const o = await env.R2.get(s.r2_key, { range: { offset: start, length: end - start + 1 } });
    if (!o) return fail("Thiếu tệp âm thanh", 404);
    const h: Record<string, string> = {
      "Content-Type": s.mime,
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      "Cache-Control": s.published ? "public, max-age=3600" : "private, no-store",
    };
    if (range) h["Content-Range"] = `bytes ${start}-${end}/${s.size}`;
    return new Response(method === "HEAD" ? null : (o.body as BodyInit), {
      status: range ? 206 : 200,
      headers: h,
    });
  }

  const media = path.match(/^media\/(img_[a-f0-9]{32}_(?:jpg|png|webp|gif))$/);
  if (media && (method === "GET" || method === "HEAD")) {
    if (!env.R2) return fail("Ảnh cũ vẫn được giữ trong D1 nhưng kho lưu trữ không hoạt động. Hãy cập nhật ảnh bằng URL HTTPS.", 410);
    const key = media[1];
    const obj = await env.R2.get(key);
    if (!obj) return fail("Không tìm thấy ảnh", 404);
    return new Response(method === "HEAD" ? null : (obj.body as BodyInit), {
      status: 200,
      headers: {
        "Content-Type": mimeFromImageKey(key),
        "Content-Length": String(obj.size),
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }

  if (path === "reports" && method === "POST") {
    if (!(await checkRateLimit(db, req, "report", 6))) {
      return fail("Bạn đã gửi quá nhiều báo cáo. Vui lòng thử lại sau 10 phút.", 429);
    }
    const body = await parseJsonBody<{
      song_id?: number;
      reporter_email?: string;
      reason?: string;
      details?: string;
      evidence_url?: string;
    }>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");
    const reason = String(body.reason ?? "").trim().slice(0, 120);
    const details = String(body.details ?? "").trim().slice(0, 2000);
    const email = String(body.reporter_email ?? me?.email ?? "").trim().toLowerCase().slice(0, 160);
    const evidenceUrl = String(body.evidence_url ?? "").trim().slice(0, 500);
    const songId = Number(body.song_id) || null;

    if (!reason || details.length < 10) {
      return fail("Vui lòng chọn lý do và mô tả chi tiết (tối thiểu 10 ký tự)");
    }
    if (email && !/^\S+@\S+\.\S+$/.test(email)) {
      return fail("Email liên hệ chưa hợp lệ");
    }
    if (evidenceUrl && !isHttpsUrl(evidenceUrl)) {
      return fail("Liên kết bằng chứng phải bắt đầu bằng https://");
    }
    if (songId) {
      const exists = await db.prepare("SELECT 1 FROM songs WHERE id=?").bind(songId).first();
      if (!exists) return fail("Bài hát không tồn tại", 404);
    }

    await db
      .prepare(
        "INSERT INTO copyright_reports(song_id,reporter_id,reporter_email,reason,details,evidence_url) VALUES(?,?,?,?,?,?)"
      )
      .bind(songId, me?.id ?? null, email, reason, details, evidenceUrl)
      .run();
    return json({ ok: true }, 201);
  }

  return null;
}
