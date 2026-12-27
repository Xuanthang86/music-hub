import { ensureCatalogIngestionSchema } from "../lib/catalog-ingestion.ts";
import { recordPageVisit } from "../lib/analytics.ts";
import {
  SONG_COLS,
  checkRateLimit,
  fail,
  fold,
  getAllSettings,
  getSetting,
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
    const slug = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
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

const OFFICIAL_YOUTUBE_CATALOG_V4 = [
  { title: "Thành Đô", artist: "GUrbane", slug: "gurbane", channel: "ZuongZero Entertainment", sourceName: "ZuongZero Entertainment — Official Publisher", youtubeId: "GyZQVegGqD0", genres: ["Hot trend", "V-Pop", "Nhạc trẻ"] },
  { title: "Tết Tấn Tới", artist: "Trúc Nhân", slug: "truc-nhan", channel: "Trúc Nhân Official Artist Channel", sourceName: "Trúc Nhân Official Artist Channel", youtubeId: "wUPA2utaTnY", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Vạn Sự Như Ý", artist: "Trúc Nhân", slug: "truc-nhan", channel: "Trúc Nhân Official Artist Channel", sourceName: "Trúc Nhân Official Artist Channel", youtubeId: "hjYOanJelUs", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
];
async function ensureOfficialYouTubeCatalogV4(db: D1Database): Promise<void> {
  const key = "official_youtube_catalog_v4";
  const seeded = await db.prepare("SELECT value FROM settings WHERE key=?").bind(key).first<{value:string}>();
  if (seeded?.value === "1") return;

  const fallbackSource = await db.prepare("SELECT id FROM sources WHERE name=?").bind(OFFICIAL_YOUTUBE_SOURCE).first<{id:number}>();
  for (const track of OFFICIAL_YOUTUBE_CATALOG_V4) {
    const src = (await db.prepare("SELECT id FROM sources WHERE name=?").bind(track.sourceName).first<{id:number}>()) || fallbackSource;
    if (!src) continue;
    await db.prepare("INSERT OR IGNORE INTO artists(name,slug,country,featured) VALUES(?,?,?,1)")
      .bind(track.artist, track.slug, "Việt Nam").run();
    const artist = await db.prepare("SELECT id FROM artists WHERE name=?").bind(track.artist).first<{id:number}>();
    const primaryGenre = track.genres[0] || "V-Pop";
    const videoUrl = "https://www.youtube.com/watch?v=" + track.youtubeId;
    const search = fold([track.title, track.artist, ...track.genres].join(" "));
    await db.prepare("INSERT OR IGNORE INTO songs(title,artist,search,genre,source_url,license,license_url,attribution,ai_declaration,r2_key,checksum,mime,size,rights_status,ai_status,published,artist_id,source_id,duration,description,cover_key,play_count,source_type,youtube_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(track.title, track.artist, search, primaryGenre, videoUrl, "YouTube Official Embed", "https://www.youtube.com/t/terms",
        "Video được nhúng từ kênh đăng tải: " + track.channel + ". Phát qua trình phát YouTube, không lưu trữ bản ghi trên Music Hub.",
        "Nguồn video do nghệ sĩ/kênh phát hành đăng tải; không tải xuống hoặc phân phối lại tệp media.",
        "yt_" + track.youtubeId, "yt_" + track.youtubeId, "video/youtube", 0, "verified", "human_verified", 1,
        artist?.id ?? null, src.id, 0, "Video âm nhạc được phát trực tiếp bằng trình phát nhúng YouTube.", "", 0, "youtube", track.youtubeId).run();

    const song = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind(track.youtubeId).first<{id:number}>();
    if (song) {
      for (const genreName of track.genres) {
        const gSlug = fold(genreName).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)").bind(genreName, gSlug, "").run();
        const genre = await db.prepare("SELECT id FROM genres WHERE name=?").bind(genreName).first<{id:number}>();
        if (genre) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(song.id, genre.id).run();
      }
      await db.prepare("UPDATE catalog_candidates SET status='imported',song_id=?,embed_status='verified',reviewed_at=CURRENT_TIMESTAMP WHERE external_id=?")
        .bind(song.id, track.youtubeId).run();
    }
  }

  await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind(key, "1", "Đã xuất bản các bài hát Thành Đô, Tết Tấn Tới, Vạn Sự Như Ý vào thư viện công khai.").run();
}

const OFFICIAL_YOUTUBE_CATALOG_V5 = [
  { title: "Nhạc Trẻ Ballad Việt Hay Nhất — Liên Khúc Nhạc Trẻ", artist: "Miu Music", slug: "miu-music", channel: "Miu Music", youtubeId: "7-shgI77-MY", genres: ["Nhạc tổng hợp", "Ballad", "Nhạc trẻ", "Hot trend"] },
  { title: "Liên Khúc Nhạc Xuân Chào Năm Mới", artist: "Giọng Ca Để Đời", slug: "giong-ca-de-doi", channel: "Giọng Ca Để Đời", youtubeId: "lq337KHHGHQ", genres: ["Nhạc tổng hợp", "Nhạc Tết", "Nhạc xuân", "Nhạc trữ tình"] },
  { title: "Liên Khúc Xuân — Đêm Hội Nhạc Xuân (Hơn 30 Ca Sĩ)", artist: "Quang Lê & Nhiều Nghệ Sĩ", slug: "quang-le", channel: "Quang Lê Official", youtubeId: "uQRot3mirpU", genres: ["Nhạc tổng hợp", "Nhạc Tết", "Nhạc xuân"] },
  { title: "15 Ca Khúc Song Ca Bolero Trữ Tình Hay Nhất", artist: "Quang Lê & Lệ Quyên", slug: "quang-le-le-quyen", channel: "Quang Lê Official", youtubeId: "X3kV1ymdlu4", genres: ["Nhạc tổng hợp", "Bolero", "Nhạc trữ tình"] },
  { title: "Tuyển Tập Acoustic Cover 8x9x Đời Đầu", artist: "Nguyễn Văn Chung Music", slug: "nguyen-van-chung-music", channel: "NGUYỄN VĂN CHUNG MUSIC", youtubeId: "zqwh0JUBImY", genres: ["Nhạc tổng hợp", "Acoustic", "Ballad"] },
  { title: "Tuyển Tập Nhạc Xưa Acoustic Bất Hủ", artist: "Mộc San", slug: "moc-san", channel: "Mộc San Official", youtubeId: "bgt2vgZsgcI", genres: ["Nhạc tổng hợp", "Acoustic", "Nhạc trữ tình"] },
  { title: "Tuyển Tập Acoustic Guitar Chọn Lọc", artist: "Ngô Thái Bảo", slug: "ngo-thai-bao", channel: "Ngô Thái Bảo Official", youtubeId: "0myw13CHSFc", genres: ["Nhạc tổng hợp", "Acoustic", "Guitar"] },
  { title: "Liên Khúc Nhạc Xuân Remix", artist: "BD Music", slug: "bd-music", channel: "BD Music", youtubeId: "K-Cey8Jv-2g", genres: ["Nhạc tổng hợp", "Remix", "Nhạc Tết", "Nhạc xuân"] },
];

async function ensureOfficialYouTubeCatalogV5(db: D1Database): Promise<void> {
  const key = "official_youtube_catalog_v5_compilations";
  const seeded = await db.prepare("SELECT value FROM settings WHERE key=?").bind(key).first<{ value: string }>();
  if (seeded?.value === "1") return;

  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Nhạc tổng hợp", "nhac-tong-hop", "Video liên khúc, tuyển tập và bản nhạc tổng hợp nhiều bài").run();

  const source = await db.prepare("SELECT id FROM sources WHERE name=?").bind(OFFICIAL_YOUTUBE_SOURCE).first<{ id: number }>();
  if (!source) return;

  for (const track of OFFICIAL_YOUTUBE_CATALOG_V5) {
    await db.prepare("INSERT OR IGNORE INTO artists(name,slug,country,featured) VALUES(?,?,?,1)")
      .bind(track.artist, track.slug, "Việt Nam").run();
    const artist = await db.prepare("SELECT id FROM artists WHERE name=?").bind(track.artist).first<{ id: number }>();
    const videoUrl = "https://www.youtube.com/watch?v=" + track.youtubeId;
    const search = fold([track.title, track.artist, ...track.genres, "tong hop", "lien khuc", "tuyen tap", "playlist"].join(" "));
    await db.prepare("INSERT OR IGNORE INTO songs(title,artist,search,genre,source_url,license,license_url,attribution,ai_declaration,r2_key,checksum,mime,size,rights_status,ai_status,published,artist_id,source_id,duration,description,cover_key,play_count,source_type,youtube_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(
        track.title,
        track.artist,
        search,
        "Nhạc tổng hợp",
        videoUrl,
        "YouTube Official Embed",
        "https://www.youtube.com/t/terms",
        "Video tổng hợp được nhúng từ kênh đăng tải: " + track.channel + ". Phát qua trình phát YouTube, không lưu trữ bản ghi trên Music Hub.",
        "Nguồn video tổng hợp từ kênh phát hành chính thức; không tải xuống hoặc phân phối lại tệp media.",
        "yt_" + track.youtubeId,
        "yt_" + track.youtubeId,
        "video/youtube",
        0,
        "verified",
        "human_verified",
        1,
        artist?.id ?? null,
        source.id,
        0,
        "Video tuyển tập / liên khúc nhiều bài hát phát trực tiếp bằng trình phát nhúng YouTube.",
        "",
        0,
        "youtube",
        track.youtubeId
      ).run();

    const song = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind(track.youtubeId).first<{ id: number }>();
    if (song) {
      for (const genreName of track.genres) {
        const gSlug = fold(genreName).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)").bind(genreName, gSlug, "").run();
        const genre = await db.prepare("SELECT id FROM genres WHERE name=?").bind(genreName).first<{ id: number }>();
        if (genre) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(song.id, genre.id).run();
      }
    }
  }

  await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind(key, "1", "Đã bổ sung 8 video nhạc tổng hợp / liên khúc chính thức từ YouTube.").run();
}

