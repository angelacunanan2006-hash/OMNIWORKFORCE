import { asyncHandler } from "../middleware/asyncHandler.js";
import { exportAuditCsv, listAuditLogs, recordAudit } from "../services/audit.js";

const OUTCOMES = new Set(["success", "failure", "denied"]);

export const getAuditLogs = asyncHandler(async (req, res) => {
  const { limit, before, action, actorId, outcome } = req.query;
  if (before && !/^\d{1,18}$/.test(String(before))) return res.status(400).json({ error: "Invalid cursor." });
  if (actorId && !/^\d{1,18}$/.test(String(actorId))) return res.status(400).json({ error: "Invalid actor." });
  if (outcome && !OUTCOMES.has(String(outcome))) return res.status(400).json({ error: "Invalid outcome." });
  const rows = await listAuditLogs({
    limit,
    before,
    action: action ? String(action).slice(0, 60) : undefined,
    actorId,
    outcome,
  });
  res.json({ logs: rows, nextCursor: rows.length ? rows[rows.length - 1].id : null });
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isRealDay = (value) => DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

// Admin Office only. A CSV of the audit trail between two dates (both optional, inclusive, UTC), at most
// AUDIT_EXPORT_MAX_ROWS rows. The download itself is written to the audit trail.
export const exportAuditLogs = asyncHandler(async (req, res) => {
  const { from, to, action, outcome } = req.query;
  if (from && !isRealDay(String(from))) return res.status(400).json({ error: "Use the date format YYYY-MM-DD for the start date." });
  if (to && !isRealDay(String(to))) return res.status(400).json({ error: "Use the date format YYYY-MM-DD for the end date." });
  if (from && to && String(from) > String(to)) return res.status(400).json({ error: "The start date must not be after the end date." });
  if (outcome && !OUTCOMES.has(String(outcome))) return res.status(400).json({ error: "Invalid outcome." });
  const cleanAction = action ? String(action).slice(0, 60) : undefined;

  const { csv, count, truncated } = await exportAuditCsv({
    from: from ? String(from) : undefined,
    to: to ? String(to) : undefined,
    action: cleanAction,
    outcome: outcome ? String(outcome) : undefined,
  });
  await recordAudit(req, {
    action: "audit.export",
    entityType: "audit_log",
    details: { from: from ? String(from) : null, to: to ? String(to) : null, outcome: outcome ? String(outcome) : null, rows: count, truncated },
  });
  const stamp = new Date().toISOString().slice(0, 10);
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="audit-log-${stamp}.csv"`,
    "Cache-Control": "no-store",
    "X-Export-Rows": String(count),
    "X-Export-Truncated": truncated ? "true" : "false",
  });
  res.send(csv);
});
