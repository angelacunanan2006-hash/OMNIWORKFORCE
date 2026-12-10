import Notification from "../models/Notification.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { LIST_LIMITS, parsePaging, setPageHeaders } from "../services/listLimit.js";

// Always scoped to the verified logged-in user (req.user.id) so users can never
// read, modify, or delete another user's notifications.
export const getByUser = asyncHandler(async (req, res) => {
  const { limit, offset } = parsePaging(req.query, LIST_LIMITS.notifications);
  const [rows, total] = await Promise.all([
    Notification.getByUser(req.user.id, { limit, offset }),
    Notification.countForUser(req.user.id),
  ]);
  setPageHeaders(res, { total, limit, offset, returned: rows.length });
  res.json(rows);
});

export const markRead = asyncHandler(async (req, res) => {
  const updated = await Notification.markRead(req.params.id, req.user.id);
  if (!updated) return res.status(404).json({ error: "Notification not found" });
  res.json(updated);
});

export const markAllRead = asyncHandler(async (req, res) => {
  res.json(await Notification.markAllRead(req.user.id));
});

export const remove = asyncHandler(async (req, res) => {
  const deleted = await Notification.remove(req.params.id, req.user.id);
  if (!deleted) return res.status(404).json({ error: "Notification not found" });
  res.status(204).end();
});
