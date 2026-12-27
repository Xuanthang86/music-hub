-- Real visitor & pageview analytics (no raw IP storage; monthly-salted SHA-256 hash)
CREATE TABLE IF NOT EXISTS page_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visit_date TEXT NOT NULL,
  path TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  device_type TEXT NOT NULL DEFAULT 'desktop',
  referrer_host TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS page_visits_date_idx ON page_visits(visit_date);
CREATE INDEX IF NOT EXISTS page_visits_path_idx ON page_visits(visit_date, path);
CREATE INDEX IF NOT EXISTS page_visits_visitor_idx ON page_visits(visit_date, visitor_hash);
