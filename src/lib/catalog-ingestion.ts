const YOUTUBE_FEED_PREFIX = "https://www.youtube.com/feeds/videos.xml?channel_id=";

export async function ensureCatalogIngestionSchema(db: D1Database): Promise<void> {
  await db.prepare(`CREATE TABLE IF NOT EXISTS source_feeds (
    id INTEGER PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    channel_name TEXT NOT NULL, channel_id TEXT NOT NULL, feed_url TEXT NOT NULL UNIQUE,
    genre TEXT NOT NULL DEFAULT 'Nhạc Việt Nam', enabled INTEGER NOT NULL DEFAULT 0,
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
    status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN('pending_review','imported','rejected')),
    song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,
    discovered_at TEXT DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT
  )`).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS source_feeds_enabled_idx ON source_feeds(enabled,id)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS catalog_candidates_status_idx ON catalog_candidates(status,discovered_at DESC)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS catalog_candidates_source_idx ON catalog_candidates(source_id,discovered_at DESC)").run();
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
    ["Remix","remix","Các phiên bản remix được phát hành/nhúng hợp lệ"]
  ];
  for (const [name,slug,description] of defaults) {
    await db.prepare("INSERT OR IGNORE INTO genres(name,slug,description) VALUES(?,?,?)").bind(name,slug,description).run();
  }

  // Initial, verifiable Official Artist Channel feeds. New videos still enter review only.
  const initialSources = [
    ["Sơn Tùng M-TP Official Artist Channel","https://www.youtube.com/channel/UClyA28-01x4z60eWQ2kiNbA"],
    ["HIEUTHUHAI Official Artist Channel","https://www.youtube.com/channel/UCe8b9jSSD-bNabF4hkNN5PQ"],
    ["ZuongZero Entertainment — Official Publisher","https://www.youtube.com/@zuongzeroentertainment"]
  ];
  for (const [name,website] of initialSources) {
    await db.prepare(
      "INSERT OR IGNORE INTO sources(name,website_url,default_license,default_license_url,verification_notes,trusted) VALUES(?,?,?,?,?,1)"
    ).bind(name,website,"YouTube official embed — quyền cần xác minh theo từng video","https://www.youtube.com/t/terms",
      "Nguồn/kênh chính thức được đăng ký để phát hiện metadata. Không mặc định cấp quyền khai thác; từng video phải được kiểm duyệt trước khi xuất bản.").run();
  }
  const feedSeeds = [
    ["Sơn Tùng M-TP Official","UClyA28-01x4z60eWQ2kiNbA","Nhạc Việt Nam"],
    ["HIEUTHUHAI","UCe8b9jSSD-bNabF4hkNN5PQ","Rap Việt"]
  ];
  for (const [channelName,channelId,genre] of feedSeeds) {
    const source = await db.prepare("SELECT id FROM sources WHERE name=?").bind(
      channelName === "Sơn Tùng M-TP Official" ? initialSources[0][0] : initialSources[1][0]
    ).first<{id:number}>();
    if (!source) continue;
    const feedUrl = YOUTUBE_FEED_PREFIX + channelId;
    await db.prepare(
      "INSERT OR IGNORE INTO source_feeds(source_id,channel_name,channel_id,feed_url,genre,enabled) VALUES(?,?,?,?,?,1)"
    ).bind(source.id,channelName,channelId,feedUrl,genre).run();
  }

  // Explicitly requested hot-trend song; held for manual rights review.
  const publisher = await db.prepare(
    "SELECT id FROM sources WHERE name=?"
  ).bind("ZuongZero Entertainment — Official Publisher").first<{id:number}>();
  if (publisher) {
    await db.prepare(
      `INSERT OR IGNORE INTO catalog_candidates
       (external_id,source_id,title,artist,channel_name,genre,source_url,external_published_at)
       VALUES(?,?,?,?,?,?,?,?)`
    ).bind("GyZQVegGqD0",publisher.id,"Thành Đô","GUrbane","ZuongZero Entertainment",
      "Hot trend","https://www.youtube.com/watch?v=GyZQVegGqD0","2025-10-10").run();
  }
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
  id: string; title: string; artist: string; published: string; thumbnail: string;
}> {
  const entries = xml.match(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/gi) ?? [];
  return entries.slice(0, 20).flatMap((entry) => {
    const id = tag(entry, "yt:videoId");
    const title = tag(entry, "title").slice(0, 200);
    const artist = tag(entry, "name").slice(0, 120);
    const published = tag(entry, "published").slice(0, 40);
    const thumb = entry.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i)?.[1] ?? "";
    if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !title) return [];
    return [{ id, title, artist, published, thumbnail: /^https:\/\//i.test(thumb) ? thumb : "" }];
  });
}

export async function runCatalogIngestion(db: D1Database): Promise<{
  feeds_checked: number; candidates_added: number; errors: number;
}> {
  await ensureCatalogIngestionSchema(db);
  const feeds = await db.prepare(
    "SELECT id,source_id,channel_name,channel_id,feed_url,genre FROM source_feeds WHERE enabled=1 ORDER BY id ASC LIMIT 25"
  ).all<{
    id: number; source_id: number; channel_name: string; channel_id: string;
    feed_url: string; genre: string;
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

      const response = await fetch(feed.feed_url, {
        headers: { Accept: "application/atom+xml, application/xml, text/xml" },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error("YouTube feed trả về HTTP " + response.status);
      const xml = await response.text();
      if (xml.length > 1024 * 1024) throw new Error("Feed vượt giới hạn 1 MB");
      const entries = extractEntries(xml);

      for (const item of entries) {
        const sourceUrl = "https://www.youtube.com/watch?v=" + item.id;
        const result = await db.prepare(
          `INSERT OR IGNORE INTO catalog_candidates
           (external_id,source_id,feed_id,title,artist,channel_name,genre,source_url,thumbnail_url,external_published_at)
           VALUES(?,?,?,?,?,?,?,?,?,?)`
        ).bind(
          item.id, feed.source_id, feed.id, item.title,
          item.artist || feed.channel_name, feed.channel_name, feed.genre || "Nhạc Việt Nam",
          sourceUrl, item.thumbnail, item.published || null
        ).run();
        added += result.meta.changes || 0;
      }

      await db.prepare(
        "UPDATE source_feeds SET last_checked_at=CURRENT_TIMESTAMP,last_error='',updated_at=CURRENT_TIMESTAMP WHERE id=?"
      ).bind(feed.id).run();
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
