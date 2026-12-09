import { asyncHandler } from "../middleware/asyncHandler.js";
import { listAuditLogs } from "../services/audit.js";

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
