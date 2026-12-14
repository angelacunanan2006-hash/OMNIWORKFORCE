-- AI assistant chat history (same statements as the end of supabase-schema.sql).
-- AI assistant chat history. One row per conversation, one row per message. Written by the server
-- when a reply finishes, so a person's history cannot be forged from the browser. Attached files
-- are NOT stored: only their name, size and kind are kept, to show "you attached report.pdf".
CREATE TABLE IF NOT EXISTS ai_conversations (
  id         TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_user_updated ON ai_conversations (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai_conversation_messages (
  id              BIGSERIAL PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user', 'agent')),
  body            TEXT NOT NULL,
  actions         JSONB NOT NULL DEFAULT '[]'::jsonb,
  follow_ups      JSONB NOT NULL DEFAULT '[]'::jsonb,
  attachments     JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_conversation_messages_conv ON ai_conversation_messages (conversation_id, id);
