import Notification from "../models/Notification.js";
import { asyncHandler } from "../middleware/asyncHandler.js";

// Always scoped to the verified logged-in user (req.user.id) so users can never
// read, modify, or delete another user's notifications.
export const getByUser = asyncHandler(async (req, res) => {
  res.json(await Notification.getByUser(req.user.id));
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
