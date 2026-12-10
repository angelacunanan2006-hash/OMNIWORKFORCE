/**
 * "Ask first" step for the AI assistant.
 *
 * The assistant is a language model, and it reads text written by other people (emails, notices,
 * support tickets, applicant notes). Text like that can contain instructions aimed at the model.
 * So the actions that hurt most if they go wrong are never run just because the model asked:
 *
 *   1. The model asks for the action. The server checks the person is allowed, writes down EXACTLY
 *      what would happen (in words built by the server, not by the model) and stops.
 *   2. The person sees that sentence on a card in the chat and presses Confirm or Cancel.
 *   3. Confirm sends only the card's id. The server runs the details it saved, once, for the same
 *      signed-in person, within a few minutes. Nothing the model says afterwards can change them.
 *
 * Every step is written to the audit log. If anything goes wrong while preparing the card, the
 * action is NOT done (the code fails closed).
 */
import crypto from "node:crypto";
import db from "../config/db.js";
import PayrollRecord from "../models/PayrollRecord.js";
import PayrollRun from "../models/PayrollRun.js";
import User from "../models/User.js";
import { ROLES, ALL_ROLES } from "../constants/roles.js";
import { checkPayrollStep } from "./payrollRunRules.js";

export const APPROVAL_MINUTES = 10;

// Same people the assistant's own checks allow. The real checks still run again when an approved
// action executes, so this list only decides who is shown a card.
const PAYROLL_ROLES = new Set([ROLES.ADMIN, ROLES.PAYROLL]);
const BOARD_PUBLISHERS = new Set([ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.PAYROLL]);

const clip = (value, max) => {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};
const asText = (value) => (typeof value === "string" ? value.trim() : "");
const asId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};
const refuse = (label, message) => ({ refuse: { label, summary: message, error: message } });

/**
 * One entry per action that needs a person's go-ahead. `preview(args, user)` returns either
 * `{ summary, lines }` (what the card will say) or `{ refuse: {...} }` (the action cannot be done,
 * so there is nothing to approve).
 */
export const APPROVAL_TOOLS = {
  update_user_role: {
    async preview(args, user) {
      if (user.role !== ROLES.ADMIN) return refuse("Admin permission required", "Only Admin Office can change staff user roles.");
      const userId = asId(args.userId);
      const newRole = asText(args.newRole);
      if (!userId || !ALL_ROLES.includes(newRole)) {
        return refuse("Invalid role update", `userId and newRole (${ALL_ROLES.join(", ")}) are required.`);
      }
      if (String(userId) === String(user.id)) return refuse("Self-modification blocked", "You cannot change your own account role.");
      const target = await User.getById(userId);
      if (!target) return refuse("User not found", `No staff account #${userId} exists.`);
      return { summary: `Change the role of ${target.email} from ${target.role} to ${newRole}`, lines: [] };
    },
  },

  update_payroll_record: {
    async preview(args, user) {
      if (!PAYROLL_ROLES.has(user.role)) return refuse("Payroll permission required", "Only Admin Office and Payroll Officers can modify payroll records.");
      const recordId = asId(args.recordId);
      if (!recordId) return refuse("Invalid payroll record ID", "A valid numeric recordId is required.");
      const record = await PayrollRecord.getById(recordId);
      if (!record) return refuse("Payroll record not found", `Payroll record #${recordId} was not found.`);
      const changes = [
        ["status", "Status"],
        ["position", "Position"],
        ["department", "Department"],
        ["baseSalary", "Base salary"],
        ["accountCampaign", "Account / campaign"],
        ["siteLocation", "Site"],
        ["shiftSchedule", "Shift"],
      ]
        .filter(([key]) => typeof args[key] === "string" && args[key].trim())
        .map(([key, label]) => `${label}: ${clip(args[key], 80)}`);
      if (!changes.length) return refuse("Nothing to change", "No payroll fields were given to update.");
      const who = record.applicant_name || record.employee_code || `record #${recordId}`;
      return { summary: `Change payroll record #${recordId} (${clip(who, 60)})`, lines: changes };
    },
  },

  advance_payroll_run_status: {
    async preview(args, user) {
      if (!PAYROLL_ROLES.has(user.role)) return refuse("Payroll permission required", "Only Admin Office and Payroll Officers can advance payroll runs.");
      const runId = asId(args.runId);
      const nextStatus = asText(args.nextStatus);
      if (!runId || !["Reviewed", "Approved", "Paid"].includes(nextStatus)) {
        return refuse("Invalid transition", "runId and nextStatus ('Reviewed', 'Approved', or 'Paid') are required.");
      }
      const run = await PayrollRun.getById(runId);
      if (!run) return refuse("Payroll run not found", `Payroll run #${runId} was not found.`);
      const step = checkPayrollStep({ run, nextStatus, user });
      if (step.allowed === false) {
        return refuse(step.code === "same-person" ? "Different approver required" : "Admin approval required", step.message);
      }
      const period = [run.period_start, run.period_end].filter(Boolean).map((d) => String(d).slice(0, 10)).join(" to ");
      return {
        summary: `Move payroll run #${runId}${period ? ` (${period})` : ""} from ${run.status} to ${nextStatus}`,
        lines: nextStatus === "Paid" ? ["Paid cannot be undone."] : [],
      };
    },
  },

  delete_announcement: {
    async preview(args, user) {
      if (user.role !== ROLES.ADMIN) return refuse("Admin permission required", "Only Admin Office can delete Main Board announcements.");
      const postId = asId(args.postId);
      if (!postId) return refuse("Invalid post ID", "A valid numeric postId is required.");
      const { rows } = await db.query("SELECT id, body FROM posts WHERE id = $1", [postId]);
      if (!rows.length) return refuse("Post not found", `Main Board post #${postId} was not found.`);
      return { summary: `Delete Main Board announcement #${postId}`, lines: [`"${clip(rows[0].body, 140)}"`, "This cannot be undone."] };
    },
  },

  publish_announcement: {
    async preview(args, user) {
      if (!BOARD_PUBLISHERS.has(user.role)) return refuse("Posting restricted", "Only Admin Office, Recruiters & HR, and Payroll Officers can publish Main Board announcements.");
      const body = asText(args.body);
      if (!body) return refuse("Empty announcement", "An announcement needs some text.");
      return { summary: "Publish this announcement on the Main Board (everyone can see it)", lines: [`"${clip(body, 400)}"`] };
    },
  },

  send_department_email: {
    async preview(args) {
      const recipientRole = asText(args.recipientRole);
      const subject = asText(args.subject);
      const body = asText(args.body);
      if (!ALL_ROLES.includes(recipientRole)) return refuse("Invalid department", `recipientRole must be one of: ${ALL_ROLES.join(", ")}`);
      if (!subject || !body) return refuse("Incomplete email", "Subject and body are required to send a department email.");
      return { summary: `Send an email to ${recipientRole}`, lines: [`Subject: ${clip(subject, 120)}`, `"${clip(body, 400)}"`] };
    },
  },

  send_team_message: {
    async preview(args, user) {
      const email = asText(args.recipientEmail).toLowerCase();
      const body = asText(args.body);
      if (!email || !body) return refuse("Incomplete direct message", "Both recipientEmail and body are required.");
      const { rows } = await db.query("SELECT id, email FROM users WHERE LOWER(email) = $1 LIMIT 1", [email]);
      if (!rows.length) return refuse("Colleague not found", `No staff account exists with email ${email}.`);
      if (String(rows[0].id) === String(user.id)) return refuse("Cannot message yourself", "Please specify another colleague's email address.");
      return { summary: `Send a Team Messenger message to ${rows[0].email}`, lines: [`"${clip(body, 400)}"`] };
    },
  },
};

