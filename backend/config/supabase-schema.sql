-- OmniWorkforce — Supabase (Postgres) schema
-- Converted from config/schema.sql (SQLite). Run this in the Supabase
-- dashboard: Project → SQL Editor → New query → paste this whole file → Run.
--
-- What actually changed from the SQLite version, and why:
--   INTEGER PRIMARY KEY AUTOINCREMENT  →  BIGSERIAL PRIMARY KEY
--     Postgres's real auto-incrementing integer type — SQLite's version
--     was really just a special case of its own untyped column.
--   INTEGER REFERENCES ...             →  BIGINT REFERENCES ...
--     Foreign key columns need to match their target's real type now that
--     BIGSERIAL (a bigint underneath) is the primary key type.
--   TEXT DEFAULT CURRENT_TIMESTAMP     →  TIMESTAMPTZ DEFAULT now()
--     SQLite has no real date/time type, so timestamps were stored as
--     plain text. Postgres has an actual timestamp-with-timezone type —
--     using it means dates can be compared, sorted, and filtered
--     correctly instead of relying on lexical string ordering.
--   INTEGER DEFAULT 0 (for is_read)    →  BOOLEAN DEFAULT false
--     Same reasoning — SQLite has no boolean type, so 0/1 was a
--     workaround. Postgres has real booleans.
--   Everything else (table names, columns, CHECK constraints, relationships)
--   is unchanged — same 5 roles and permission structure.

