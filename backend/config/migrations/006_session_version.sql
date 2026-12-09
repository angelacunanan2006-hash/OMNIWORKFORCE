-- Ends old sign-ins when a password changes. Safe to run more than once.
-- The app also applies this automatically on start.
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
COMMIT;
