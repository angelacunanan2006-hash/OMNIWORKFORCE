-- Signed-in devices list (same statements as supabase-schema.sql). Safe to run more than once.
-- A short device label and internet address per full sign-in, so a person can see and end their own sign-ins.
BEGIN;
CREATE TABLE IF NOT EXISTS user_sessions (
  jti             TEXT PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_version INTEGER NOT NULL,
  device          TEXT NOT NULL,
  ip              TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, created_at DESC);
COMMIT;
