/**
 * Looking after one person's data: a copy of what the system holds about them (export), and removal
 * of what identifies them (erase).
 *
 * "Person" means an email address. It can match a staff login, a job applicant record, or both
 * (an employee who was hired from an application has both).
 *
 * Erase does NOT delete rows. Payroll amounts are financial records the company must keep, and
 * other rows point at the person, so deleting would either fail or tear holes in the history.
 * Instead everything that identifies the person is blanked or replaced (name, email, phone, address,
 * notes, government and bank numbers, their private messages) and their login is locked forever.
 * What is deliberately kept is listed in KEPT_ON_ERASE and in docs/privacy.md.
 *
 * Both actions are for the Admin Office only and are written to the audit log (counts only, never
 * the person's data).
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import db from "../config/db.js";
import { ROLES } from "../constants/roles.js";

export const ERASED_NAME = "Erased person";
export const REMOVED_TEXT = "[removed]";
const LOCKED_FOREVER = "9999-12-31T00:00:00Z";
const AUDIT_ROW_LIMIT = 2000;

export const KEPT_ON_ERASE = [
  "Payroll amounts, payslip totals and employee codes (financial records kept for the legal retention period)",
  "Audit log entries (append-only by design; they keep the account's old email and IP address)",
  "Emails and Main Board announcements the person sent (company records; the sender now shows as erased)",
  "Tasks assigned to the person (work records)",
];

const normalise = (email) => String(email ?? "").trim().toLowerCase();

async function findSubject(queryable, email) {
  const [users, applicants] = await Promise.all([
    queryable.query("SELECT id, email, role FROM users WHERE lower(btrim(email)) = $1 ORDER BY id", [email]),
    queryable.query("SELECT id FROM applicants WHERE lower(btrim(email)) = $1 ORDER BY id", [email]),
  ]);
  return {
    users: users.rows,
    userIds: users.rows.map((row) => row.id),
    applicantIds: applicants.rows.map((row) => row.id),
  };
}

const count = async (queryable, sql, params) => (await queryable.query(sql, params)).rows[0].n;

async function countsFor(queryable, { userIds, applicantIds }) {
  const q = (sql, params) => count(queryable, sql, params);
  return {
    accounts: userIds.length,
    applications: applicantIds.length,
    payroll_records: await q("SELECT COUNT(*)::int AS n FROM payroll_records WHERE applicant_id = ANY($1::bigint[])", [applicantIds]),
    payslips: await q(
      `SELECT COUNT(*)::int AS n FROM payslips WHERE payroll_record_id IN
         (SELECT id FROM payroll_records WHERE applicant_id = ANY($1::bigint[]))`,
      [applicantIds]
    ),
    messenger_messages: await q("SELECT COUNT(*)::int AS n FROM messages WHERE sender_id = ANY($1::bigint[])", [userIds]),
    support_tickets: await q("SELECT COUNT(*)::int AS n FROM support_tickets WHERE requester_id = ANY($1::bigint[])", [userIds]),
    support_messages: await q("SELECT COUNT(*)::int AS n FROM support_ticket_messages WHERE sender_id = ANY($1::bigint[])", [userIds]),
    notifications: await q("SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = ANY($1::bigint[])", [userIds]),
    ai_chats: await q("SELECT COUNT(*)::int AS n FROM ai_conversations WHERE user_id = ANY($1::bigint[])", [userIds]),
    signed_in_devices: await q("SELECT COUNT(*)::int AS n FROM user_sessions WHERE user_id = ANY($1::bigint[])", [userIds]),
  };
}

/** Everything the system holds about this person, as plain data. Secrets are never included. */
export async function exportPersonalData(rawEmail) {
  const email = normalise(rawEmail);
  const subject = await findSubject(db, email);
  if (!subject.users.length && !subject.applicantIds.length) return null;
  const { userIds, applicantIds } = subject;
  const rows = async (sql, params) => (await db.query(sql, params)).rows;

  return {
    format: "omniworkforce-personal-data",
    exportedAt: new Date().toISOString(),
    subjectEmail: email,
    accounts: await rows(
      "SELECT id, email, role, created_at, mfa_enabled, mfa_enabled_at FROM users WHERE id = ANY($1::bigint[]) ORDER BY id",
      [userIds]
    ),
    applications: await rows(
      `SELECT a.*, jp.title AS posting_title FROM applicants a LEFT JOIN job_postings jp ON jp.id = a.job_posting_id
        WHERE a.id = ANY($1::bigint[]) ORDER BY a.id`,
      [applicantIds]
    ),
    payroll_records: await rows("SELECT * FROM payroll_records WHERE applicant_id = ANY($1::bigint[]) ORDER BY id", [applicantIds]),
    payslips: await rows(
      `SELECT * FROM payslips WHERE payroll_record_id IN (SELECT id FROM payroll_records WHERE applicant_id = ANY($1::bigint[])) ORDER BY id`,
      [applicantIds]
    ),
    messenger_messages: await rows("SELECT id, conversation_id, body, created_at FROM messages WHERE sender_id = ANY($1::bigint[]) ORDER BY id", [userIds]),
    emails_sent: await rows(
      `SELECT id, recipient_role, subject, body, created_at,
              (SELECT COALESCE(jsonb_agg(f->>'name'), '[]'::jsonb) FROM jsonb_array_elements(attachments) f) AS attachment_names
         FROM emails WHERE sender_id = ANY($1::bigint[]) ORDER BY id`,
      [userIds]
    ),
    announcements: await rows(
      "SELECT id, body, created_at, (image IS NOT NULL) AS has_picture FROM posts WHERE author_id = ANY($1::bigint[]) ORDER BY id",
      [userIds]
    ),
    notifications: await rows("SELECT id, title, description, is_read, created_at FROM notifications WHERE user_id = ANY($1::bigint[]) ORDER BY id", [userIds]),
    support_tickets: await rows(
      "SELECT id, ticket_code, department, subject, priority, status, source, ai_context, resolution_note, created_at FROM support_tickets WHERE requester_id = ANY($1::bigint[]) ORDER BY id",
      [userIds]
    ),
    support_messages: await rows(
      "SELECT id, ticket_id, sender_type, body, created_at FROM support_ticket_messages WHERE sender_id = ANY($1::bigint[]) ORDER BY id",
      [userIds]
    ),
    signed_in_devices: await rows(
      "SELECT device, ip, created_at AS signed_in_at, expires_at FROM user_sessions WHERE user_id = ANY($1::bigint[]) ORDER BY created_at",
      [userIds]
    ),
    ai_chat_history: await rows(
      `SELECT c.id AS chat_id, c.title, c.created_at AS chat_started, m.role, m.body, m.attachments AS attachment_names_and_sizes, m.created_at
         FROM ai_conversations c JOIN ai_conversation_messages m ON m.conversation_id = c.id
        WHERE c.user_id = ANY($1::bigint[]) ORDER BY c.created_at, m.id`,
      [userIds]
    ),
    assigned_tasks: await rows(
      "SELECT id, title, description, category, priority, status, due_at, created_at, completed_at FROM agent_tasks WHERE assigned_to = ANY($1::bigint[]) ORDER BY id",
      [userIds]
    ),
    activity_log: await rows(
      `SELECT created_at, action, entity_type, entity_id, outcome, ip FROM audit_logs
        WHERE actor_id = ANY($1::bigint[]) ORDER BY id DESC LIMIT ${AUDIT_ROW_LIMIT}`,
      [userIds]
    ),
    not_included: [
      "Password hash, authenticator secret and recovery codes (security data, never exported)",
      "Picture and file contents (only their names are listed; files given to the AI assistant are never stored)",
      `Activity log is limited to the newest ${AUDIT_ROW_LIMIT} entries`,
    ],
  };
}

