-- Additive ingestion pipeline: never deletes existing songs or source records.
CREATE TABLE IF NOT EXISTS source_feeds (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  channel_name TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  feed_url TEXT NOT NULL UNIQUE,
  genre TEXT NOT NULL DEFAULT 'Nhạc Việt Nam',
  enabled INTEGER NOT NULL DEFAULT 0,
  uploads_playlist_id TEXT NOT NULL DEFAULT '',
  next_page_token TEXT NOT NULL DEFAULT '',
  last_checked_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS source_feeds_enabled_idx ON source_feeds(enabled, id);

CREATE TABLE IF NOT EXISTS catalog_candidates (
  id INTEGER PRIMARY KEY,
  external_id TEXT NOT NULL UNIQUE,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  feed_id INTEGER REFERENCES source_feeds(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  channel_name TEXT NOT NULL DEFAULT '',
  genre TEXT NOT NULL DEFAULT 'Nhạc Việt Nam',
  source_url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL DEFAULT '',
  external_published_at TEXT,
  embed_status TEXT NOT NULL DEFAULT 'unknown',
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN('pending_review','imported','rejected')),
  song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,
  discovered_at TEXT DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS catalog_candidates_status_idx ON catalog_candidates(status, discovered_at DESC);
CREATE INDEX IF NOT EXISTS catalog_candidates_source_idx ON catalog_candidates(source_id, discovered_at DESC);

INSERT OR IGNORE INTO genres(name,slug,description) VALUES
 ('Nhạc Việt Nam','nhac-viet-nam','Ca khúc Việt Nam từ các nguồn được phép nhúng'),
 ('Nhạc xuân','nhac-xuan','Ca khúc mùa xuân và không khí năm mới'),
 ('Nhạc Tết','nhac-tet','Ca khúc Tết và mùa đoàn viên'),
 ('Nhạc trữ tình','nhac-tru-tinh','Nhạc trữ tình Việt Nam'),
 ('Bolero','bolero','Bolero Việt Nam'),
 ('Dân ca','dan-ca','Dân ca và âm nhạc truyền thống'),
 ('Nhạc cách mạng','nhac-cach-mang','Ca khúc cách mạng và truyền thống'),
 ('Nhạc thiếu nhi','nhac-thieu-nhi','Âm nhạc dành cho thiếu nhi'),
 ('Rap Việt','rap-viet','Rap và hip-hop Việt Nam'),
 ('Remix','remix','Các phiên bản remix được phát hành/nhúng hợp lệ');
