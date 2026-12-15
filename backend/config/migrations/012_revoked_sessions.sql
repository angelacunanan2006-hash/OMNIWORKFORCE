-- Signed-out sign-ins (same statements as the end of supabase-schema.sql).
-- Signing out cancels that one sign-in token on the server, not just in the browser. Only the token's random id and
-- the time it would have expired anyway are kept (no email, no role, no token). Rows are removed after they expire.
CREATE TABLE IF NOT EXISTS revoked_sessions (
  jti        TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_revoked_sessions_expires ON revoked_sessions (expires_at);
