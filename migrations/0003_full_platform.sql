CREATE TABLE IF NOT EXISTS artists(
  id INTEGER PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  website_url TEXT NOT NULL DEFAULT '',
  avatar_key TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  featured INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS albums(
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  artist_id INTEGER REFERENCES artists(id) ON DELETE SET NULL,
  artist_name TEXT NOT NULL DEFAULT '',
  release_year INTEGER,
  description TEXT NOT NULL DEFAULT '',
  cover_key TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS genres(
  id INTEGER PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sources(
  id INTEGER PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  website_url TEXT NOT NULL DEFAULT '',
  default_license TEXT NOT NULL DEFAULT '',
  default_license_url TEXT NOT NULL DEFAULT '',
  verification_notes TEXT NOT NULL DEFAULT '',
  trusted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS copyright_reports(
  id INTEGER PRIMARY KEY,
  song_id INTEGER REFERENCES songs(id) ON DELETE SET NULL,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reporter_email TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  details TEXT NOT NULL,
  evidence_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','reviewing','resolved','dismissed')),
  resolution_notes TEXT NOT NULL DEFAULT '',
  resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings(
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs(
  id INTEGER PRIMARY KEY,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','suspended'));
ALTER TABLE users ADD COLUMN updated_at TEXT;

ALTER TABLE playlists ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE playlists ADD COLUMN updated_at TEXT;

ALTER TABLE songs ADD COLUMN artist_id INTEGER REFERENCES artists(id) ON DELETE SET NULL;
ALTER TABLE songs ADD COLUMN album_id INTEGER REFERENCES albums(id) ON DELETE SET NULL;
ALTER TABLE songs ADD COLUMN source_id INTEGER REFERENCES sources(id) ON DELETE SET NULL;
ALTER TABLE songs ADD COLUMN duration INTEGER NOT NULL DEFAULT 0;
ALTER TABLE songs ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE songs ADD COLUMN cover_key TEXT NOT NULL DEFAULT '';
ALTER TABLE songs ADD COLUMN play_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE songs ADD COLUMN updated_at TEXT;

CREATE INDEX IF NOT EXISTS songs_artist_idx ON songs(artist_id, published);
CREATE INDEX IF NOT EXISTS songs_album_idx ON songs(album_id, published);
CREATE INDEX IF NOT EXISTS songs_genre_idx ON songs(genre, published);
CREATE INDEX IF NOT EXISTS songs_plays_idx ON songs(published, play_count DESC);
CREATE INDEX IF NOT EXISTS reports_status_idx ON copyright_reports(status, id DESC);
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_logs(id DESC);

INSERT OR IGNORE INTO settings(key, value, description) VALUES
  ('site_name', 'Music Hub', 'Tên hiển thị của nền tảng'),
  ('site_tagline', 'Nghe nhạc trực tuyến, không quảng cáo', 'Khẩu hiệu ngắn hiển thị ở trang chủ'),
  ('site_notice', '', 'Thông báo ngắn đầu trang (để trống nếu không dùng)'),
  ('allow_registration', '1', 'Cho phép người dùng tự đăng ký tài khoản mới'),
  ('max_upload_mb', '15', 'Dung lượng tối đa mỗi tệp âm thanh (MB)'),
  ('default_page_size', '20', 'Số bài hát mỗi trang ở thư viện'),
  ('contact_email', '', 'Email liên hệ và tiếp nhận phản hồi'),
  ('ios_store_url', 'https://apps.apple.com/', 'Liên kết ứng dụng trên App Store (iOS)'),
  ('android_store_url', 'https://play.google.com/store', 'Liên kết ứng dụng trên CH Play (Android)'),
  ('footer_text', 'Music Hub - Không gian nghe nhạc trực tuyến dành cho mọi thiết bị.', 'Nội dung chân trang');
