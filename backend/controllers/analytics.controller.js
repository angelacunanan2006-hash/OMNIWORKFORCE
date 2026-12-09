import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  computeWorkforceAnalytics,
  generateAiAnalyticsBrief,
  draftBoardAnnouncement,
} from "../services/analytics.service.js";

export const getOverview = asyncHandler(async (req, res) => {
  const analytics = await computeWorkforceAnalytics(req.user);
  res.json(analytics);
});

export const getAiBrief = asyncHandler(async (req, res) => {
  const rawFocus = typeof req.body?.focus === "string" ? req.body.focus.trim().toLowerCase() : "all";
  const allowedFocus = ["all", "hiring", "payroll", "board"];
  const focus = allowedFocus.includes(rawFocus) ? rawFocus : "all";
  const brief = await generateAiAnalyticsBrief(req.user, focus);
  res.json(brief);
});

export const draftAnnouncement = asyncHandler(async (req, res) => {
  const topic = typeof req.body?.topic === "string" ? req.body.topic.trim() : "";
  const category = typeof req.body?.category === "string" ? req.body.category.trim() : "General Update";
  if (topic.length > 240) {
    return res.status(400).json({ error: "Topic must be 240 characters or fewer." });
  }
  const result = await draftBoardAnnouncement(req.user, { topic, category });
  res.json(result);
});
