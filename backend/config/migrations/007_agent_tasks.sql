-- BPO work queue for Agent/Employee accounts. Safe to run more than once.
-- The app also applies this automatically on start.
BEGIN;
CREATE TABLE IF NOT EXISTS agent_tasks (
  id           BIGSERIAL PRIMARY KEY,
  assigned_to  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  category     TEXT NOT NULL DEFAULT 'Customer Queue'
    CHECK (category IN ('Customer Queue', 'Quality & Coaching', 'Training & Compliance', 'Back-office', 'Scheduling')),
  priority     TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
  status       TEXT NOT NULL DEFAULT 'To Do' CHECK (status IN ('To Do', 'In Progress', 'Done')),
  due_at       TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_assignee ON agent_tasks (assigned_to, status, due_at);
COMMIT;
