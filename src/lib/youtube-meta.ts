const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

function parseYouTubePublishDate(raw: string): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^(Premiered|Streamed live on|Started streaming on|Published on)\s+/i, "")
    .replace(/(\d+)\s*thg\s*(\d+),\s*(\d{4})/i, "$3-$2-$1")
    .trim();
  const parsed = new Date(`${cleaned} UTC`);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.toISOString().slice(0, 10)} 12:00:00`;
  }
  const rel = cleaned.match(/(\d+)\s+(hour|day|week|month|year)s?\s+ago/i);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2].toLowerCase();
    const mult =
      unit === "hour"
        ? 3_600_000
        : unit === "day"
          ? 86_400_000
          : unit === "week"
            ? 7 * 86_400_000
            : unit === "month"
              ? 30 * 86_400_000
              : 365 * 86_400_000;
    return `${new Date(Date.now() - n * mult).toISOString().slice(0, 10)} 12:00:00`;
  }
  return null;
}

function parseYouTubeViewCount(raw: string): number | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export async function fetchYouTubeVideoMeta(
  youtubeId: string
): Promise<{ publishedAt: string | null; viewCount: number | null }> {
  if (!YT_ID_RE.test(youtubeId)) {
    return { publishedAt: null, viewCount: null };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${youtubeId}`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
        Cookie: "CONSENT=YES+cb.20210328-17-p0.en+FX+410",
      },
      signal: controller.signal,
    });
    if (!res.ok) return { publishedAt: null, viewCount: null };
    const html = await res.text();
    const pubRaw =
      html.match(/"publishDate":\{"simpleText":"([^"]+)"\}/)?.[1] ||
      html.match(/"dateText":\{"simpleText":"([^"]+)"\}/)?.[1] ||
      html.match(/"publishDate":"([^"]+)"/)?.[1] ||
      "";
    const viewRaw =
      html.match(/"viewCount":\{"simpleText":"([^"]+)"\}/)?.[1] ||
      html.match(/"viewCount":"(\d+)"/)?.[1] ||
      "";
    return {
      publishedAt: parseYouTubePublishDate(pubRaw),
      viewCount: parseYouTubeViewCount(viewRaw),
    };
  } catch {
    return { publishedAt: null, viewCount: null };
  } finally {
    clearTimeout(timer);
  }
}
