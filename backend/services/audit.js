/**
 * Append-only audit trail: who did what, to which record, when, from which IP.
 *
 * Rules:
 *  - Never store secrets or personal field values. Only ids, action names, HTTP status and the
 *    NAMES of the fields that changed. Anything that looks like a secret is dropped.
 *  - A failure to write the log must never break the user's request (it is reported to the
 *    server log instead), but the table itself cannot be edited or deleted (database triggers).
 */
import db from "../config/db.js";

const SENSITIVE_KEY = /pass|token|secret|^code$|otp|authoriz|cookie|hash|salt|recovery|private/i;
const MAX_STRING = 200;
const MAX_KEYS = 20;

function cleanString(value, max = MAX_STRING) {
  // Strip control characters so attacker-controlled input cannot forge extra log lines.
  return String(value).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);
}

export function sanitizeDetails(input, depth = 0) {
  if (input == null) return null;
  if (typeof input === "string") return cleanString(input);
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (typeof input === "boolean") return input;
  if (depth >= 2) return null;
  if (Array.isArray(input)) {
    return input.slice(0, MAX_KEYS).map((item) => sanitizeDetails(item, depth + 1));
  }
  if (typeof input === "object") {
    const out = {};
    for (const [key, value] of Object.entries(input).slice(0, MAX_KEYS)) {
      if (SENSITIVE_KEY.test(key)) continue;
      out[cleanString(key, 60)] = sanitizeDetails(value, depth + 1);
    }
    return out;
  }
  return null;
}

export async function recordAudit(req, { action, actor, entityType, entityId, outcome = "success", details } = {}) {
  try {
    const who = actor || req?.user || {};
    await db.query(
      `INSERT INTO audit_logs
         (actor_id, actor_email, actor_role, action, entity_type, entity_id, outcome, ip, user_agent, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [
        who.id ?? null,
        who.email ? cleanString(who.email, 254) : null,
        who.role ? cleanString(who.role, 60) : null,
        cleanString(action, 80),
        entityType ? cleanString(entityType, 60) : null,
        entityId != null ? cleanString(entityId, 80) : null,
        outcome,
        req?.ip ? cleanString(req.ip, 64) : null,
        req?.headers?.["user-agent"] ? cleanString(req.headers["user-agent"], 200) : null,
        JSON.stringify(sanitizeDetails(details) || {}),
      ]
    );
  } catch (err) {
    console.error("audit log write failed:", err?.message || err);
  }
}

/**
 * Route middleware: records the request once it finishes, with the real outcome
 * (success / denied for 401-403 / failure). Place it AFTER requireAuth (so the actor is known)
 * and BEFORE role checks (so refused attempts are logged too).
 */
export function auditRoute(action, { entityType = null, idParam = "id", fields = false } = {}) {
  return (req, res, next) => {
    const entityId = req.params?.[idParam];
    const bodyFields =
      fields && req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? Object.keys(req.body).filter((key) => !SENSITIVE_KEY.test(key)).slice(0, MAX_KEYS)
        : undefined;
    res.on("finish", () => {
      const status = res.statusCode;
      const outcome = status < 400 ? "success" : status === 401 || status === 403 ? "denied" : "failure";
      recordAudit(req, {
        action,
        entityType,
        entityId,
        outcome,
        details: { method: req.method, status, ...(bodyFields ? { fields: bodyFields } : {}) },
      });
    });
    next();
  };
}

export async function listAuditLogs({ limit = 50, before, action, actorId, outcome } = {}) {
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const { rows } = await db.query(
    `SELECT id, created_at, actor_id, actor_email, actor_role, action, entity_type, entity_id,
            outcome, ip, details
     FROM audit_logs
     WHERE ($1::bigint IS NULL OR id < $1::bigint)
       AND ($2::text IS NULL OR action LIKE $2::text)
       AND ($3::bigint IS NULL OR actor_id = $3::bigint)
       AND ($4::text IS NULL OR outcome = $4::text)
     ORDER BY id DESC
     LIMIT $5`,
    [before ? String(before) : null, action ? `${String(action).replace(/[%_]/g, "")}%` : null, actorId ? String(actorId) : null, outcome || null, safeLimit]
  );
  return rows;
}

// ---- Export (CSV) -------------------------------------------------------------------------------------------

export const AUDIT_EXPORT_MAX_ROWS = 5000;
const EXPORT_COLUMNS = ["id", "time_utc", "actor_id", "actor_email", "actor_role", "action", "entity_type", "entity_id", "outcome", "ip", "details"];

// One CSV cell. Quotes follow RFC 4180. A cell that starts with = + - @ or a tab/return could be run as a formula
// when the file is opened in a spreadsheet, so it gets a leading apostrophe (the usual guard); numbers pass through.
export function csvCell(value) {
  if (value === null || value === undefined) return "";
  let text = typeof value === "string" ? value : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * The audit rows between two dates (inclusive, UTC), newest first, as CSV text. Stops at AUDIT_EXPORT_MAX_ROWS and
 * says so with `truncated`, so a huge table cannot be pulled in one request.
 */
export async function exportAuditCsv({ from, to, action, outcome } = {}) {
  const { rows } = await db.query(
    `SELECT id, created_at, actor_id, actor_email, actor_role, action, entity_type, entity_id, outcome, ip, details
     FROM audit_logs
     WHERE ($1::timestamptz IS NULL OR created_at >= $1::timestamptz)
       AND ($2::timestamptz IS NULL OR created_at < ($2::timestamptz + interval '1 day'))
       AND ($3::text IS NULL OR action LIKE $3::text ESCAPE '\\')
       AND ($4::text IS NULL OR outcome = $4::text)
     ORDER BY id DESC
     LIMIT $5`,
    // The action filter matches the start of the name; % and _ in it are taken literally.
    [from ? `${from}T00:00:00Z` : null, to ? `${to}T00:00:00Z` : null, action ? `${String(action).replace(/[\\%_]/g, "\\$&")}%` : null, outcome || null, AUDIT_EXPORT_MAX_ROWS + 1]
  );
  const truncated = rows.length > AUDIT_EXPORT_MAX_ROWS;
  const kept = truncated ? rows.slice(0, AUDIT_EXPORT_MAX_ROWS) : rows;
  const lines = [EXPORT_COLUMNS.join(",")];
  for (const row of kept) {
    const time = row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at;
    lines.push(
      [row.id, time, row.actor_id, row.actor_email, row.actor_role, row.action, row.entity_type, row.entity_id, row.outcome, row.ip, row.details]
        .map(csvCell)
        .join(",")
    );
  }
  return { csv: `\uFEFF${lines.join("\r\n")}\r\n`, count: kept.length, truncated };
}
