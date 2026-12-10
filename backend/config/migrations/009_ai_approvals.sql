-- AI assistant "ask first" cards (same statements as the end of supabase-schema.sql).
CREATE TABLE IF NOT EXISTS ai_approvals (
  id         TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tool       TEXT NOT NULL,
  args       JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ai_approvals_user_status ON ai_approvals (user_id, status);