/** What an erase would do, or does. `dryRun` only counts. */
export async function erasePersonalData(rawEmail, actor, { dryRun = true } = {}) {
  const email = normalise(rawEmail);
  const subject = await findSubject(db, email);
  if (!subject.users.length && !subject.applicantIds.length) return { kind: "not-found" };

  if (subject.userIds.some((id) => String(id) === String(actor?.id))) {
    return { kind: "refused", message: "You cannot erase your own account. Ask another Admin Office account." };
  }
  const adminsAffected = subject.users.filter((u) => u.role === ROLES.ADMIN).length;
  if (adminsAffected) {
    const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM users WHERE role = $1 AND locked_until IS DISTINCT FROM $2::timestamptz", [ROLES.ADMIN, LOCKED_FOREVER]);
    if (rows[0].n - adminsAffected < 1) {
      return { kind: "refused", message: "This would remove the last working Admin Office account." };
    }
  }

  const counts = await countsFor(db, subject);
  if (dryRun) return { kind: "preview", counts, kept: KEPT_ON_ERASE };

  const { userIds, applicantIds } = subject;
  const unusablePassword = bcrypt.hashSync(crypto.randomBytes(32).toString("hex"), 10);
  const client = await db.connect();
  let open = false;
  try {
    await client.query("BEGIN");
    open = true;
    await client.query(
      `UPDATE applicants SET name = $2, email = NULL, phone = NULL, location = NULL, notes = NULL WHERE id = ANY($1::bigint[])`,
      [applicantIds, ERASED_NAME]
    );
    await client.query(
      `UPDATE payroll_records SET bank_account = 'Erased', tin_number = NULL, sss_number = NULL, philhealth_number = NULL, pagibig_number = NULL
        WHERE applicant_id = ANY($1::bigint[])`,
      [applicantIds]
    );
    await client.query(
      `UPDATE payslips SET employee_name = $2
        WHERE payroll_record_id IN (SELECT id FROM payroll_records WHERE applicant_id = ANY($1::bigint[]))`,
      [applicantIds, ERASED_NAME]
    );
    await client.query("UPDATE messages SET body = $2 WHERE sender_id = ANY($1::bigint[])", [userIds, REMOVED_TEXT]);
    await client.query("UPDATE support_ticket_messages SET body = $2 WHERE sender_id = ANY($1::bigint[])", [userIds, REMOVED_TEXT]);
    await client.query("UPDATE support_tickets SET subject = $2, ai_context = NULL WHERE requester_id = ANY($1::bigint[])", [userIds, REMOVED_TEXT]);
    await client.query("DELETE FROM notifications WHERE user_id = ANY($1::bigint[])", [userIds]);
    await client.query("DELETE FROM password_reset_tokens WHERE user_id = ANY($1::bigint[])", [userIds]);
    await client.query("DELETE FROM ai_approvals WHERE user_id = ANY($1::bigint[])", [userIds]);
    await client.query("DELETE FROM user_sessions WHERE user_id = ANY($1::bigint[])", [userIds]);
    await client.query("DELETE FROM ai_conversations WHERE user_id = ANY($1::bigint[])", [userIds]); // their messages go with them
    await client.query("UPDATE human_agent_status SET display_name = $2 WHERE user_id = ANY($1::bigint[])", [userIds, ERASED_NAME]);
    // The login: an address nobody can receive mail at, a password nobody knows, no authenticator,
    // locked permanently, and every older sign-in ends at once (session_version).
    await client.query(
      `UPDATE users
          SET email = 'erased-user-' || id || '@erased.invalid',
              password = $2,
              password_claimed = true,
              mfa_enabled = false, mfa_secret = NULL, mfa_recovery = '[]'::jsonb, mfa_enabled_at = NULL,
              failed_login_attempts = 0,
              locked_until = $3::timestamptz,
              session_version = session_version + 1
        WHERE id = ANY($1::bigint[])`,
      [userIds, unusablePassword, LOCKED_FOREVER]
    );
    await client.query("COMMIT");
    open = false;
  } catch (error) {
    if (open) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return { kind: "erased", counts, kept: KEPT_ON_ERASE, ids: { userIds, applicantIds } };
}

/** Erase one applicant record by id (used by the retention clean-up). Returns whether anything changed. */
export async function eraseApplicantById(id) {
  const { rows } = await db.query("SELECT email FROM applicants WHERE id = $1", [id]);
  if (!rows.length) return false;
  await db.query("UPDATE applicants SET name = $2, email = NULL, phone = NULL, location = NULL, notes = NULL WHERE id = $1", [id, ERASED_NAME]);
  return true;
}