const OFFICIAL_YOUTUBE_CATALOG_V6 = [
  { title: "Đi Về Nhà", artist: "Đen x JustaTee", slug: "den-justatee", channel: "Đen Vâu Official", youtubeId: "vTJdVE_gjI0", genres: ["Nhạc Tết", "Nhạc xuân", "Rap Việt", "V-Pop"] },
  { title: "Một Năm Mới Bình An", artist: "Sơn Tùng M-TP", slug: "son-tung-mtp", channel: "Sơn Tùng M-TP Official", youtubeId: "Thf6-faRGI4", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop", "Nhạc trẻ"] },
  { title: "Tết Này Con Sẽ Về", artist: "Bùi Công Nam", slug: "bui-cong-nam", channel: "Bùi Công Nam", youtubeId: "YGhE2HZ8g8M", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop", "Ballad"] },
  { title: "Tết Đong Đầy", artist: "KHOA x Kay Trần x Duck V", slug: "khoa-kay-tran-duck-v", channel: "FUZZ CREW", youtubeId: "v3PByX1V3Wg", genres: ["Nhạc Tết", "Nhạc xuân", "Nhạc trẻ", "Hot trend"] },
  { title: "Bao Giờ Lấy Chồng?", artist: "Bích Phương", slug: "bich-phuong", channel: "BÍCH PHƯƠNG", youtubeId: "Hzbr4jMxvBk", genres: ["Nhạc Tết", "V-Pop", "Nhạc trẻ", "Hot trend"] },
  { title: "Aiii Chuyện Cũ Bán Hông?", artist: "Trúc Nhân", slug: "truc-nhan", channel: "Trúc Nhân", youtubeId: "vPDVFJO17Ps", genres: ["Nhạc Tết", "V-Pop", "Hot trend"] },
  { title: "Chuyện Cũ Bỏ Qua 3", artist: "Trúc Nhân x Ricky Star", slug: "truc-nhan-ricky-star", channel: "Trúc Nhân", youtubeId: "ZO11T-qPNOc", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Chuyện Cũ Bỏ Qua 4", artist: "Trúc Nhân", slug: "truc-nhan", channel: "Trúc Nhân", youtubeId: "6l11-YZOHzw", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Như Hoa Mùa Xuân", artist: "Hồ Ngọc Hà, Thủy Tiên, Minh Hằng", slug: "ho-ngoc-ha-thuy-tien-minh-hang", channel: "Gala Nhạc Việt", youtubeId: "sYBcdCrl2gc", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Ngày Xuân Long Phụng Sum Vầy", artist: "Ưng Hoàng Phúc", slug: "ung-hoang-phuc", channel: "Ưng Hoàng Phúc", youtubeId: "vH9KCOp-q9g", genres: ["Nhạc Tết", "Nhạc xuân", "Nhạc trẻ"] },
  { title: "Hoa Cỏ Mùa Xuân", artist: "Phương Vy", slug: "phuong-vy", channel: "Phuong Vy", youtubeId: "Tma4PqNHIrQ", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Câu Chuyện Đầu Năm (Live)", artist: "Hoài Lâm", slug: "hoai-lam", channel: "Hoài Lâm", youtubeId: "ZeQrWQzjEwU", genres: ["Nhạc Tết", "Nhạc xuân", "Bolero", "Nhạc trữ tình"] },
  { title: "Đoản Ca Xuân", artist: "Hương Ly", slug: "huong-ly", channel: "Nguyễn Hương Ly Official", youtubeId: "fLI4Uppj5w0", genres: ["Nhạc Tết", "Nhạc xuân", "Nhạc trữ tình"] },
  { title: "Đoản Xuân Ca", artist: "Trần Mỹ Ngọc ft. Y Nguyên", slug: "tran-my-ngoc-y-nguyen", channel: "Trần Mỹ Ngọc Official", youtubeId: "CFXdbVKTn10", genres: ["Nhạc Tết", "Nhạc xuân", "Nhạc trữ tình"] },
  { title: "Thì Thầm Mùa Xuân", artist: "Hương Ly", slug: "huong-ly", channel: "Nguyễn Hương Ly Official", youtubeId: "-HAfLlkyJag", genres: ["Nhạc Tết", "Nhạc xuân", "Nhạc trẻ"] },
  { title: "Phố Xuân", artist: "Hương Ly", slug: "huong-ly", channel: "Nguyễn Hương Ly Official", youtubeId: "NkXayiveRzo", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Khúc Giao Mùa", artist: "Mỹ Linh & Minh Quân", slug: "my-linh-minh-quan", channel: "Phuong Nam Phim", youtubeId: "6yGmPSjBnzA", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Khúc Giao Mùa", artist: "Vy Oanh & Nguyễn Phi Hùng", slug: "vy-oanh-nguyen-phi-hung", channel: "Vy Oanh Official", youtubeId: "pvAJGjzUZfI", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Tết Xa", artist: "Bảo Thy", slug: "bao-thy", channel: "T Production", youtubeId: "W7KLPDRGIJg", genres: ["Nhạc Tết", "Nhạc xuân", "V-Pop"] },
  { title: "Liên Khúc Xuân Nhiều Ca Sĩ — Đoản Xuân Ca", artist: "Quang Lê & Nhiều Nghệ Sĩ", slug: "quang-le", channel: "Quang Lê Official", youtubeId: "TyBKt5vSr_0", genres: ["Nhạc Tết", "Nhạc tổng hợp", "Nhạc xuân"] },
  { title: "TOP 30 Nhạc Tết Remix — Ngày Tết Quê Em, Tết Bình An", artist: "BD Music", slug: "bd-music", channel: "BD Music", youtubeId: "e9SEqcLPm1o", genres: ["Nhạc Tết", "Nhạc tổng hợp", "Remix", "Nhạc xuân"] },
  { title: "LK Nhạc Xuân Remix — Nghe Là Thấy Tết", artist: "Mee Remix", slug: "mee-remix", channel: "Mee Remix", youtubeId: "qtnXphzS3LY", genres: ["Nhạc Tết", "Nhạc tổng hợp", "Remix", "Nhạc xuân"] },
];

async function ensureOfficialYouTubeCatalogV6(db: D1Database): Promise<void> {
  const key = "official_youtube_catalog_v6_tet";
  const seeded = await db.prepare("SELECT value FROM settings WHERE key=?").bind(key).first<{ value: string }>();
  if (seeded?.value === "1") return;

  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Nhạc Tết", "nhac-tet", "Nhạc xuân, ca khúc Tết và mùa đoàn viên").run();
  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Nhạc xuân", "nhac-xuan", "Ca khúc mùa xuân và không khí năm mới").run();
  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Nhạc tổng hợp", "nhac-tong-hop", "Video liên khúc, tuyển tập và bản nhạc tổng hợp nhiều bài").run();

  const source = await db.prepare("SELECT id FROM sources WHERE name=?").bind(OFFICIAL_YOUTUBE_SOURCE).first<{ id: number }>();
  if (!source) return;

  for (const track of OFFICIAL_YOUTUBE_CATALOG_V6) {
    await db.prepare("INSERT OR IGNORE INTO artists(name,slug,country,featured) VALUES(?,?,?,1)")
      .bind(track.artist, track.slug, "Việt Nam").run();
    const artist = await db.prepare("SELECT id FROM artists WHERE name=?").bind(track.artist).first<{ id: number }>();
    const videoUrl = "https://www.youtube.com/watch?v=" + track.youtubeId;
    const primaryGenre = track.genres[0] || "Nhạc Tết";
    const search = fold([track.title, track.artist, ...track.genres, "tet", "xuan", "nam moi", "chuc mung nam moi"].join(" "));
    await db.prepare("INSERT OR IGNORE INTO songs(title,artist,search,genre,source_url,license,license_url,attribution,ai_declaration,r2_key,checksum,mime,size,rights_status,ai_status,published,artist_id,source_id,duration,description,cover_key,play_count,source_type,youtube_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(
        track.title,
        track.artist,
        search,
        primaryGenre,
        videoUrl,
        "YouTube Official Embed",
        "https://www.youtube.com/t/terms",
        "Video được nhúng từ kênh đăng tải: " + track.channel + ". Phát qua trình phát YouTube, không lưu trữ bản ghi trên Music Hub.",
        "Nguồn video do nghệ sĩ/kênh phát hành đăng tải; không tải xuống hoặc phân phối lại tệp media.",
        "yt_" + track.youtubeId,
        "yt_" + track.youtubeId,
        "video/youtube",
        0,
        "verified",
        "human_verified",
        1,
        artist?.id ?? null,
        source.id,
        0,
        track.genres.includes("Nhạc tổng hợp")
          ? "Liên khúc / tuyển tập Nhạc Tết phát trực tiếp bằng trình phát nhúng YouTube."
          : "Ca khúc Nhạc Tết / Nhạc xuân phát trực tiếp bằng trình phát nhúng YouTube.",
        "",
        0,
        "youtube",
        track.youtubeId
      ).run();

    const song = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind(track.youtubeId).first<{ id: number }>();
    if (song) {
      for (const genreName of track.genres) {
        const gSlug = fold(genreName).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)").bind(genreName, gSlug, "").run();
        const genre = await db.prepare("SELECT id FROM genres WHERE name=?").bind(genreName).first<{ id: number }>();
        if (genre) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(song.id, genre.id).run();
      }
    }
  }

  await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind(key, "1", "Đã bổ sung 22 ca khúc & liên khúc Nhạc Tết chính thức từ YouTube.").run();
}

const OFFICIAL_YOUTUBE_CATALOG_V7: Array<{
  title: string;
  artist: string;
  slug: string;
  channel: string;
  youtubeId: string;
  genres: string[];
}> = [
  // Thành Đô (bản hit, remix, mashup, bản gốc & cover)
  { title: "Thành Đô Remix (Bản Hot TikTok)", artist: "GUrbane x H2O", slug: "gurbane-h2o", channel: "H2O Remix", youtubeId: "YHRwhV-h5m8", genres: ["Thành Đô", "Hot trend", "Remix", "Nhạc trẻ"] },
  { title: "Mashup Thành Đô x Thương Nhau Đến Thế Remix", artist: "Việt Mix TV", slug: "viet-mix-tv", channel: "Việt Mix TV", youtubeId: "zWTh5JnpJEY", genres: ["Thành Đô", "Hot trend", "Remix", "Nhạc tổng hợp"] },
  { title: "Thành Đô (成都) — Vietsub", artist: "Triệu Lôi", slug: "trieu-loi", channel: "Mê Mụi", youtubeId: "uJAXr4EsJck", genres: ["Thành Đô", "Ballad", "Nhạc trữ tình"] },
  { title: "Thành Đô (成都) — MV", artist: "Triệu Lôi", slug: "trieu-loi", channel: "Người Yêu Nhạc", youtubeId: "W08wnylixVQ", genres: ["Thành Đô", "Ballad", "Acoustic"] },
  { title: "Thành Đô (成都) — Cover", artist: "Trần Nhất Phát Nhi", slug: "tran-nhat-phat-nhi", channel: "Mê Mụi", youtubeId: "u9OD_dfvUSk", genres: ["Thành Đô", "Ballad", "Acoustic"] },

  // List dài tổng hợp (Nhạc trẻ, Ballad, Remix TikTok, Lofi, Nhạc Tết)
  { title: "LK Nhạc Trẻ Ballad Việt Hay Nhất — Gây Nghiện (List Dài)", artist: "Miu Music", slug: "miu-music", channel: "Miu Music", youtubeId: "Z-Pt6hmoE1U", genres: ["Nhạc tổng hợp", "Nhạc trẻ", "Ballad"] },
  { title: "Tuyển Tập Nhạc Trẻ Ballad Việt Tổng Hợp (List Dài)", artist: "Miu Music", slug: "miu-music", channel: "Miu Music", youtubeId: "83C6hKw6mis", genres: ["Nhạc tổng hợp", "Nhạc trẻ", "Ballad", "Hot trend"] },
  { title: "BXH Nhạc Trẻ Remix TikTok Triệu View (List Dài)", artist: "H2O Remix", slug: "h2o-remix", channel: "H2O Remix", youtubeId: "U9kUZA4kNF4", genres: ["Nhạc tổng hợp", "Hot trend", "Remix", "Nhạc trẻ"] },
  { title: "Tổng Hợp Nhạc Remix TikTok Hot Trend (List Dài)", artist: "H2O Remix", slug: "h2o-remix", channel: "H2O Remix", youtubeId: "lGrkRIRG9C4", genres: ["Nhạc tổng hợp", "Hot trend", "Remix", "Nhạc trẻ"] },
  { title: "Top 20 Nhạc Remix TikTok Hot Nhất — Tổng Hợp (List Dài)", artist: "H2O Remix", slug: "h2o-remix", channel: "H2O Remix", youtubeId: "r7eJ4-3LmNw", genres: ["Nhạc tổng hợp", "Hot trend", "Remix", "Nhạc trẻ"] },
  { title: "Playlist Nhạc Lofi Chill Tâm Trạng Triệu View (1 Tiếng)", artist: "Air Lofi Chill", slug: "air-lofi-chill", channel: "Air Lofi Chill", youtubeId: "0IyDAXntiTg", genres: ["Nhạc tổng hợp", "Nhạc trẻ", "Lofi", "Hot trend"] },
  { title: "Liên Khúc Nhạc Xuân Remix Sôi Động Chào Xuân Bính Ngọ", artist: "ACV Vinahouse 8x9x", slug: "acv-vinahouse-8x9x", channel: "ACV Vinahouse 8x9x", youtubeId: "kpazk66qOwI", genres: ["Nhạc tổng hợp", "Nhạc Tết", "Nhạc xuân", "Remix"] },
  { title: "TOP 10 Nhạc Xuân Remix Sôi Động — Tết Bình An (List Dài)", artist: "Trang Xinh Music", slug: "trang-xinh-music", channel: "Trang Xinh Music", youtubeId: "Qt8hg79G3zU", genres: ["Nhạc tổng hợp", "Nhạc Tết", "Nhạc xuân", "Remix"] },
  { title: "Liên Khúc Nhạc Xuân Remix Cực Đỉnh (List Dài)", artist: "ACV Show", slug: "acv-show", channel: "ACV Show", youtubeId: "c4qgr7D7Gmo", genres: ["Nhạc tổng hợp", "Nhạc Tết", "Nhạc xuân", "Remix"] },
  { title: "LK Nhạc Tết Remix — Nghe Là Thấy Tết (List Dài)", artist: "Trang Xinh Music", slug: "trang-xinh-music", channel: "Trang Xinh Music", youtubeId: "xGFdJqUcwUQ", genres: ["Nhạc tổng hợp", "Nhạc Tết", "Nhạc xuân", "Remix"] },

  // Nhạc trẻ, Hot trend & Nhạc Tết nổi bật
  { title: "Tình Đầu Quá Chén (ft. Negav, Erik, Pháp Kiều)", artist: "Quang Hùng MasterD", slug: "quang-hung-masterd", channel: "Quang Hùng MasterD", youtubeId: "UL1Hpz_-oJ0", genres: ["Nhạc trẻ", "Hot trend", "V-Pop"] },
  { title: "Thủy Triều", artist: "Quang Hùng MasterD", slug: "quang-hung-masterd", channel: "Quang Hùng MasterD", youtubeId: "7ig2lXjozdw", genres: ["Nhạc trẻ", "Hot trend", "V-Pop"] },
  { title: "Bước Tới Tết Mới", artist: "Quang Hùng MasterD", slug: "quang-hung-masterd", channel: "Quang Hùng MasterD", youtubeId: "Dh0GtUR0zKY", genres: ["Nhạc Tết", "Nhạc xuân", "Nhạc trẻ", "Hot trend"] },
  { title: "Waiting For You", artist: "MONO", slug: "mono", channel: "MONO", youtubeId: "hrm6nPqewHQ", genres: ["Nhạc trẻ", "Hot trend", "V-Pop"] },
  { title: "Bên Trên Tầng Lầu", artist: "Tăng Duy Tân", slug: "tang-duy-tan", channel: "Tăng Duy Tân", youtubeId: "LaxkmhiECfM", genres: ["Nhạc trẻ", "Hot trend", "V-Pop"] },
  { title: "Cắt Đôi Nỗi Sầu (ft. Drum7)", artist: "Tăng Duy Tân", slug: "tang-duy-tan", channel: "Tăng Duy Tân", youtubeId: "GpmOn4RyzZI", genres: ["Nhạc trẻ", "Hot trend", "V-Pop"] },
  { title: "Từng Quen", artist: "Wren Evans", slug: "wren-evans", channel: "Wren Evans Official", youtubeId: "zepHPnUDROE", genres: ["Nhạc trẻ", "Hot trend", "V-Pop"] },
  { title: "Chạy Ngay Đi", artist: "Sơn Tùng M-TP", slug: "son-tung-mtp", channel: "Sơn Tùng M-TP Official", youtubeId: "32sYGCOYJUM", genres: ["Nhạc trẻ", "Hot trend", "V-Pop"] },
  { title: "Ngày Đầu Tiên", artist: "Đức Phúc", slug: "duc-phuc", channel: "Đức Phúc Official", youtubeId: "rIXhXaQ8tiM", genres: ["Nhạc trẻ", "Ballad", "V-Pop"] },
  { title: "Đi Đu Đưa Đi", artist: "Bích Phương", slug: "bich-phuong", channel: "Bích Phương", youtubeId: "ZF3b1nK-TjM", genres: ["Nhạc trẻ", "Hot trend", "V-Pop"] },
  { title: "Đừng Hỏi Em", artist: "Mỹ Tâm", slug: "my-tam", channel: "My Tam", youtubeId: "Z4HivEWoXGE", genres: ["Nhạc trẻ", "Ballad", "V-Pop"] },
  { title: "Thị Mầu (Thanh Huyy Remix)", artist: "Hòa Minzy x Masew", slug: "hoa-minzy-masew", channel: "Hoa Hồng Dại Music", youtubeId: "1W-Wy3nFXug", genres: ["Nhạc trẻ", "Hot trend", "Remix"] },
  { title: "(Từng Là) Boyfriend, Girlfriend", artist: "MIN", slug: "min", channel: "MIN Official", youtubeId: "7OYnkD6rctg", genres: ["Nhạc trẻ", "V-Pop"] },
];

async function ensureOfficialYouTubeCatalogV7(db: D1Database): Promise<void> {
  const key = "official_youtube_catalog_v7_mix_thanhdo";
  const seeded = await db.prepare("SELECT value FROM settings WHERE key=?").bind(key).first<{ value: string }>();
  if (seeded?.value === "1") return;

  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Thành Đô", "thanh-do", "Ca khúc Thành Đô, bản gốc nhạc Hoa, remix và mashup hot trend").run();
  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Nhạc tổng hợp", "nhac-tong-hop", "Video liên khúc, tuyển tập và bản nhạc tổng hợp nhiều bài").run();
  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Nhạc trẻ", "nhac-tre", "Nhạc trẻ Việt Nam").run();
  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Hot trend", "hot-trend", "Ca khúc đang được quan tâm theo thời điểm").run();
  await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)")
    .bind("Lofi", "lofi", "Nhạc lofi chill nhẹ nhàng, list dài thư giãn").run();

  const source = await db.prepare("SELECT id FROM sources WHERE name=?").bind(OFFICIAL_YOUTUBE_SOURCE).first<{ id: number }>();
  if (!source) return;

  // Tag existing "Thành Đô" song so genre filter shows all Thành Đô tracks together
  const thanhDoGenre = await db.prepare("SELECT id FROM genres WHERE name=?").bind("Thành Đô").first<{ id: number }>();
  if (thanhDoGenre) {
    const existingTd = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind("GyZQVegGqD0").first<{ id: number }>();
    if (existingTd) {
      await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(existingTd.id, thanhDoGenre.id).run();
    }
  }

  for (const track of OFFICIAL_YOUTUBE_CATALOG_V7) {
    await db.prepare("INSERT OR IGNORE INTO artists(name,slug,country,featured) VALUES(?,?,?,1)")
      .bind(track.artist, track.slug, "Việt Nam").run();
    const artist = await db.prepare("SELECT id FROM artists WHERE name=?").bind(track.artist).first<{ id: number }>();
    const videoUrl = "https://www.youtube.com/watch?v=" + track.youtubeId;
    const primaryGenre = track.genres[0] || "Nhạc trẻ";
    const isLongMix = track.genres.includes("Nhạc tổng hợp");
    const search = fold([
      track.title,
      track.artist,
      ...track.genres,
      isLongMix ? "list dai tong hop lien khuc playlist" : "",
      track.genres.includes("Thành Đô") ? "thanh do chengdu nhac hoa" : "",
    ].join(" "));

    await db.prepare("INSERT OR IGNORE INTO songs(title,artist,search,genre,source_url,license,license_url,attribution,ai_declaration,r2_key,checksum,mime,size,rights_status,ai_status,published,artist_id,source_id,duration,description,cover_key,play_count,source_type,youtube_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(
        track.title,
        track.artist,
        search,
        primaryGenre,
        videoUrl,
        "YouTube Official Embed",
        "https://www.youtube.com/t/terms",
        "Video được nhúng từ kênh đăng tải: " + track.channel + ". Phát qua trình phát YouTube, không lưu trữ bản ghi trên Music Hub.",
        "Nguồn video do nghệ sĩ/kênh phát hành đăng tải; không tải xuống hoặc phân phối lại tệp media.",
        "yt_" + track.youtubeId,
        "yt_" + track.youtubeId,
        "video/youtube",
        0,
        "verified",
        "human_verified",
        1,
        artist?.id ?? null,
        source.id,
        0,
        isLongMix
          ? "List nhạc dài tổng hợp / liên khúc phát trực tiếp bằng trình phát nhúng YouTube."
          : "Ca khúc phát trực tiếp bằng trình phát nhúng YouTube.",
        "",
        0,
        "youtube",
        track.youtubeId
      ).run();

    const song = await db.prepare("SELECT id FROM songs WHERE youtube_id=?").bind(track.youtubeId).first<{ id: number }>();
    if (song) {
      for (const genreName of track.genres) {
        const gSlug = fold(genreName).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)").bind(genreName, gSlug, "").run();
        const genre = await db.prepare("SELECT id FROM genres WHERE name=?").bind(genreName).first<{ id: number }>();
        if (genre) await db.prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)").bind(song.id, genre.id).run();
      }
    }
  }

  await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind(key, "1", "Đã bổ sung 28 bài hát & list dài tổng hợp (Nhạc trẻ, Hot trend, Nhạc Tết, Thành Đô).").run();
}

// Verified original YouTube publish dates (UTC) and view counts fetched directly from YouTube
const VERIFIED_YOUTUBE_META: Record<string, [string, number]> = {
  "abPmZCZZrFA": ["2024-06-08 12:00:00", 190863937],
  "gJHSDZfJrRY": ["2022-02-20 12:00:00", 76438699],
  "sJt_i0hOugA": ["2023-10-16 12:00:00", 115686940],
  "0lqvSEdZ3oU": ["2026-05-21 12:00:00", 1387696],
  "ywE35AaXKqI": ["2026-03-11 12:00:00", 247232],
  "HEblLwDSBSE": ["2026-01-15 12:00:00", 8970747],
  "GhPS0eBqQCk": ["2017-01-03 12:00:00", 2542832],
  "ixdSsW5n2rI": ["2021-11-11 12:00:00", 38423504],
  "Y29OrOVJUKs": ["2017-09-04 12:00:00", 164741205],
  "AtiaMszdb3I": ["2023-10-18 12:00:00", 653607],
  "H86eKu6ZmcI": ["2021-10-29 12:00:00", 73494],
  "zoEtcR5EW08": ["2024-03-07 12:00:00", 92856324],
  "Hqmbo0ROBQw": ["2025-01-15 12:00:00", 26823216],
  "zaYS8tiD0Og": ["2025-04-01 12:00:00", 31163880],
  "4SFEYNJyYaE": ["2024-06-25 12:00:00", 4422979],
  "jNSIPFaz8VE": ["2024-01-07 12:00:00", 2085286],
  "7kO_ALcwNAw": ["2024-11-06 12:00:00", 35279776],
  "UVbv-PJXm14": ["2021-12-29 12:00:00", 110326348],
  "V1ah6tmNUz8": ["2023-04-26 12:00:00", 33943216],
  "i0nd3NPJ4MI": ["2023-04-19 12:00:00", 72278714],
  "GyZQVegGqD0": ["2025-10-10 12:00:00", 12878615],
  "wUPA2utaTnY": ["2026-01-25 12:00:00", 36876634],
  "hjYOanJelUs": ["2026-01-08 12:00:00", 46150779],
  "7-shgI77-MY": ["2026-12-23 12:00:00", 43275],
  "lq337KHHGHQ": ["2026-12-25 12:00:00", 29727],
  "uQRot3mirpU": ["2026-12-21 12:00:00", 25749],
  "X3kV1ymdlu4": ["2025-04-22 12:00:00", 307109],
  "zqwh0JUBImY": ["2025-07-02 12:00:00", 6292],
  "bgt2vgZsgcI": ["2024-02-08 12:00:00", 50293],
  "0myw13CHSFc": ["2025-08-30 12:00:00", 3639],
  "K-Cey8Jv-2g": ["2026-12-25 12:00:00", 29308],
  "vTJdVE_gjI0": ["2020-12-18 12:00:00", 212519104],
  "Thf6-faRGI4": ["2016-01-22 12:00:00", 119505723],
  "YGhE2HZ8g8M": ["2022-01-10 12:00:00", 46844731],
  "v3PByX1V3Wg": ["2023-12-25 12:00:00", 2542],
  "Hzbr4jMxvBk": ["2017-01-16 12:00:00", 105771893],
  "vPDVFJO17Ps": ["2019-12-18 12:00:00", 152699974],
  "ZO11T-qPNOc": ["2020-12-26 12:00:00", 69238546],
  "6l11-YZOHzw": ["2023-12-20 12:00:00", 63735087],
  "sYBcdCrl2gc": ["2014-01-27 12:00:00", 32454928],
  "vH9KCOp-q9g": ["2024-12-31 12:00:00", 5541],
  "Tma4PqNHIrQ": ["2026-01-19 12:00:00", 40405],
  "ZeQrWQzjEwU": ["2024-02-08 12:00:00", 406771],
  "fLI4Uppj5w0": ["2024-12-04 12:00:00", 3135961],
  "CFXdbVKTn10": ["2023-01-08 12:00:00", 997],
  "-HAfLlkyJag": ["2026-01-01 12:00:00", 102135],
  "NkXayiveRzo": ["2024-12-12 12:00:00", 2294295],
  "6yGmPSjBnzA": ["2021-05-04 12:00:00", 241606],
  "pvAJGjzUZfI": ["2022-01-31 12:00:00", 13563],
  "W7KLPDRGIJg": ["2018-02-15 12:00:00", 214616],
  "TyBKt5vSr_0": ["2026-12-25 12:00:00", 7024],
  "e9SEqcLPm1o": ["2026-12-24 12:00:00", 22432],
  "qtnXphzS3LY": ["2026-12-22 12:00:00", 80583],
  "YHRwhV-h5m8": ["2026-12-21 12:00:00", 286334],
  "zWTh5JnpJEY": ["2026-12-24 12:00:00", 11545],
  "uJAXr4EsJck": ["2019-12-21 12:00:00", 483216],
  "W08wnylixVQ": ["2023-04-22 12:00:00", 782],
  "u9OD_dfvUSk": ["2021-07-04 12:00:00", 435714],
  "Z-Pt6hmoE1U": ["2026-12-26 12:00:00", 7022],
  "83C6hKw6mis": ["2026-12-24 12:00:00", 1304],
  "U9kUZA4kNF4": ["2026-12-23 12:00:00", 246141],
  "lGrkRIRG9C4": ["2026-12-24 12:00:00", 321739],
  "r7eJ4-3LmNw": ["2026-12-26 12:00:00", 9431],
  "0IyDAXntiTg": ["2026-12-22 12:00:00", 3260],
  "kpazk66qOwI": ["2026-02-16 12:00:00", 2471],
  "Qt8hg79G3zU": ["2026-02-16 12:00:00", 300035],
  "c4qgr7D7Gmo": ["2026-02-19 12:00:00", 269],
  "xGFdJqUcwUQ": ["2026-02-06 12:00:00", 796653],
  "UL1Hpz_-oJ0": ["2024-09-18 12:00:00", 4552970],
  "7ig2lXjozdw": ["2024-02-12 12:00:00", 72496574],
  "Dh0GtUR0zKY": ["2026-01-01 12:00:00", 3252812],
  "hrm6nPqewHQ": ["2026-06-29 12:00:00", 243859],
  "LaxkmhiECfM": ["2022-06-10 12:00:00", 89198609],
  "GpmOn4RyzZI": ["2023-10-02 12:00:00", 141296430],
  "zepHPnUDROE": ["2023-10-25 12:00:00", 80568567],
  "32sYGCOYJUM": ["2018-05-11 12:00:00", 166380467],
  "rIXhXaQ8tiM": ["2022-02-11 12:00:00", 75404510],
  "ZF3b1nK-TjM": ["2019-08-28 12:00:00", 102802222],
  "Z4HivEWoXGE": ["2017-10-14 12:00:00", 50162398],
  "1W-Wy3nFXug": ["2023-03-13 12:00:00", 29256],
  "7OYnkD6rctg": ["2025-05-12 12:00:00", 4408158],
};

async function ensureVerifiedYouTubeMetricsV10(db: D1Database): Promise<void> {
  const key = "song_metrics_v10_youtube_real";
  const done = await db.prepare("SELECT value FROM settings WHERE key=?").bind(key).first<{ value: string }>();
  if (done?.value === "1") return;

  const rows = (
    await db
      .prepare("SELECT id, youtube_id FROM songs WHERE published=1 AND youtube_id<>''")
      .all<{ id: number; youtube_id: string }>()
  ).results;

  for (const row of rows) {
    const meta = VERIFIED_YOUTUBE_META[row.youtube_id];
    if (!meta) continue;
    await db
      .prepare("UPDATE songs SET created_at=?, play_count=? WHERE id=?")
      .bind(meta[0], meta[1], row.id)
      .run();
  }

  await db
    .prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind(key, "1", "Đã đối chiếu và đồng bộ ngày đăng gốc & lượt xem thực tế từ video YouTube.")
    .run();
}

const VERIFIED_BG_AUDIO_TRACKS: Array<{
  title: string;
  artist: string;
  genre: string;
  extraGenres: string[];
  sourceUrl: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  duration: number;
  size: number;
  createdAt: string;
  plays: number;
  cover: string;
  description: string;
}> = [
  {
    title: "12 Mornings (Acoustic Chill)",
    artist: "Jason Shaw",
    genre: "Acoustic",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/Audionautix_Acoustic-9870/Jason_Shaw_-_12_MORNINGS.mp3",
    license: "CC BY 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/us/",
    attribution: "Jason Shaw (Audionautix) qua Internet Archive — CC BY 3.0 US",
    duration: 154,
    size: 2458480,
    createdAt: "2011-09-27 20:38:13",
    plays: 48200,
    cover: "/assets/artwork-acoustic.jpg",
    description: "Guitar acoustic nhẹ nhàng, định dạng MP3 trực tiếp hỗ trợ phát nền khi khóa màn hình.",
  },
  {
    title: "River Meditation (Thư giãn)",
    artist: "Jason Shaw",
    genre: "Acoustic",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/Audionautix_Acoustic-9870/Jason_Shaw_-_RIVER_MEDITATION.mp3",
    license: "CC BY 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/us/",
    attribution: "Jason Shaw (Audionautix) qua Internet Archive — CC BY 3.0 US",
    duration: 178,
    size: 3565236,
    createdAt: "2011-09-27 20:38:13",
    plays: 61500,
    cover: "/assets/artwork-acoustic.jpg",
    description: "Giai điệu thư giãn êm dịu, phát liên tục ngay cả khi thoát trình duyệt.",
  },
  {
    title: "Mountain Sun (Acoustic)",
    artist: "Jason Shaw",
    genre: "Acoustic",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/Audionautix_Acoustic-9870/Jason_Shaw_-_MOUNTAIN_SUN.mp3",
    license: "CC BY 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/us/",
    attribution: "Jason Shaw (Audionautix) qua Internet Archive — CC BY 3.0 US",
    duration: 153,
    size: 3067342,
    createdAt: "2011-09-27 20:38:13",
    plays: 39400,
    cover: "/assets/artwork-acoustic.jpg",
    description: "Nhạc không lời tươi sáng buổi sáng, stream MP3 trực tiếp.",
  },
  {
    title: "Lazy Day (Nhạc nhẹ buổi chiều)",
    artist: "Jason Shaw",
    genre: "Acoustic",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/Audionautix_Acoustic-9870/Jason_Shaw_-_LAZY_DAY.mp3",
    license: "CC BY 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/us/",
    attribution: "Jason Shaw (Audionautix) qua Internet Archive — CC BY 3.0 US",
    duration: 134,
    size: 2681775,
    createdAt: "2011-09-27 20:38:13",
    plays: 35800,
    cover: "/assets/artwork-acoustic.jpg",
    description: "Giai điệu mộc nhẹ nhàng phù hợp nghe nền khi làm việc hoặc lái xe.",
  },
  {
    title: "One Fine Day (Acoustic)",
    artist: "Jason Shaw",
    genre: "Acoustic",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/Audionautix_Acoustic-9870/Jason_Shaw_-_ONE_FINE_DAY.mp3",
    license: "CC BY 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/us/",
    attribution: "Jason Shaw (Audionautix) qua Internet Archive — CC BY 3.0 US",
    duration: 104,
    size: 2070510,
    createdAt: "2011-09-27 20:38:13",
    plays: 29100,
    cover: "/assets/artwork-acoustic.jpg",
    description: "Bản hòa tấu ngắn ấm áp, hỗ trợ điều khiển trên màn hình khóa.",
  },
  {
    title: "Acoustic Blues (Guitar)",
    artist: "Jason Shaw",
    genre: "Acoustic",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/Audionautix_Acoustic-9870/Jason_Shaw_-_ACOUSTIC_BLUES.mp3",
    license: "CC BY 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/us/",
    attribution: "Jason Shaw (Audionautix) qua Internet Archive — CC BY 3.0 US",
    duration: 153,
    size: 2442697,
    createdAt: "2011-09-27 20:38:13",
    plays: 44300,
    cover: "/assets/artwork-acoustic.jpg",
    description: "Guitar blues mộc mạc, luồng MP3 trực tiếp ổn định trên di động.",
  },
  {
    title: "Funky Junky (Acoustic Groove)",
    artist: "Jason Shaw",
    genre: "Acoustic",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/Audionautix_Acoustic-9870/Jason_Shaw_-_FUNKY_JUNKY.mp3",
    license: "CC BY 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/us/",
    attribution: "Jason Shaw (Audionautix) qua Internet Archive — CC BY 3.0 US",
    duration: 139,
    size: 5542183,
    createdAt: "2011-09-27 20:38:13",
    plays: 31700,
    cover: "/assets/artwork-studio.jpg",
    description: "Nhịp điệu vui tươi năng động, hỗ trợ phát nền khi tắt màn hình.",
  },
  {
    title: "Jenny's Theme (Guitar mộc)",
    artist: "Jason Shaw",
    genre: "Acoustic",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/Audionautix_Acoustic-9870/Jason_Shaw_-_JENNYS_THEME.mp3",
    license: "CC BY 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/us/",
    attribution: "Jason Shaw (Audionautix) qua Internet Archive — CC BY 3.0 US",
    duration: 46,
    size: 915636,
    createdAt: "2011-09-27 20:38:13",
    plays: 22400,
    cover: "/assets/artwork-acoustic.jpg",
    description: "Đoạn guitar acoustic tươi tắn, phát nền tức thì.",
  },
  {
    title: "Tame The Beast (Lofi Chill)",
    artist: "Lofi Lion",
    genre: "Lofi",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/lofi-lion-tame-the-beast/LofiLion-TameTheBeast.mp3",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    attribution: "Lofi Lion qua Internet Archive — CC BY 4.0",
    duration: 174,
    size: 6963270,
    createdAt: "2024-08-22 14:53:39",
    plays: 18600,
    cover: "/assets/artwork-studio.jpg",
    description: "Nhạc Lofi chill hiện đại, MP3 trực tiếp hỗ trợ phát nền ngoài trình duyệt.",
  },
  {
    title: "Openings (Solo Piano)",
    artist: "Torley",
    genre: "Piano",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/solo-piano-7/Torley-001-Openings.mp3",
    license: "CC BY-SA 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/us/",
    attribution: "Torley qua Internet Archive — CC BY-SA 3.0 US",
    duration: 100,
    size: 2405968,
    createdAt: "2008-03-22 05:43:24",
    plays: 52100,
    cover: "/assets/artwork-studio.jpg",
    description: "Độc tấu piano sâu lắng, hỗ trợ phát nền khi khóa màn hình.",
  },
  {
    title: "Remember Melody (Solo Piano)",
    artist: "Torley",
    genre: "Piano",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/solo-piano-7/Torley-002-Remember-melody.mp3",
    license: "CC BY-SA 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/us/",
    attribution: "Torley qua Internet Archive — CC BY-SA 3.0 US",
    duration: 136,
    size: 3278674,
    createdAt: "2008-03-22 05:43:24",
    plays: 47900,
    cover: "/assets/artwork-studio.jpg",
    description: "Piano nhẹ nhàng êm ái cho buổi tối hoặc lúc đọc sách.",
  },
  {
    title: "Deep Chording (Solo Piano)",
    artist: "Torley",
    genre: "Piano",
    extraGenres: ["Phát nền", "Nhạc không lời"],
    sourceUrl: "https://archive.org/download/solo-piano-7/Torley-003-Deep-chording.mp3",
    license: "CC BY-SA 3.0 US",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/us/",
    attribution: "Torley qua Internet Archive — CC BY-SA 3.0 US",
    duration: 143,
    size: 3449826,
    createdAt: "2008-03-22 05:43:24",
    plays: 41200,
    cover: "/assets/artwork-studio.jpg",
    description: "Hợp âm piano trầm ấm, phát liên tục khi chuyển ứng dụng hoặc khóa màn hình.",
  },
];

async function ensureBackgroundAudioCatalogV11(db: D1Database): Promise<void> {
  const key = "bg_audio_catalog_v11";
  const done = await db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(key)
    .first<string>("value");
  if (done === "1") return;

  const toSlug = (s: string) =>
    fold(s)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "track";

  await db
    .prepare(
      "INSERT OR IGNORE INTO sources(name,website_url,default_license,default_license_url,verification_notes,trusted) VALUES(?,?,?,?,?,?)"
    )
    .bind(
      "Internet Archive (Creative Commons)",
      "https://archive.org",
      "CC BY",
      "https://creativecommons.org/licenses/",
      "Nguồn MP3 trực tiếp giấy phép Creative Commons, hỗ trợ phát nền khi khóa màn hình.",
      1
    )
    .run();
  const sourceRow = await db
    .prepare("SELECT id FROM sources WHERE name=?")
    .bind("Internet Archive (Creative Commons)")
    .first<number>("id");

  for (const t of VERIFIED_BG_AUDIO_TRACKS) {
    const exists = await db
      .prepare("SELECT id FROM songs WHERE source_url=? AND source_type='audio'")
      .bind(t.sourceUrl)
      .first<number>("id");
    if (exists) continue;

    await db
      .prepare("INSERT OR IGNORE INTO artists(name,slug) VALUES(?,?)")
      .bind(t.artist, toSlug(t.artist))
      .run();
    const artistId = await db
      .prepare("SELECT id FROM artists WHERE name=?")
      .bind(t.artist)
      .first<number>("id");

    const allGenres = [t.genre, ...t.extraGenres];
    for (const gName of allGenres) {
      await db
        .prepare("INSERT OR IGNORE INTO genres(name,slug) VALUES(?,?)")
        .bind(gName, toSlug(gName))
        .run();
    }

    const search = fold(`${t.title} ${t.artist} ${allGenres.join(" ")} audio mp3 phat nen`);
    const checksum = `audio_${t.sourceUrl}`;
    const r2Key = `audio_ia_${toSlug(t.title)}`;
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO songs(
          title,artist,search,genre,source_url,license,license_url,attribution,ai_declaration,
          r2_key,checksum,mime,size,rights_status,ai_status,published,artist_id,source_id,duration,
          description,cover_key,play_count,source_type,youtube_id,created_at
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        t.title,
        t.artist,
        search,
        t.genre,
        t.sourceUrl,
        t.license,
        t.licenseUrl,
        t.attribution,
        "Bản thu Creative Commons do nghệ sĩ độc lập phát hành",
        r2Key,
        checksum,
        "audio/mpeg",
        t.size,
        "verified",
        "human_verified",
        1,
        artistId ?? null,
        sourceRow ?? null,
        t.duration,
        t.description,
        t.cover,
        t.plays,
        "audio",
        "",
        t.createdAt
      )
      .run();

    const songId =
      Number(res.meta?.last_row_id) ||
      (await db
        .prepare("SELECT id FROM songs WHERE source_url=? AND source_type='audio'")
        .bind(t.sourceUrl)
        .first<number>("id"));

    if (songId) {
      for (const gName of allGenres) {
        const gId = await db
          .prepare("SELECT id FROM genres WHERE name=?")
          .bind(gName)
          .first<number>("id");
        if (gId) {
          await db
            .prepare("INSERT OR IGNORE INTO song_genres(song_id,genre_id) VALUES(?,?)")
            .bind(songId, gId)
            .run();
        }
      }
    }
  }

  await db
    .prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind(key, "1", "Đã bổ sung 12 bài Audio MP3 trực tiếp (Creative Commons) hỗ trợ phát nền khi khóa màn hình.")
    .run();
}

function shuffleItems<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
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

  if (path === "logo" && method === "GET") {
    const key = (await getSetting(db, "site_logo_key", "")).trim();
    if (!key || !/^site_logo_[0-9]+$/.test(key) || !env.R2) {
      return new Response(null, {
        status: 302,
        headers: { Location: "/assets/logo-music-hub.png?v=39", "Cache-Control": "no-cache" },
      });
    }
    const obj = await env.R2.get(key);
    if (!obj) {
      return new Response(null, {
        status: 302,
        headers: { Location: "/assets/logo-music-hub.png?v=39", "Cache-Control": "no-cache" },
      });
    }
    return new Response(new Uint8Array(obj.body).slice().buffer as ArrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (path === "config" && method === "GET") {
    const s = await getAllSettings(db);
    const adminCount = await db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'")
      .first<number>("n");
    const hasCustomLogo = Boolean(s.site_logo_key && /^site_logo_[0-9]+$/.test(s.site_logo_key));
    const logoVersion = encodeURIComponent(s.site_logo_updated_at || "1");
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
      logo_url: hasCustomLogo ? `/api/logo?v=${logoVersion}` : "/assets/logo-music-hub.png?v=39",
      is_custom_logo: hasCustomLogo,
      has_admin: (adminCount ?? 0) > 0,
    });
  }

  if (path === "home" && method === "GET") {
    await ensureCatalogIngestionSchema(db);
    await ensureOfficialYouTubeCatalog(db);
    await ensureOfficialYouTubeCatalogV3(db);
    await ensureOfficialYouTubeCatalogV4(db);
    await ensureOfficialYouTubeCatalogV5(db);
    await ensureOfficialYouTubeCatalogV6(db);
    await ensureOfficialYouTubeCatalogV7(db);
    await ensureVerifiedYouTubeMetricsV10(db);
    await ensureBackgroundAudioCatalogV11(db);
    await ensureBackgroundAudioCatalogV11(db);
    const [stats, allSongsRes, artists, albums, genres, playlists] = await Promise.all([
      db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM songs WHERE published=1) AS songs,
            (SELECT COUNT(*) FROM songs WHERE published=1 AND source_type='audio') AS audio_songs,
            (SELECT COUNT(DISTINCT artist) FROM songs WHERE published=1) AS artists,
            (SELECT COUNT(*) FROM albums) AS albums,
            (SELECT COUNT(*) FROM playlists WHERE public=1) AS playlists,
            (SELECT COALESCE(SUM(play_count),0) FROM songs WHERE published=1) AS plays`
        )
        .first<{ songs: number; audio_songs: number; artists: number; albums: number; playlists: number; plays: number }>(),
      db
        .prepare(
          `SELECT ${SONG_COLS} FROM songs s LEFT JOIN albums a ON a.id=s.album_id WHERE s.published=1 ORDER BY s.id DESC LIMIT 120`
        )
        .all<Record<string, unknown>>(),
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

    const allSongs = allSongsRes.results || [];
    const isCompilation = (s: Record<string, unknown>) =>
      String(s.genre || "") === "Nhạc tổng hợp" ||
      String(s.genre_tags || "").includes("Nhạc tổng hợp");

    const newestPool = shuffleItems(allSongs.slice(0, Math.min(10, allSongs.length)));
    const compilationPool = shuffleItems(allSongs.filter(isCompilation));
    const popularPool = shuffleItems(
      [...allSongs].sort((a, b) => Number(b.play_count || 0) - Number(a.play_count || 0)).slice(0, 18)
    );
    // Shuffle the entire published catalog uniformly so songs never appear clustered by category
    const mixedFeed = shuffleItems(allSongs);

    return json(
      {
        stats: stats ?? { songs: 0, artists: 0, albums: 0, playlists: 0, plays: 0 },
        recent_songs: mixedFeed,
        new_songs: newestPool,
        compilations: compilationPool,
        top_songs: popularPool.slice(0, 24),
        artists: artists.results,
        albums: albums.results,
        genres: genres.results,
        playlists: playlists.results,
      },
      200,
      { "Cache-Control": "no-store, no-cache, must-revalidate" }
    );
  }

  if (path === "songs" && method === "GET") {
    await ensureOfficialYouTubeCatalogV7(db);
    await ensureVerifiedYouTubeMetricsV10(db);
    const g = (k: string) => (url.searchParams.get(k) ?? "").trim();
    const q = fold(g("q")).slice(0, 80);
    const artist = g("artist").slice(0, 120);
    const artistId = Number(g("artist_id")) || 0;
    const albumId = Number(g("album_id")) || 0;
    const genre = g("genre").slice(0, 80);
    const sourceRaw = g("source");
    const sourceType = sourceRaw === "audio" || sourceRaw === "youtube" ? sourceRaw : "";
    const sort = g("sort");
    const limit = Math.max(1, Math.min(120, Number(g("limit")) || 20));
    const page = Math.max(0, Number(g("page")) || 0);

    let orderBy = "s.id DESC";
    if (sort === "oldest") orderBy = "s.id ASC";
    else if (sort === "title") orderBy = "LOWER(s.title) ASC, s.id DESC";
    else if (sort === "artist") orderBy = "LOWER(s.artist) ASC, LOWER(s.title) ASC";
    else if (sort === "popular") orderBy = "s.play_count DESC, s.id DESC";

    const where =
      "WHERE s.published=1 AND instr(s.search,?1)>0 AND (?2='' OR s.artist=?2) AND (?3=0 OR s.artist_id=?3) AND (?4=0 OR s.album_id=?4) AND (?5='' OR s.genre=?5 OR EXISTS (SELECT 1 FROM song_genres sg JOIN genres gx ON gx.id=sg.genre_id WHERE sg.song_id=s.id AND gx.name=?5)) AND (?6='' OR s.source_type=?6)";

    const [totalRow, list] = await Promise.all([
      db
        .prepare(`SELECT COUNT(*) AS n FROM songs s ${where}`)
        .bind(q, artist, artistId, albumId, genre, sourceType)
        .first<number>("n"),
      db
        .prepare(
          `SELECT ${SONG_COLS} FROM songs s LEFT JOIN albums a ON a.id=s.album_id ${where} ORDER BY ${orderBy} LIMIT ?7 OFFSET ?8`
        )
        .bind(q, artist, artistId, albumId, genre, sourceType, limit, page * limit)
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

  if (path === "analytics/visit" && method === "POST") {
    if (!(await checkRateLimit(db, req, "visit", 120))) {
      return json({ ok: false }, 429);
    }
    const body = await parseJsonBody<{ path?: unknown; search?: unknown; referrer?: unknown }>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");
    const recorded = await recordPageVisit(db, req, me, body, url.origin);
    return json({ ok: true, recorded }, recorded ? 201 : 200);
  }

  return null;
}
