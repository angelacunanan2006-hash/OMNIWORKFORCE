-- Document attachments for Main Board announcements. Safe to run more than once.
-- The app also applies this automatically on start.
BEGIN;
CREATE TABLE IF NOT EXISTS post_attachments (
  id         BIGSERIAL PRIMARY KEY,
  post_id    BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  file_name  TEXT NOT NULL,
  mime_type  TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data       BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_post_attachments_post ON post_attachments (post_id);
COMMIT;