export const needsApproval = (toolName) => Object.hasOwn(APPROVAL_TOOLS, toolName);

async function purgeOld() {
  // Keep the table tiny: anything older than a day is useless.
  await db.query("DELETE FROM ai_approvals WHERE created_at < NOW() - INTERVAL '1 day'");
}

/**
 * Prepare the card for an action. Returns `{ refuse }` when it cannot be done at all, otherwise
 * `{ approval: { id, tool, summary, lines, expiresAt } }`. The same pending request is reused if
 * the model asks twice, so the person never sees duplicate cards.
 */
export async function requestApproval(toolName, args, user) {
  const entry = APPROVAL_TOOLS[toolName];
  const safeArgs = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  const preview = await entry.preview(safeArgs, user);
  if (preview.refuse) return { refuse: preview.refuse };

  const argsJson = JSON.stringify(safeArgs);
  const existing = await db.query(
    `SELECT id, expires_at FROM ai_approvals
      WHERE user_id = $1 AND tool = $2 AND args = $3::jsonb AND status = 'pending' AND expires_at > NOW()
      LIMIT 1`,
    [user.id, toolName, argsJson]
  );
  let id = existing.rows[0]?.id;
  let expiresAt = existing.rows[0]?.expires_at;
  let isNew = false;
  if (!id) {
    id = crypto.randomBytes(18).toString("base64url");
    const inserted = await db.query(
      `INSERT INTO ai_approvals (id, user_id, tool, args, summary, expires_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, NOW() + ($6 || ' minutes')::interval)
       RETURNING expires_at`,
      [id, user.id, toolName, argsJson, clip(preview.summary, 300), String(APPROVAL_MINUTES)]
    );
    expiresAt = inserted.rows[0]?.expires_at;
    isNew = true;
    purgeOld().catch(() => {});
  }
  return {
    isNew,
    approval: {
      id,
      tool: toolName,
      summary: preview.summary,
      lines: preview.lines || [],
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    },
  };
}

/**
 * Settle a card: `decision` is "approved" or "declined". Succeeds only once, only for the person it
 * was made for, and only before it expires. Returns the saved tool and arguments on success.
 */
export async function settleApproval(user, id, decision) {
  const wanted = decision === "declined" ? "declined" : "approved";
  if (typeof id !== "string" || !id || id.length > 80) return { kind: "not-found" };
  const { rows } = await db.query(
    `UPDATE ai_approvals
        SET status = $3, decided_at = NOW()
      WHERE id = $1 AND user_id = $2 AND status = 'pending' AND expires_at > NOW()
      RETURNING tool, args, summary`,
    [id, user.id, wanted]
  );
  if (rows.length) {
    const args = typeof rows[0].args === "string" ? JSON.parse(rows[0].args) : rows[0].args;
    return { kind: "ok", decision: wanted, tool: rows[0].tool, args: args || {}, summary: rows[0].summary };
  }
  // Say why, without revealing anything about other people's cards.
  const found = await db.query("SELECT status, expires_at FROM ai_approvals WHERE id = $1 AND user_id = $2", [id, user.id]);
  if (!found.rows.length) return { kind: "not-found" };
  if (found.rows[0].status !== "pending") return { kind: "already-used" };
  return { kind: "expired" };
}