CREATE TABLE IF NOT EXISTS users (
  id         BIGSERIAL PRIMARY KEY,
  email      TEXT UNIQUE NOT NULL,
  role       TEXT NOT NULL CHECK (role IN (
    'Admin Office', 'Recruiters & HR', 'Recruitment', 'Payroll Officers', 'Agent/Employee'
  )),
  password   TEXT NOT NULL,
  password_claimed BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_claimed BOOLEAN NOT NULL DEFAULT true;

-- Multi-factor authentication (authenticator-app TOTP). The seed is stored ENCRYPTED
-- (AES-256-GCM), recovery codes only as salted hashes, and mfa_last_step blocks code replay.
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_last_step BIGINT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_recovery JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled_at TIMESTAMPTZ;
-- Bumped whenever a password changes or an Admin resets someone's MFA; every token carries the
-- number it was issued under, so older tokens stop working at once instead of at expiry.
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_tokens_user_id_idx
  ON password_reset_tokens(user_id);

CREATE TABLE IF NOT EXISTS job_postings (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  department TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Paused', 'Closed')),
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS applicants (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT,
  phone         TEXT,
  location      TEXT,
  notes         TEXT,
  job_offer     TEXT,
  salary        TEXT,
  bpo_status    TEXT DEFAULT 'Pending Application',
  payout_status TEXT DEFAULT 'Pending Verification',
  referred_by   BIGINT REFERENCES users(id),
  job_posting_id BIGINT REFERENCES job_postings(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE applicants ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE applicants ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE applicants ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE INDEX IF NOT EXISTS applicants_job_posting_id_idx ON applicants(job_posting_id);

CREATE TABLE IF NOT EXISTS payroll_records (
  id                  BIGSERIAL PRIMARY KEY,
  applicant_id        BIGINT REFERENCES applicants(id),
  employee_code       TEXT UNIQUE,
  position            TEXT,
  department          TEXT DEFAULT 'BPO Operations',
  role_group          TEXT DEFAULT 'Employee',
  account_campaign    TEXT DEFAULT 'General Operations',
  site_location       TEXT DEFAULT 'BGC Taguig Hub',
  shift_schedule      TEXT DEFAULT 'Night Shift (9PM–6AM)',
  employment_type     TEXT DEFAULT 'Regular Full-Time',
  base_salary         TEXT,
  monthly_basic       NUMERIC(12, 2) DEFAULT 0,
  night_diff          NUMERIC(12, 2) DEFAULT 0,
  allowances          NUMERIC(12, 2) DEFAULT 0,
  bonuses             NUMERIC(12, 2) DEFAULT 0,
  sss_deduction       NUMERIC(12, 2) DEFAULT 0,
  philhealth_deduction NUMERIC(12, 2) DEFAULT 0,
  pagibig_deduction   NUMERIC(12, 2) DEFAULT 0,
  tax_withholding     NUMERIC(12, 2) DEFAULT 0,
  bank_account        TEXT DEFAULT 'BDO Payroll •••• 4012',
  tin_number          TEXT,
  sss_number          TEXT,
  philhealth_number   TEXT,
  pagibig_number      TEXT,
  sync_source         TEXT DEFAULT 'ATS Direct Sync',
  status              TEXT DEFAULT 'Auto-Synced',
  created_at          TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS department TEXT DEFAULT 'BPO Operations';
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS role_group TEXT DEFAULT 'Employee';
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS account_campaign TEXT DEFAULT 'General Operations';
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS site_location TEXT DEFAULT 'BGC Taguig Hub';
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS shift_schedule TEXT DEFAULT 'Night Shift (9PM–6AM)';
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS employment_type TEXT DEFAULT 'Regular Full-Time';
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS monthly_basic NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS night_diff NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS allowances NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS bonuses NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS sss_deduction NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS philhealth_deduction NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS pagibig_deduction NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS tax_withholding NUMERIC(12, 2) DEFAULT 0;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS bank_account TEXT DEFAULT 'BDO Payroll •••• 4012';
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS tin_number TEXT;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS sss_number TEXT;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS philhealth_number TEXT;
ALTER TABLE payroll_records ADD COLUMN IF NOT EXISTS pagibig_number TEXT;

CREATE TABLE IF NOT EXISTS payroll_runs (
  id BIGSERIAL PRIMARY KEY,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  payout_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Reviewed', 'Approved', 'Paid')),
  created_by BIGINT NOT NULL REFERENCES users(id),
  reviewed_by BIGINT REFERENCES users(id),
  approved_by BIGINT REFERENCES users(id),
  paid_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);

CREATE TABLE IF NOT EXISTS payslips (
  id BIGSERIAL PRIMARY KEY,
  payroll_run_id BIGINT NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  payroll_record_id BIGINT NOT NULL REFERENCES payroll_records(id),
  employee_code TEXT NOT NULL,
  employee_name TEXT NOT NULL,
  position TEXT,
  monthly_base_salary NUMERIC(12, 2) NOT NULL CHECK (monthly_base_salary > 0),
  basic_pay NUMERIC(12, 2) NOT NULL CHECK (basic_pay >= 0),
  earnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  deductions JSONB NOT NULL DEFAULT '[]'::jsonb,
  gross_pay NUMERIC(12, 2) NOT NULL CHECK (gross_pay >= 0),
  total_deductions NUMERIC(12, 2) NOT NULL CHECK (total_deductions >= 0),
  net_pay NUMERIC(12, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (payroll_run_id, payroll_record_id)
);

CREATE INDEX IF NOT EXISTS payroll_runs_status_idx ON payroll_runs(status);
CREATE INDEX IF NOT EXISTS payslips_payroll_run_id_idx ON payslips(payroll_run_id);
ALTER TABLE payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payslips ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS posts (
  id         BIGSERIAL PRIMARY KEY,
  author_id  BIGINT REFERENCES users(id),
  body       TEXT NOT NULL,
  image      TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reactions (
  id         BIGSERIAL PRIMARY KEY,
  post_id    BIGINT REFERENCES posts(id) ON DELETE CASCADE,
  user_id    BIGINT REFERENCES users(id),
  type       TEXT NOT NULL CHECK (type IN ('like', 'love', 'celebrate', 'insightful', 'support', 'fire')),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (post_id, user_id, type)
);

CREATE TABLE IF NOT EXISTS emails (
  id             BIGSERIAL PRIMARY KEY,
  sender_id      BIGINT REFERENCES users(id),
  recipient      TEXT NOT NULL,
  recipient_role TEXT NOT NULL CHECK (recipient_role IN (
    'Admin Office', 'Recruiters & HR', 'Recruitment', 'Payroll Officers', 'Agent/Employee'
  )),
  subject        TEXT NOT NULL,
  body           TEXT NOT NULL,
  attachments    JSONB NOT NULL DEFAULT '[]'::jsonb,
  folder         TEXT DEFAULT 'inbox',
  is_read        BOOLEAN DEFAULT false,
  created_at     TIMESTAMPTZ DEFAULT now()
);

-- A message to one person (and a reply, which goes only to whoever wrote the message). Only the sender and
-- that person can see it. A row with no recipient_id is a department message: everyone in recipient_role sees it.
-- If the person's account is deleted, their private messages go with it (they never turn into department mail).
ALTER TABLE emails ADD COLUMN IF NOT EXISTS recipient_id BIGINT REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_emails_recipient_id ON emails (recipient_id) WHERE recipient_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_emails_department_created ON emails (recipient_role, created_at DESC) WHERE recipient_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_emails_sender_created ON emails (sender_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT REFERENCES users(id),
  title       TEXT NOT NULL,
  description TEXT,
  is_read     BOOLEAN DEFAULT false,
  created_at  TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS conversations (
  id BIGSERIAL PRIMARY KEY,
  name TEXT,
  is_group BOOLEAN NOT NULL DEFAULT false,
  created_by BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((is_group AND name IS NOT NULL AND length(trim(name)) > 0) OR NOT is_group)
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS conversation_members_user_id_idx ON conversation_members(user_id);

CREATE TABLE IF NOT EXISTS messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id BIGINT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK (length(trim(body)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS messages_conversation_created_idx
  ON messages(conversation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS human_agent_status (
  user_id      BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  department   TEXT NOT NULL,
  specialty    TEXT NOT NULL,
  shift_label  TEXT NOT NULL DEFAULT 'Day Shift (8AM–5PM)',
  availability TEXT NOT NULL DEFAULT 'Online' CHECK (availability IN ('Online', 'Busy', 'Away')),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id                BIGSERIAL PRIMARY KEY,
  ticket_code       TEXT UNIQUE NOT NULL,
  requester_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_agent_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  department        TEXT NOT NULL CHECK (department IN (
    'HR & People Ops', 'Recruitment', 'Payroll & Benefits', 'Admin & IT Support'
  )),
  subject           TEXT NOT NULL,
  priority          TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal', 'High', 'Urgent')),
  status            TEXT NOT NULL DEFAULT 'Waiting' CHECK (status IN ('Waiting', 'In Progress', 'Resolved')),
  source            TEXT NOT NULL DEFAULT 'Direct' CHECK (source IN ('Direct', 'AI Escalation')),
  ai_context        TEXT,
  resolution_note   TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_requester_idx ON support_tickets(requester_id);

CREATE TABLE IF NOT EXISTS support_ticket_messages (
  id          BIGSERIAL PRIMARY KEY,
  ticket_id   BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  sender_type TEXT NOT NULL CHECK (sender_type IN ('requester', 'agent', 'system')),
  body        TEXT NOT NULL CHECK (length(trim(body)) > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_idx
  ON support_ticket_messages(ticket_id, created_at ASC);

-- ---------------------------------------------------------------------------
-- Append-only audit log: who did what, to what, when, from where.
-- No foreign keys on purpose, so the history survives deleting a user.
-- The triggers below make rows impossible to edit or delete through normal SQL.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id          BIGSERIAL PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id    BIGINT,
  actor_email TEXT,
  actor_role  TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  outcome     TEXT NOT NULL DEFAULT 'success' CHECK (outcome IN ('success', 'failure', 'denied')),
  ip          TEXT,
  user_agent  TEXT,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action, created_at DESC);

CREATE OR REPLACE FUNCTION audit_logs_block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% is not allowed)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_logs_no_update_delete ON audit_logs;
CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_block_changes();

DROP TRIGGER IF EXISTS audit_logs_no_truncate ON audit_logs;
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_block_changes();

-- ---------------------------------------------------------------------------
-- Shared rate-limit counters, so limits hold across every serverless instance.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rate_limit_hits (
  key      TEXT PRIMARY KEY,
  hits     INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_hits_reset_at ON rate_limit_hits (reset_at);

-- ---------------------------------------------------------------------------
-- BPO work queue: the day-to-day tasks a contact-centre agent works through
-- (customer queue, QA coaching, compliance training, back-office, scheduling).
-- Admin and HR assign them; whoever holds a task moves it To Do -> In Progress -> Done.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agent_tasks (
  id           BIGSERIAL PRIMARY KEY,
  assigned_to  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  category     TEXT NOT NULL DEFAULT 'Customer Queue'
    CHECK (category IN ('Customer Queue', 'Quality & Coaching', 'Training & Compliance', 'Back-office', 'Scheduling',
                        'Recruitment & Hiring', 'Payroll & Benefits', 'HR & People Ops', 'Operations & Admin')),
  priority     TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
  status       TEXT NOT NULL DEFAULT 'To Do' CHECK (status IN ('To Do', 'In Progress', 'Done')),
  due_at       TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_assignee ON agent_tasks (assigned_to, status, due_at);

-- ---------------------------------------------------------------------------
-- Files attached to Main Board announcements (PDF, Word, Excel, PowerPoint, CSV, text).
-- Pictures live in posts.image; these are the documents.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- AI assistant "ask first" cards. When the assistant wants to do something sensitive (change a role,
-- edit pay, send a message...), the exact request is saved here and the person must press Confirm.
-- Each row can be used once, only by the person it was made for, and only before it expires.
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Which named upgrade steps this database has been brought up to (see config/schemaVersion.js).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- AI assistant chat history. One row per conversation, one row per message. Written by the server
-- when a reply finishes, so a person's history cannot be forged from the browser. Attached files
-- are NOT stored: only their name, size and kind are kept, to show "you attached report.pdf".
-- ---------------------------------------------------------------------------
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

-- Signed-out sign-ins. Signing out cancels that one sign-in token on the server, not just in the browser. Only the
-- token's random id and the time it would have expired anyway are kept (no email, no role, no token). Rows are
-- removed after they expire.
CREATE TABLE IF NOT EXISTS revoked_sessions (
  jti        TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_revoked_sessions_expires ON revoked_sessions (expires_at);

-- Signed-in devices. Each full sign-in is written down so the person can see where their account is signed in and end
-- one of them: a short device label ("Chrome on Android"), the internet address it came from, and when it started and
-- ends. No token, no password, no full browser string. A sign-in is only listed while its session number still matches
-- the account's (a password change, role change, two-step reset or "sign out of all devices" ends it) and it has not
-- been signed out or expired. Rows go with the account, are removed by the retention script and by erase, and the table
-- is left out of backups.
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
