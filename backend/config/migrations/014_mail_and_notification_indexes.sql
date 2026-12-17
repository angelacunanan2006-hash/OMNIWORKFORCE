-- Indexes for the lists that are read most often (same statements as supabase-schema.sql). Safe to run more than once.
-- Notifications: each signed-in person's list is read on sign-in and again about once a minute when no live connection
-- exists (the hosted site has none). Mail: the department inbox is filtered by department and the sent list by sender.
BEGIN;
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_emails_department_created ON emails (recipient_role, created_at DESC) WHERE recipient_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_emails_sender_created ON emails (sender_id, created_at DESC);
COMMIT;
