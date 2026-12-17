/**
 * The retention clean-up: report-only by default, applies only the safe rules when asked, and never
 * touches payroll or the audit log.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/retention.test.js
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
delete process.env.GEMINI_API_KEY;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

const db = (await import("../config/db.js")).default;
const { bootstrapDatabase } = await import("../config/bootstrapDemo.js");
const { retentionRules, runRetention } = await import("../services/retention.js");

const made = { applicants: [], records: [], notes: [], tokens: [] };
let userId;

before(async () => {
  await bootstrapDatabase(); // tables and demo accounts, the same start-up the app does
  userId = (await db.query("SELECT id FROM users WHERE email = 'admin@omniworkforce.ph'")).rows[0].id;
  const add = async (name, status, email) =>
    (await db.query(
      "INSERT INTO applicants (name, email, phone, notes, bpo_status, created_at) VALUES ($1, $2, '0917', 'note', $3, NOW() - INTERVAL '30 months') RETURNING id",
      [name, email, status]
    )).rows[0].id;
  const oldRejected = await add("Old Rejected Retention", "Rejected", "retention.old@example.test");
  const oldRejectedWithPay = await add("Old Rejected With Pay", "Rejected", "retention.pay@example.test");
  const oldHired = await add("Old Hired Retention", "Hired & Onboarded", "retention.hired@example.test");
  const recent = (await db.query(
    "INSERT INTO applicants (name, email, bpo_status) VALUES ('Recent Rejected Retention', 'retention.recent@example.test', 'Rejected') RETURNING id"
  )).rows[0].id;
  made.applicants.push(oldRejected, oldRejectedWithPay, oldHired, recent);
  made.records.push((await db.query("INSERT INTO payroll_records (applicant_id, employee_code) VALUES ($1, 'RETENTION-001') RETURNING id", [oldRejectedWithPay])).rows[0].id);
  made.ids = { oldRejected, oldRejectedWithPay, oldHired, recent };

  for (const [read, age] of [[true, "8 months"], [true, "1 month"], [false, "8 months"]]) {
    made.notes.push((await db.query(`INSERT INTO notifications (user_id, title, is_read, created_at) VALUES ($1, 'retention test', $2, NOW() - INTERVAL '${age}') RETURNING id`, [userId, read])).rows[0].id);
  }
  await db.query("INSERT INTO user_sessions (jti, user_id, session_version, device, expires_at) VALUES ('retention-session-old', $1, 0, 'Old device', NOW() - INTERVAL '10 days'), ('retention-session-recent', $1, 0, 'Recent device', NOW() - INTERVAL '1 day')", [userId]);
  await db.query("INSERT INTO ai_conversations (id, user_id, title, created_at, updated_at) VALUES ('retention-chat-old', $1, 'old chat', NOW() - INTERVAL '8 months', NOW() - INTERVAL '8 months')", [userId]);
  await db.query("INSERT INTO ai_conversations (id, user_id, title) VALUES ('retention-chat-new', $1, 'new chat')", [userId]);
  await db.query("INSERT INTO ai_conversation_messages (conversation_id, role, body) VALUES ('retention-chat-old', 'user', 'old question'), ('retention-chat-new', 'user', 'new question')");
  made.tokens.push((await db.query("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, 'retention-test-old', NOW() - INTERVAL '10 days') RETURNING id", [userId])).rows[0].id);
});

after(async () => {
  try {
    await db.query("DELETE FROM user_sessions WHERE jti LIKE 'retention-session-%'");
    await db.query("DELETE FROM ai_conversations WHERE id IN ('retention-chat-old', 'retention-chat-new')");
    await db.query("DELETE FROM payroll_records WHERE id = ANY($1::bigint[])", [made.records]);
    await db.query("DELETE FROM applicants WHERE id = ANY($1::bigint[])", [made.applicants]);
    await db.query("DELETE FROM notifications WHERE id = ANY($1::bigint[])", [made.notes]);
    await db.query("DELETE FROM password_reset_tokens WHERE id = ANY($1::bigint[])", [made.tokens]);
  } catch (err) {
    console.warn("cleanup skipped:", err.message);
  }
});

const byId = (results, id) => results.find((r) => r.id === id);

test("by default it only reports, and changes nothing", async () => {
  const report = await runRetention({});
  assert.ok(byId(report, "rejected-applicants").matched >= 1);
  assert.ok(byId(report, "read-notifications").matched >= 1);
  assert.ok(byId(report, "expired-reset-links").matched >= 1);
  assert.ok(byId(report, "old-ai-chats").matched >= 1);
  assert.ok(byId(report, "old-signed-in-devices").matched >= 1);
  assert.ok(report.every((r) => r.changed === 0));
  const still = (await db.query("SELECT name, email FROM applicants WHERE id = $1", [made.ids.oldRejected])).rows[0];
  assert.equal(still.name, "Old Rejected Retention");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM notifications WHERE id = ANY($1::bigint[])", [made.notes])).rows[0].n, 3);
});

test("applying blanks only old rejected applicants with no pay record, and clears old read notifications", async () => {
  const done = await runRetention({ apply: true });
  assert.ok(byId(done, "rejected-applicants").changed >= 1);

  const row = async (id) => (await db.query("SELECT name, email, phone, notes FROM applicants WHERE id = $1", [id])).rows[0];
  assert.deepEqual(await row(made.ids.oldRejected), { name: "Erased person", email: null, phone: null, notes: null });
  assert.equal((await row(made.ids.oldRejectedWithPay)).name, "Old Rejected With Pay", "anyone with a payroll record is left alone");
  assert.equal((await row(made.ids.oldHired)).name, "Old Hired Retention", "hired people are never touched");
  assert.equal((await row(made.ids.recent)).name, "Recent Rejected Retention", "recent records are never touched");

  const left = (await db.query("SELECT is_read, created_at FROM notifications WHERE id = ANY($1::bigint[]) ORDER BY id", [made.notes])).rows;
  assert.equal(left.length, 2, "only the old READ notification went");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM password_reset_tokens WHERE token_hash = 'retention-test-old'")).rows[0].n, 0);
  const sessions = (await db.query("SELECT jti FROM user_sessions WHERE jti LIKE 'retention-session-%' ORDER BY jti")).rows.map((r) => r.jti);
  assert.deepEqual(sessions, ["retention-session-recent"], "a signed-in devices entry that ended 7+ days ago went; a recent one stayed");

  const chats = (await db.query("SELECT id FROM ai_conversations WHERE id IN ('retention-chat-old', 'retention-chat-new') ORDER BY id")).rows.map((r) => r.id);
  assert.deepEqual(chats, ["retention-chat-new"], "only the chat unused for 6+ months went");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM ai_conversation_messages WHERE conversation_id = 'retention-chat-old'")).rows[0].n, 0, "its messages went with it");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM ai_conversation_messages WHERE conversation_id = 'retention-chat-new'")).rows[0].n, 1);
});

test("payroll, the audit log and tickets are report-only, whatever is asked", async () => {
  const rules = retentionRules({});
  for (const id of ["payroll-history", "audit-history", "resolved-tickets"]) {
    const rule = rules.find((r) => r.id === id);
    assert.equal(rule.reportOnly, true, id);
    assert.equal(rule.apply, undefined, `${id} has no apply statement at all`);
  }
  const before = (await db.query("SELECT (SELECT count(*) FROM payslips)::int AS s, (SELECT count(*) FROM audit_logs)::int AS a")).rows[0];
  const done = await runRetention({ apply: true });
  const after = (await db.query("SELECT (SELECT count(*) FROM payslips)::int AS s, (SELECT count(*) FROM audit_logs)::int AS a")).rows[0];
  assert.deepEqual(after, before);
  assert.ok(["payroll-history", "audit-history", "resolved-tickets"].every((id) => byId(done, id).changed === 0));
});

test("periods can be set with environment variables, and nonsense falls back to the default", () => {
  const text = (env) => retentionRules(env).find((r) => r.id === "rejected-applicants").description;
  assert.match(text({ RETENTION_REJECTED_APPLICANT_MONTHS: "6" }), /older than 6 months/);
  assert.match(text({ RETENTION_REJECTED_APPLICANT_MONTHS: "abc" }), /older than 12 months/);
  assert.match(text({ RETENTION_REJECTED_APPLICANT_MONTHS: "-3" }), /older than 12 months/);
});
