const YOUTUBE_FEED_PREFIX = "https://www.youtube.com/feeds/videos.xml?channel_id=";

export async function ensureCatalogIngestionSchema(db: D1Database): Promise<void> {
  await db.prepare(`CREATE TABLE IF NOT EXISTS source_feeds (
    id INTEGER PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    channel_name TEXT NOT NULL, channel_id TEXT NOT NULL, feed_url TEXT NOT NULL UNIQUE,
    genre TEXT NOT NULL DEFAULT 'Nhạc Việt Nam', enabled INTEGER NOT NULL DEFAULT 0,
    uploads_playlist_id TEXT NOT NULL DEFAULT '', next_page_token TEXT NOT NULL DEFAULT '',
    last_checked_at TEXT, last_error TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS catalog_candidates (
    id INTEGER PRIMARY KEY, external_id TEXT NOT NULL UNIQUE,
    source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    feed_id INTEGER REFERENCES source_feeds(id) ON DELETE SET NULL,
    title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '', channel_name TEXT NOT NULL DEFAULT '',
    genre TEXT NOT NULL DEFAULT 'Nhạc Việt Nam', source_url TEXT NOT NULL,
    thumbnail_url TEXT NOT NULL DEFAULT '', external_published_at TEXT,
    embed_status TEXT NOT NULL DEFAULT 'unknown',
    status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN('pending_review','imported','rejected')),
    song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,
    discovered_at TEXT DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT
  )`).run();
  const schemaReady = await db.prepare("SELECT value FROM settings WHERE key='catalog_ingestion_schema_v1'").first<{value:string}>();
  if (schemaReady?.value !== "1") {
    try { await db.prepare("ALTER TABLE source_feeds ADD COLUMN uploads_playlist_id TEXT NOT NULL DEFAULT ''").run(); } catch { /* already exists */ }
    try { await db.prepare("ALTER TABLE source_feeds ADD COLUMN next_page_token TEXT NOT NULL DEFAULT ''").run(); } catch { /* already exists */ }
    try { await db.prepare("ALTER TABLE catalog_candidates ADD COLUMN embed_status TEXT NOT NULL DEFAULT 'unknown'").run(); } catch { /* already exists */ }
    await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
      .bind("catalog_ingestion_schema_v1","1","Schema bổ sung cho phân trang và xác minh nhúng.").run();
  }
  await db.prepare("CREATE INDEX IF NOT EXISTS source_feeds_enabled_idx ON source_feeds(enabled,id)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS catalog_candidates_status_idx ON catalog_candidates(status,discovered_at DESC)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS catalog_candidates_source_idx ON catalog_candidates(source_id,discovered_at DESC)").run();

  const bootstrap = await db.prepare("SELECT value FROM settings WHERE key='catalog_ingestion_bootstrap_v3'").first<{value:string}>();
  if (bootstrap?.value === "1") return;

  const defaults = [
    ["Nhạc Việt Nam","nhac-viet-nam","Ca khúc Việt Nam từ các nguồn được phép nhúng"],
    ["Nhạc xuân","nhac-xuan","Ca khúc mùa xuân và không khí năm mới"],
    ["Nhạc Tết","nhac-tet","Ca khúc Tết và mùa đoàn viên"],
    ["Nhạc trữ tình","nhac-tru-tinh","Nhạc trữ tình Việt Nam"],
    ["Bolero","bolero","Bolero Việt Nam"],
    ["Dân ca","dan-ca","Dân ca và âm nhạc truyền thống"],
    ["Nhạc cách mạng","nhac-cach-mang","Ca khúc cách mạng và truyền thống"],
    ["Nhạc thiếu nhi","nhac-thieu-nhi","Âm nhạc dành cho thiếu nhi"],
    ["Rap Việt","rap-viet","Rap và hip-hop Việt Nam"],
    ["Remix","remix","Các phiên bản remix được phát hành/nhúng hợp lệ"],
    ["V-Pop","v-pop","Nhạc pop Việt Nam"],
    ["Nhạc trẻ","nhac-tre","Nhạc trẻ Việt Nam"],
    ["Ballad","ballad","Nhạc ballad Việt Nam"],
    ["Acoustic","acoustic","Phiên bản acoustic"],
    ["Indie Việt","indie-viet","Âm nhạc độc lập Việt Nam"],
    ["Rock Việt","rock-viet","Rock Việt Nam"],
    ["R&B Việt","rnb-viet","R&B và Soul Việt Nam"],
    ["EDM Việt","edm-viet","Nhạc điện tử Việt Nam"],
    ["Nhạc phim","nhac-phim","Nhạc phim và nhạc chủ đề"],
    ["Nhạc không lời","nhac-khong-loi","Nhạc hòa tấu và không lời"],
    ["Lofi","lofi","Các phiên bản lofi được phát hành hợp lệ"],
    ["Nhạc quê hương","nhac-que-huong","Ca khúc về quê hương và đất nước"],
    ["Hot trend","hot-trend","Ca khúc đang được quan tâm theo thời điểm"]
  ];
  for (const [name,slug,description] of defaults) {
    await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)").bind(name,slug,description).run();
  }

  const initialSources = [
    ["Sơn Tùng M-TP Official Artist Channel","https://www.youtube.com/channel/UClyA28-01x4z60eWQ2kiNbA"],
    ["HIEUTHUHAI Official Artist Channel","https://www.youtube.com/channel/UCe8b9jSSD-bNabF4hkNN5PQ"],
    ["Phương Mỹ Chi Official Artist Channel","https://www.youtube.com/channel/UCGRIV5jOtKyAibhjBdIndZQ"],
    ["Trúc Nhân Official Artist Channel","https://www.youtube.com/channel/UC9c3qUdRWmMic4-5yTjvCNA"],
    ["ZuongZero Entertainment — Official Publisher","https://www.youtube.com/@zuongzeroentertainment"],
    ["Warner Music Vietnam","https://www.youtube.com/channel/UC_VmKwlkSgz9j-zbCxUXC2A"],
    ["VIEENT Music","https://www.youtube.com/channel/UCPo6q5-3Di04uiaGtYkafmA"],
    ["Universal Music Vietnam","https://www.youtube.com/channel/UCKFiF_01yPOFLXncHV2pX1Q"]
  ] as const;
  for (const [name,website] of initialSources) {
    await db.prepare("INSERT OR IGNORE INTO sources(name,website_url,default_license,default_license_url,verification_notes,trusted) VALUES(?,?,?,?,?,1)")
      .bind(name,website,"YouTube official embed — quyền cần xác minh theo từng video","https://www.youtube.com/t/terms",
        "Nguồn/kênh chính thức để phát hiện metadata; từng video phải được kiểm duyệt quyền trước khi xuất bản.").run();
  }

  const feedSeeds = [
    ["Sơn Tùng M-TP Official","UClyA28-01x4z60eWQ2kiNbA","Nhạc Việt Nam",0],
    ["HIEUTHUHAI","UCe8b9jSSD-bNabF4hkNN5PQ","Rap Việt",1],
    ["Phương Mỹ Chi","UCGRIV5jOtKyAibhjBdIndZQ","Nhạc Việt Nam",2],
    ["Trúc Nhân","UC9c3qUdRWmMic4-5yTjvCNA","Nhạc Việt Nam",3],
    ["Warner Music Vietnam","UC_VmKwlkSgz9j-zbCxUXC2A","Nhạc Việt Nam",5],
    ["VIEENT Music","UCPo6q5-3Di04uiaGtYkafmA","Nhạc Việt Nam",6],
    ["Universal Music Vietnam","UCKFiF_01yPOFLXncHV2pX1Q","Nhạc Việt Nam",7]
  ] as const;
  for (const [channelName,channelId,genre,sourceIndex] of feedSeeds) {
    const source = await db.prepare("SELECT id FROM sources WHERE name=?").bind(initialSources[sourceIndex][0]).first<{id:number}>();
    if (!source) continue;
    const feedUrl = YOUTUBE_FEED_PREFIX + channelId;
    await db.prepare("INSERT OR IGNORE INTO source_feeds(source_id,channel_name,channel_id,feed_url,genre,enabled) VALUES(?,?,?,?,?,1)")
      .bind(source.id,channelName,channelId,feedUrl,genre).run();
  }

  const publisher = await db.prepare("SELECT id FROM sources WHERE name=?")
    .bind("ZuongZero Entertainment — Official Publisher").first<{id:number}>();
  if (publisher) {
    await db.prepare("INSERT OR IGNORE INTO catalog_candidates (external_id,source_id,title,artist,channel_name,genre,source_url,external_published_at) VALUES(?,?,?,?,?,?,?,?)")
      .bind("GyZQVegGqD0",publisher.id,"Thành Đô","GUrbane","ZuongZero Entertainment","Hot trend",
        "https://www.youtube.com/watch?v=GyZQVegGqD0","2025-10-10").run();
  }

  const trucNhanSource = await db.prepare("SELECT id FROM sources WHERE name=?")
    .bind("Trúc Nhân Official Artist Channel").first<{id:number}>();
  if (trucNhanSource) {
    const tetCandidates = [
      ["wUPA2utaTnY","Tết Tấn Tới","Trúc Nhân","2026-01-25"],
      ["hjYOanJelUs","Vạn Sự Như Ý","Trúc Nhân","2026-01-08"],
      ["YtH1P4X-8_o","Tết Nhớ Tới Già","Trúc Nhân, HIEUTHUHAI, Bùi Công Nam","2022-12-28"]
    ];
    for (const [videoId,title,artist,publishedAt] of tetCandidates) {
      await db.prepare("INSERT OR IGNORE INTO catalog_candidates (external_id,source_id,title,artist,channel_name,genre,source_url,external_published_at) VALUES(?,?,?,?,?,?,?,?)")
        .bind(videoId,trucNhanSource.id,title,artist,"Trúc Nhân Official Artist Channel","Nhạc Tết",
          "https://www.youtube.com/watch?v="+videoId,publishedAt).run();
    }
  }
  await db.prepare("INSERT OR REPLACE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind("catalog_ingestion_bootstrap_v3","1","Danh mục nguồn, feed và thể loại khởi tạo cho hệ thống đồng bộ liên tục.").run();
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function tag(block: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = block.match(new RegExp("<" + escaped + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + escaped + ">","i"));
  return match ? decodeXml(match[1].replace(/<[^>]+>/g, "")) : "";
}

function extractEntries(xml: string): Array<{
  id: string; title: string; artist: string; published: string; thumbnail: string; embedStatus: string;
}> {
  const entries = xml.match(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/gi) ?? [];
  return entries.slice(0, 20).flatMap((entry) => {
    const id = tag(entry, "yt:videoId");
    const title = tag(entry, "title").slice(0, 200);
    const artist = tag(entry, "name").slice(0, 120);
    const published = tag(entry, "published").slice(0, 40);
    const thumb = entry.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i)?.[1] ?? "";
    if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !title) return [];
    return [{ id, title, artist, published, thumbnail: /^https:\/\//i.test(thumb) ? thumb : "", embedStatus: "unknown" }];
  });
}

export async function runCatalogIngestion(db: D1Database, apiKey = ""): Promise<{
  feeds_checked: number; candidates_added: number; errors: number;
}> {
  await ensureCatalogIngestionSchema(db);
  const feeds = await db.prepare(
    "SELECT id,source_id,channel_name,channel_id,feed_url,genre,uploads_playlist_id,next_page_token FROM source_feeds WHERE enabled=1 ORDER BY id ASC LIMIT 25"
  ).all<{
    id: number; source_id: number; channel_name: string; channel_id: string;
    feed_url: string; genre: string; uploads_playlist_id: string; next_page_token: string;
  }>();

  let checked = 0;
  let added = 0;
  let errors = 0;

  for (const feed of feeds.results) {
    checked += 1;
    try {
      // Restrict outbound requests to YouTube's documented public channel feed URL.
      if (!/^[A-Za-z0-9_-]{10,40}$/.test(feed.channel_id) ||
          feed.feed_url !== YOUTUBE_FEED_PREFIX + feed.channel_id) {
        throw new Error("Feed URL hoặc Channel ID không hợp lệ");
      }

      let entries: Array<{id:string;title:string;artist:string;published:string;thumbnail:string;embedStatus:string}> = [];
      let backfillPageToken = feed.next_page_token || "";
      let uploadsPlaylistId = feed.uploads_playlist_id || "";
      if (apiKey) {
        if (!uploadsPlaylistId) {
          const channelResponse = await fetch("https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=" + encodeURIComponent(feed.channel_id) + "&key=" + encodeURIComponent(apiKey), { signal: AbortSignal.timeout(8000) });
          if (!channelResponse.ok) throw new Error("YouTube Data API channels.list HTTP " + channelResponse.status);
          const channelData = await channelResponse.json() as { items?: Array<{contentDetails?:{relatedPlaylists?:{uploads?:string}}}> };
          uploadsPlaylistId = channelData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads || "";
          if (!uploadsPlaylistId) throw new Error("Không tìm thấy uploads playlist của kênh");
          await db.prepare("UPDATE source_feeds SET uploads_playlist_id=? WHERE id=?").bind(uploadsPlaylistId,feed.id).run();
        }
        // Backfill up to 150 public uploads per feed and run.
        for (let page = 0; page < 3; page++) {
          const query = new URLSearchParams({ part:"snippet,contentDetails", playlistId:uploadsPlaylistId, maxResults:"50", key:apiKey });
          if (page === 0) {
            // Always check the newest uploads every run, independent of the historical backfill cursor.
          } else {
            if (!backfillPageToken) break;
            query.set("pageToken",backfillPageToken);
          }
          const response = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?" + query.toString(), { signal: AbortSignal.timeout(8000) });
          if (!response.ok) throw new Error("YouTube Data API playlistItems.list HTTP " + response.status);
          const data = await response.json() as { items?: Array<{snippet?:{title?:string;channelTitle?:string;publishedAt?:string;thumbnails?:{high?:{url?:string};medium?:{url?:string}}};contentDetails?:{videoId?:string}}>; nextPageToken?:string };
          const pageEntries = (data.items || []).flatMap((row) => {
            const id = row.contentDetails?.videoId || "";
            const title = row.snippet?.title || "";
            if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !title || title === "Deleted video" || title === "Private video") return [];
            return [{ id, title:title.slice(0,200), artist:(row.snippet?.channelTitle || feed.channel_name).slice(0,120), published:(row.snippet?.publishedAt || "").slice(0,40), thumbnail:row.snippet?.thumbnails?.high?.url || row.snippet?.thumbnails?.medium?.url || "", embedStatus:"verified" }];
          });
          if (pageEntries.length) {
            const verifyUrl = "https://www.googleapis.com/youtube/v3/videos?part=status&id=" + pageEntries.map((item) => item.id).join(",") + "&key=" + encodeURIComponent(apiKey);
            const verifyResponse = await fetch(verifyUrl,{signal:AbortSignal.timeout(8000)});
            if (!verifyResponse.ok) throw new Error("YouTube Data API videos.list HTTP " + verifyResponse.status);
            const verifyData = await verifyResponse.json() as {items?:Array<{id:string;status?:{embeddable?:boolean;privacyStatus?:string}}>};
            const embeddable = new Set((verifyData.items || []).filter((item) => item.status?.embeddable === true && item.status?.privacyStatus === "public").map((item) => item.id));
            entries.push(...pageEntries.filter((item) => embeddable.has(item.id)));
          }
          if (page === 0 && !backfillPageToken) backfillPageToken = data.nextPageToken || "";
          else if (page > 0) backfillPageToken = data.nextPageToken || "";
          if (page > 0 && !backfillPageToken) break;
        }
      } else {
        const response = await fetch(feed.feed_url, { headers:{Accept:"application/atom+xml, application/xml, text/xml"}, signal:AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error("YouTube feed trả về HTTP " + response.status);
        const xml = await response.text();
        if (xml.length > 1024 * 1024) throw new Error("Feed vượt giới hạn 1 MB");
        entries = extractEntries(xml);
      }
      for (const item of entries) {
        const sourceUrl = "https://www.youtube.com/watch?v=" + item.id;
        const result = await db.prepare("INSERT OR IGNORE INTO catalog_candidates (external_id,source_id,feed_id,title,artist,channel_name,genre,source_url,thumbnail_url,external_published_at,embed_status) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(item.id,feed.source_id,feed.id,item.title,item.artist || feed.channel_name,feed.channel_name,feed.genre || "Nhạc Việt Nam",sourceUrl,item.thumbnail,item.published || null,item.embedStatus).run();
        added += result.meta.changes || 0;
      }

      await db.prepare(
        "UPDATE source_feeds SET next_page_token=?,last_checked_at=CURRENT_TIMESTAMP,last_error='',updated_at=CURRENT_TIMESTAMP WHERE id=?"
      ).bind(backfillPageToken,feed.id).run();
    } catch (error) {
      errors += 1;
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      await db.prepare(
        "UPDATE source_feeds SET last_checked_at=CURRENT_TIMESTAMP,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
      ).bind(message, feed.id).run();
      console.error("Music Hub catalog feed failed", feed.id, message);
    }
  }

  return { feeds_checked: checked, candidates_added: added, errors };
}
