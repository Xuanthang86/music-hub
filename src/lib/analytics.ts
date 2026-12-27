import { hex } from "./helpers.ts";

const VN_OFFSET_MS = 7 * 3600_000;
const RETENTION_DAYS = 90;
const ALLOWED_PATH_PREFIXES = new Set([
  "",
  "explore",
  "songs",
  "artists",
  "albums",
  "genres",
  "library",
  "playlists",
  "favorites",
  "history",
  "queue",
  "account",
]);

let schemaReady = false;

export async function ensureAnalyticsSchema(db: D1Database): Promise<void> {
  if (schemaReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS page_visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        visit_date TEXT NOT NULL,
        path TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        device_type TEXT NOT NULL DEFAULT 'desktop',
        referrer_host TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    )
    .run();
  await db.prepare("CREATE INDEX IF NOT EXISTS page_visits_date_idx ON page_visits(visit_date)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS page_visits_path_idx ON page_visits(visit_date, path)").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS page_visits_visitor_idx ON page_visits(visit_date, visitor_hash)").run();
  schemaReady = true;
}

export function vnDateString(ts = Date.now()): string {
  return new Date(ts + VN_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function sanitizeVisitPath(rawPath: unknown, rawSearch?: unknown): string | null {
  const p = String(rawPath ?? "/").trim().slice(0, 160);
  if (!p.startsWith("/")) return null;
  const clean = p.split(/[?#]/)[0].replace(/\/+/g, "/").replace(/\/+$/, "") || "/";
  const parts = clean.slice(1).split("/").filter(Boolean);
  const head = (parts[0] || "").toLowerCase();

  if (head === "admin" || head === "api") return null;
  if (!ALLOWED_PATH_PREFIXES.has(head)) return "/";

  let normalized = "/";
  if (parts.length === 1) {
    normalized = `/${head}`;
  } else if (parts.length >= 2) {
    const second = parts[1];
    normalized = /^\d+$/.test(second) ? `/${head}/${second}` : `/${head}`;
  }

  if (head === "explore" && rawSearch) {
    const qs = new URLSearchParams(String(rawSearch).slice(0, 200));
    const src = qs.get("source");
    if (src === "audio") normalized = "/explore?source=audio";
  }

  return normalized.slice(0, 120);
}

export function detectDeviceType(userAgent: string): "mobile" | "tablet" | "desktop" {
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|(android(?!.*mobile))/.test(ua)) return "tablet";
  if (/iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|iemobile|mobile/.test(ua)) {
    return "mobile";
  }
  return "desktop";
}

export function extractReferrerHost(raw: unknown, currentOrigin: string): string {
  const s = String(raw ?? "").trim().slice(0, 400);
  if (!s) return "";
  try {
    const refUrl = new URL(s);
    if (refUrl.protocol !== "https:" && refUrl.protocol !== "http:") return "";
    const curHost = new URL(currentOrigin).hostname.toLowerCase();
    const refHost = refUrl.hostname.toLowerCase().replace(/^www\./, "");
    if (!refHost || refHost === curHost.replace(/^www\./, "")) return "";
    return refHost.slice(0, 80);
  } catch {
    return "";
  }
}

async function getMonthlySalt(db: D1Database, monthKey: string): Promise<string> {
  const settingKey = `analytics_salt_${monthKey}`;
  const existing = await db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(settingKey)
    .first<{ value: string }>();
  if (existing?.value) return existing.value;

  const salt = crypto.randomUUID() + crypto.randomUUID();
  await db
    .prepare("INSERT OR IGNORE INTO settings(key,value,description) VALUES(?,?,?)")
    .bind(settingKey, salt, "Khóa ẩn danh hóa thống kê lượt truy cập theo tháng.")
    .run();

  // Remove salts from previous months opportunistically
  await db
    .prepare("DELETE FROM settings WHERE key LIKE 'analytics_salt_%' AND key <> ?")
    .bind(settingKey)
    .run()
    .catch(() => {});

  const saved = await db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(settingKey)
    .first<{ value: string }>();
  return saved?.value || salt;
}

export async function recordPageVisit(
  db: D1Database,
  req: Request,
  me: User | null,
  payload: { path?: unknown; search?: unknown; referrer?: unknown },
  currentOrigin: string
): Promise<boolean> {
  await ensureAnalyticsSchema(db);
  const path = sanitizeVisitPath(payload.path, payload.search);
  if (!path) return false;

  const visitDate = vnDateString();
  const monthKey = visitDate.slice(0, 7);
  const ip = (req.headers.get("CF-Connecting-IP") || "local").slice(0, 64);
  const ua = (req.headers.get("User-Agent") || "").slice(0, 300);
  const salt = await getMonthlySalt(db, monthKey);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${ip}|${ua}|${monthKey}|${salt}`)
  );
  const visitorHash = hex(digest).slice(0, 32);
  const deviceType = detectDeviceType(ua);
  const referrerHost = extractReferrerHost(payload.referrer, currentOrigin);

  await db
    .prepare(
      "INSERT INTO page_visits(visit_date,path,visitor_hash,user_id,device_type,referrer_host) VALUES(?,?,?,?,?,?)"
    )
    .bind(visitDate, path, visitorHash, me?.id ?? null, deviceType, referrerHost)
    .run();

  // Opportunistic retention cleanup (~2% of writes)
  if (Math.random() < 0.02) {
    const cutoff = addDays(visitDate, -RETENTION_DAYS);
    await db
      .prepare("DELETE FROM page_visits WHERE visit_date < ?")
      .bind(cutoff)
      .run()
      .catch(() => {});
  }

  return true;
}

export async function getVisitSummaryCounts(db: D1Database): Promise<{
  visits_today: number;
  unique_visitors_today: number;
  visits_7d: number;
  unique_visitors_7d: number;
  total_visits: number;
}> {
  await ensureAnalyticsSchema(db);
  const today = vnDateString();
  const start7 = addDays(today, -6);

  const row = await db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM page_visits WHERE visit_date = ?1) AS visits_today,
        (SELECT COUNT(DISTINCT visitor_hash) FROM page_visits WHERE visit_date = ?1) AS unique_visitors_today,
        (SELECT COUNT(*) FROM page_visits WHERE visit_date >= ?2) AS visits_7d,
        (SELECT COUNT(DISTINCT visitor_hash) FROM page_visits WHERE visit_date >= ?2) AS unique_visitors_7d,
        (SELECT COUNT(*) FROM page_visits) AS total_visits`
    )
    .bind(today, start7)
    .first<{
      visits_today: number;
      unique_visitors_today: number;
      visits_7d: number;
      unique_visitors_7d: number;
      total_visits: number;
    }>();

  return {
    visits_today: Number(row?.visits_today ?? 0),
    unique_visitors_today: Number(row?.unique_visitors_today ?? 0),
    visits_7d: Number(row?.visits_7d ?? 0),
    unique_visitors_7d: Number(row?.unique_visitors_7d ?? 0),
    total_visits: Number(row?.total_visits ?? 0),
  };
}

export function isValidDateStr(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function diffDaysInclusive(startStr: string, endStr: string): number {
  const [sy, sm, sd] = startStr.split("-").map(Number);
  const [ey, em, ed] = endStr.split("-").map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.floor((e - s) / 86_400_000) + 1;
}

export async function getVisitAnalytics(
  db: D1Database,
  opts: { days?: number; from?: string; to?: string } = {}
) {
  await ensureAnalyticsSchema(db);
  const today = vnDateString();
  const start7 = addDays(today, -6);

  let startDate: string;
  let endDate: string;
  let isCustomRange = false;

  if (opts.from && opts.to && isValidDateStr(opts.from) && isValidDateStr(opts.to)) {
    startDate = opts.from;
    endDate = opts.to;
    isCustomRange = true;
  } else {
    const presetDays = opts.days === 7 || opts.days === 30 ? opts.days : 14;
    endDate = today;
    startDate = addDays(today, -(presetDays - 1));
  }

  const days = Math.max(1, Math.min(RETENTION_DAYS, diffDaysInclusive(startDate, endDate)));

  const [summary, rangeStats, dailyRows, topPages, devices, referrers] = await Promise.all([
    getVisitSummaryCounts(db),
    db
      .prepare(
        `SELECT
          COUNT(*) AS visits,
          COUNT(DISTINCT visitor_hash) AS unique_visitors,
          COUNT(CASE WHEN user_id IS NOT NULL THEN 1 END) AS logged_in_visits
         FROM page_visits
         WHERE visit_date >= ?1 AND visit_date <= ?2`
      )
      .bind(startDate, endDate)
      .first<{ visits: number; unique_visitors: number; logged_in_visits: number }>(),
    db
      .prepare(
        `SELECT visit_date AS date, COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS unique_visitors
         FROM page_visits
         WHERE visit_date >= ?1 AND visit_date <= ?2
         GROUP BY visit_date
         ORDER BY visit_date ASC`
      )
      .bind(startDate, endDate)
      .all<{ date: string; visits: number; unique_visitors: number }>(),
    db
      .prepare(
        `SELECT path, COUNT(*) AS visits, COUNT(DISTINCT visitor_hash) AS unique_visitors
         FROM page_visits
         WHERE visit_date >= ?1 AND visit_date <= ?2
         GROUP BY path
         ORDER BY visits DESC, path ASC
         LIMIT 10`
      )
      .bind(startDate, endDate)
      .all<{ path: string; visits: number; unique_visitors: number }>(),
    db
      .prepare(
        `SELECT device_type, COUNT(*) AS visits
         FROM page_visits
         WHERE visit_date >= ?1 AND visit_date <= ?2
         GROUP BY device_type
         ORDER BY visits DESC`
      )
      .bind(startDate, endDate)
      .all<{ device_type: string; visits: number }>(),
    db
      .prepare(
        `SELECT referrer_host AS host, COUNT(*) AS visits
         FROM page_visits
         WHERE visit_date >= ?1 AND visit_date <= ?2
         GROUP BY referrer_host
         ORDER BY visits DESC
         LIMIT 8`
      )
      .bind(startDate, endDate)
      .all<{ host: string; visits: number }>(),
  ]);

  const byDate = new Map<string, { visits: number; unique_visitors: number }>();
  for (const r of dailyRows.results || []) {
    byDate.set(r.date, {
      visits: Number(r.visits || 0),
      unique_visitors: Number(r.unique_visitors || 0),
    });
  }

  const daily: { date: string; visits: number; unique_visitors: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(startDate, i);
    const entry = byDate.get(d);
    daily.push({
      date: d,
      visits: entry?.visits ?? 0,
      unique_visitors: entry?.unique_visitors ?? 0,
    });
  }

  return {
    days,
    is_custom: isCustomRange,
    today_date: today,
    start_date: startDate,
    end_date: endDate,
    start_7d_date: start7,
    today: {
      visits: summary.visits_today,
      unique_visitors: summary.unique_visitors_today,
    },
    last_7_days: {
      visits: summary.visits_7d,
      unique_visitors: summary.unique_visitors_7d,
    },
    range: {
      visits: Number(rangeStats?.visits ?? 0),
      unique_visitors: Number(rangeStats?.unique_visitors ?? 0),
      logged_in_visits: Number(rangeStats?.logged_in_visits ?? 0),
    },
    total_visits: summary.total_visits,
    daily,
    top_pages: (topPages.results || []).map((r) => ({
      path: r.path,
      visits: Number(r.visits || 0),
      unique_visitors: Number(r.unique_visitors || 0),
    })),
    devices: (devices.results || []).map((r) => ({
      device_type: r.device_type,
      visits: Number(r.visits || 0),
    })),
    referrers: (referrers.results || []).map((r) => ({
      host: r.host || "Trực tiếp",
      visits: Number(r.visits || 0),
    })),
  };
}
