// A small ledger of which named upgrade steps this database has been brought up to.
//
// The schema file is written so it can be applied again and again, and every start applies it. Each
// start then records, once, the named steps the running code knows about. That gives two things:
//   - "what version is this database on?" has an answer (shown by `npm run db:check` and /api/ready);
//   - if the code is rolled back to an older version than the database, that is noticed and logged
//     instead of going unnoticed.
// To add an upgrade: add its SQL to supabase-schema.sql (and a file in migrations/), then add one line here.

export const SCHEMA_STEPS = [
  { version: 1, name: "001_job_postings_and_messenger" },
  { version: 2, name: "002_payroll_runs_and_payslips" },
  { version: 3, name: "003_login_lockout" },
  { version: 4, name: "004_password_reset" },
  { version: 5, name: "005_mfa_audit_rate_limit" },
  { version: 6, name: "006_session_version" },
  { version: 7, name: "007_agent_tasks" },
  { version: 8, name: "008_post_attachments" },
  { version: 9, name: "009_ai_approvals" },
  { version: 10, name: "010_schema_migrations" },
  { version: 11, name: "011_ai_conversations" },
  { version: 12, name: "012_revoked_sessions" },
  { version: 13, name: "013_direct_emails" },
  { version: 14, name: "014_mail_and_notification_indexes" },
  { version: 15, name: "015_signed_in_devices" },
];

export const EXPECTED_SCHEMA_VERSION = SCHEMA_STEPS[SCHEMA_STEPS.length - 1].version;

/** Writes down the steps this code knows about. Safe to repeat. */
export async function recordSchemaSteps(queryable) {
  for (const { version, name } of SCHEMA_STEPS) {
    await queryable.query("INSERT INTO schema_migrations (version, name) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING", [version, name]);
  }
}

/** The highest step recorded in the database, or 0 if none (or the ledger does not exist yet). */
export async function currentSchemaVersion(queryable) {
  try {
    const { rows } = await queryable.query("SELECT COALESCE(MAX(version), 0)::int AS v FROM schema_migrations");
    return rows[0].v;
  } catch {
    return 0;
  }
}

/** Compares the database with this code. `newer` means the database was upgraded by a later release. */
export async function checkSchemaVersion(queryable) {
  const version = await currentSchemaVersion(queryable);
  return { version, expected: EXPECTED_SCHEMA_VERSION, ok: version === EXPECTED_SCHEMA_VERSION, newer: version > EXPECTED_SCHEMA_VERSION };
}
