ALTER TABLE songs ADD COLUMN source_type TEXT NOT NULL DEFAULT 'audio' CHECK(source_type IN('audio','youtube'));
ALTER TABLE songs ADD COLUMN youtube_id TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS songs_source_type_idx ON songs(source_type, published);
