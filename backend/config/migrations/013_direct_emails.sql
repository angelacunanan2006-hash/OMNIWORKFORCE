-- Private messages (same statements as the emails section of supabase-schema.sql). Safe to run more than once.
-- A message to one person, and a reply (which goes only to whoever wrote the message), is seen only by the sender and
-- that person. A row with no recipient_id is a department message, seen by everyone in recipient_role as before.
-- If the person's account is deleted, their private messages go with it (they never turn into department mail).
BEGIN;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS recipient_id BIGINT REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_emails_recipient_id ON emails (recipient_id) WHERE recipient_id IS NOT NULL;
COMMIT;
