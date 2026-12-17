/**
 * Data-retention clean-up. Each rule says what it matches, and only does something when asked to
 * apply. Rules that would touch records the company may have to keep (payroll, the audit log) are
 * REPORT-ONLY: they count, they never change anything.
 *
 * The periods below are sensible starting points, not legal advice. Settle the real periods with
 * your legal adviser or Data Protection Officer and change them here or with the environment
 * variables named in docs/privacy.md.
 */
import db from "../config/db.js";
import { ERASED_NAME } from "./personalData.js";

const months = (env, name, fallback) => {
  const n = Number(env[name]);
  return Number.isInteger(n) && n >= 1 && n <= 600 ? n : fallback;
};

export function retentionRules(env = process.env) {
  const rejectedMonths = months(env, "RETENTION_REJECTED_APPLICANT_MONTHS", 12);
  const notificationMonths = months(env, "RETENTION_READ_NOTIFICATION_MONTHS", 6);
  const payrollYears = months(env, "RETENTION_PAYROLL_YEARS", 5);
  const auditMonths = months(env, "RETENTION_AUDIT_MONTHS", 24);
  const ticketMonths = months(env, "RETENTION_RESOLVED_TICKET_MONTHS", 24);
  const aiChatMonths = months(env, "RETENTION_AI_CHAT_MONTHS", 6);
  return [
    {
      id: "rejected-applicants",
      description: `Applicants who were Rejected and whose record is older than ${rejectedMonths} months, with no payroll record: blank their name, contact details and notes`,
      count: `SELECT COUNT(*)::int AS n FROM applicants a
               WHERE a.bpo_status = 'Rejected' AND a.created_at < NOW() - ($1 || ' months')::interval
                 AND a.name <> '${ERASED_NAME}'
                 AND NOT EXISTS (SELECT 1 FROM payroll_records p WHERE p.applicant_id = a.id)`,
      apply: `UPDATE applicants a SET name = '${ERASED_NAME}', email = NULL, phone = NULL, location = NULL, notes = NULL
               WHERE a.bpo_status = 'Rejected' AND a.created_at < NOW() - ($1 || ' months')::interval
                 AND a.name <> '${ERASED_NAME}'
                 AND NOT EXISTS (SELECT 1 FROM payroll_records p WHERE p.applicant_id = a.id)`,
      param: String(rejectedMonths),
    },
    {
      id: "read-notifications",
      description: `Notifications already read and older than ${notificationMonths} months: delete`,
      count: "SELECT COUNT(*)::int AS n FROM notifications WHERE is_read AND created_at < NOW() - ($1 || ' months')::interval",
      apply: "DELETE FROM notifications WHERE is_read AND created_at < NOW() - ($1 || ' months')::interval",
      param: String(notificationMonths),
    },
    {
      id: "expired-reset-links",
      description: "Password-reset links that expired more than 7 days ago: delete",
      count: "SELECT COUNT(*)::int AS n FROM password_reset_tokens WHERE expires_at < NOW() - INTERVAL '7 days'",
      apply: "DELETE FROM password_reset_tokens WHERE expires_at < NOW() - INTERVAL '7 days'",
    },
    {
      id: "old-signed-in-devices",
      description: "Signed-in devices entries (device label and internet address) that ended more than 7 days ago: delete",
      count: "SELECT COUNT(*)::int AS n FROM user_sessions WHERE expires_at < NOW() - INTERVAL '7 days'",
      apply: "DELETE FROM user_sessions WHERE expires_at < NOW() - INTERVAL '7 days'",
    },
    {
      id: "old-ai-chats",
      description: `AI assistant chats not used for ${aiChatMonths} months: delete (their messages go with them)`,
      count: "SELECT COUNT(*)::int AS n FROM ai_conversations WHERE updated_at < NOW() - ($1 || ' months')::interval",
      apply: "DELETE FROM ai_conversations WHERE updated_at < NOW() - ($1 || ' months')::interval",
      param: String(aiChatMonths),
    },
    {
      id: "old-assistant-cards",
      description: "AI assistant approval cards older than 1 day: delete",
      count: "SELECT COUNT(*)::int AS n FROM ai_approvals WHERE created_at < NOW() - INTERVAL '1 day'",
      apply: "DELETE FROM ai_approvals WHERE created_at < NOW() - INTERVAL '1 day'",
    },
    {
      id: "old-rate-limit-counters",
      description: "Rate-limit counters that expired more than 1 day ago: delete",
      count: "SELECT COUNT(*)::int AS n FROM rate_limit_hits WHERE reset_at < NOW() - INTERVAL '1 day'",
      apply: "DELETE FROM rate_limit_hits WHERE reset_at < NOW() - INTERVAL '1 day'",
    },
    {
      id: "payroll-history",
      reportOnly: true,
      description: `REPORT ONLY: payslips older than ${payrollYears} years. Payroll is a financial record; keep it for the period the law requires, then decide with your adviser`,
      count: "SELECT COUNT(*)::int AS n FROM payslips WHERE created_at < NOW() - ($1 || ' years')::interval",
      param: String(payrollYears),
    },
    {
      id: "audit-history",
      reportOnly: true,
      description: `REPORT ONLY: audit log entries older than ${auditMonths} months. The log is append-only by design and cannot be deleted from the app; archive it outside the database if it must shrink`,
      count: "SELECT COUNT(*)::int AS n FROM audit_logs WHERE created_at < NOW() - ($1 || ' months')::interval",
      param: String(auditMonths),
    },
    {
      id: "resolved-tickets",
      reportOnly: true,
      description: `REPORT ONLY: support tickets resolved more than ${ticketMonths} months ago`,
      count: "SELECT COUNT(*)::int AS n FROM support_tickets WHERE status = 'Resolved' AND updated_at < NOW() - ($1 || ' months')::interval",
      param: String(ticketMonths),
    },
  ];
}

/**
 * Counts what each rule matches (default), or applies the rules that may change data (`apply: true`).
 * Returns one row per rule: `{ id, description, reportOnly, matched, changed }`.
 */
export async function runRetention({ apply = false, env = process.env, queryable = db } = {}) {
  const results = [];
  for (const rule of retentionRules(env)) {
    const params = rule.param === undefined ? [] : [rule.param];
    const matched = (await queryable.query(rule.count, params)).rows[0].n;
    let changed = 0;
    if (apply && !rule.reportOnly && matched > 0) {
      changed = (await queryable.query(rule.apply, params)).rowCount ?? matched;
    }
    results.push({ id: rule.id, description: rule.description, reportOnly: Boolean(rule.reportOnly), matched, changed });
  }
  return results;
}
