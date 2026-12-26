CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,salt TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'user' CHECK(role IN('user','admin')),created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
CREATE TABLE songs(id INTEGER PRIMARY KEY,title TEXT NOT NULL,artist TEXT NOT NULL,search TEXT NOT NULL,genre TEXT,source_url TEXT NOT NULL,license TEXT NOT NULL,license_url TEXT NOT NULL,attribution TEXT NOT NULL,ai_declaration TEXT NOT NULL,
r2_key TEXT UNIQUE NOT NULL,checksum TEXT UNIQUE NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,
rights_status TEXT NOT NULL DEFAULT 'pending' CHECK(rights_status IN('pending','verified','rejected')),
ai_status TEXT NOT NULL DEFAULT 'not_checked' CHECK(ai_status IN('not_checked','human_verified','ai_suspected','ai_confirmed','needs_review')),
ai_notes TEXT,reviewed_by INTEGER REFERENCES users(id),reviewed_at TEXT,published INTEGER NOT NULL DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,
CHECK(published=0 OR (rights_status='verified' AND ai_status='human_verified')));
CREATE INDEX songs_pub ON songs(published,id);
CREATE TABLE favorites(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,song_id INTEGER REFERENCES songs(id),PRIMARY KEY(user_id,song_id));
CREATE TABLE listening_history(id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,song_id INTEGER REFERENCES songs(id),played_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX hist_user ON listening_history(user_id,id);
