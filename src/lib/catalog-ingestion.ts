const YOUTUBE_FEED_PREFIX = "https://www.youtube.com/feeds/videos.xml?channel_id=";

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
  const entries = xml.match(/<entry(?:\\s[^>]*)?>[\\s\\S]*?<\\/entry>/gi) ?? [];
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
