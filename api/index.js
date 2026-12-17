import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import usersRoutes from "../backend/routes/users.routes.js";
import applicantsRoutes from "../backend/routes/applicants.routes.js";
import payrollRoutes from "../backend/routes/payroll.routes.js";
import postsRoutes from "../backend/routes/posts.routes.js";
import emailsRoutes from "../backend/routes/emails.routes.js";
import notificationsRoutes from "../backend/routes/notifications.routes.js";
import jobPostingsRoutes from "../backend/routes/jobPostings.routes.js";
import conversationsRoutes from "../backend/routes/conversations.routes.js";
import payrollRunsRoutes from "../backend/routes/payrollRuns.routes.js";
import agentTasksRoutes from "../backend/routes/agentTasks.routes.js";
import aiAgentRoutes from "../backend/routes/aiAgent.routes.js";
import humanAgentRoutes from "../backend/routes/humanAgent.routes.js";
import analyticsRoutes from "../backend/routes/analytics.routes.js";
import auditRoutes from "../backend/routes/audit.routes.js";
import privacyRoutes from "../backend/routes/privacy.routes.js";
import { AdaptiveRateLimitStore } from "../backend/services/pg-rate-limit-store.js";
import { apiRateKey } from "../backend/services/rate-limit-key.js";
import { bootstrapDatabase } from "../backend/config/bootstrapDemo.js";
import { createCorsOptionsDelegate } from "../backend/config/cors.js";
import { isProduction, startupWarnings } from "../backend/services/startup-checks.js";
import { describeRequestError, logEvent, requestId, slowRequestLog } from "../backend/services/logger.js";
import { currentSchemaVersion } from "../backend/config/schemaVersion.js";
import db from "../backend/config/db.js";

if (!process.env.JWT_SECRET || !process.env.JWT_SECRET.trim()) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
  // Remember that this secret is random per process, so MFA refuses to encrypt with it.
  process.env.JWT_SECRET_EPHEMERAL = "1";
}

if (isProduction()) {
  for (const warning of startupWarnings()) console.warn(`[startup] ${warning}`);
}

let dbReadyPromise = null;
function ensureDatabaseReady() {
  if (!dbReadyPromise) {
    dbReadyPromise = bootstrapDatabase().catch((err) => {
      dbReadyPromise = null;
      throw err;
    });
  }
  return dbReadyPromise;
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(requestId);
app.use(slowRequestLog());

// The Vercel API only ever returns JSON, so it can use the strictest settings:
// no framing, no scripts, no sub-resources. (server.ts keeps the looser AI Studio
// iframe settings because that environment embeds the app in a preview frame.)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    frameguard: { action: "deny" },
    referrerPolicy: { policy: "no-referrer" },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: { policy: "same-origin" },
  })
);
app.use(cors(createCorsOptionsDelegate()));
app.use(express.json({ limit: "6mb" }));

app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  next();
});

app.get("/api/health", (_req, res) => res.json({ status: "ok", runtime: "vercel" }));

app.use("/api", async (_req, _res, next) => {
  try {
    await ensureDatabaseReady();
    next();
  } catch (err) {
    next(err);
  }
});

const loginLimiter = rateLimit({
  store: new AdaptiveRateLimitStore("loginLimiter"),
  passOnStoreError: true,
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: { error: "Too many login attempts. Please try again in 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/users/login", loginLimiter);

const captchaLimiter = rateLimit({
  store: new AdaptiveRateLimitStore("captchaLimiter"),
  passOnStoreError: true,
  windowMs: 15 * 60 * 1000,
  limit: 60,
  message: { error: "Too many verification requests. Please wait a few minutes and try again." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/users/captcha", captchaLimiter);
app.use("/api/users/setup-claim", loginLimiter);
app.use("/api/users/me/mfa", loginLimiter);

const passwordResetRequestLimiter = rateLimit({
  store: new AdaptiveRateLimitStore("passwordResetRequestLimiter"),
  passOnStoreError: true,
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: { error: "Too many password reset requests. Please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/users/password/forgot", passwordResetRequestLimiter);

const passwordResetLimiter = rateLimit({
  store: new AdaptiveRateLimitStore("passwordResetLimiter"),
  passOnStoreError: true,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: { error: "Too many password reset attempts. Please request a new link later." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/users/password/reset", passwordResetLimiter);

const apiLimiter = rateLimit({
  store: new AdaptiveRateLimitStore("apiLimiter"),
  passOnStoreError: true,
  windowMs: 15 * 60 * 1000,
  limit: 600,
  // Counted per signed-in person (internet address for everyone else): see rate-limit-key.js.
  keyGenerator: apiRateKey,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api", apiLimiter);

// Readiness: "the server is up" (/api/health) is not the same as "the server can reach its database".
// This one asks the database a trivial question and says which schema version it is on. It reveals
// no connection details; an unreachable database gets the normal 503 from the step above.
app.get("/api/ready", async (_req, res, next) => {
  try {
    await db.query("SELECT 1");
    res.json({ status: "ready", database: "ok", schemaVersion: await currentSchemaVersion(db) });
  } catch (err) {
    next(err);
  }
});

const aiAgentLimiter = rateLimit({
  store: new AdaptiveRateLimitStore("aiAgentLimiter"),
  passOnStoreError: true,
  windowMs: 15 * 60 * 1000,
  limit: 60,
  message: { error: "Too many AI Agent requests. Please wait a few minutes and try again." },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use("/api/users", usersRoutes);
app.use("/api/applicants", applicantsRoutes);
app.use("/api/payroll", payrollRoutes);
app.use("/api/posts", postsRoutes);
app.use("/api/emails", emailsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/job-postings", jobPostingsRoutes);
app.use("/api/conversations", conversationsRoutes);
app.use("/api/ai-agent", aiAgentLimiter, aiAgentRoutes);
app.use("/api/human-agent", humanAgentRoutes);
app.use("/api/agent-tasks", agentTasksRoutes);
app.use("/api/analytics", aiAgentLimiter, analyticsRoutes);
app.use("/api/payroll-runs", payrollRunsRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/privacy", privacyRoutes);

app.use((err, req, res, _next) => {
  if (err?.type === "entity.too.large" || err?.status === 413) {
    return res.status(413).json({ error: "That upload is too large. Files and pictures in one message can total 3 MB." });
  }
  if (err?.dbUnavailable) {
    logEvent("error", "database.unavailable", describeRequestError(req, err, 503));
    return res.status(503).json({ error: "The database is temporarily unavailable. Please try again shortly." });
  }
  if (err?.code === "22P02") {
    return res.status(400).json({ error: "Invalid identifier or field format." });
  }
  // Bad input that reaches the database is the caller's mistake (400), never a server fault (500):
  // a number too big for its column (an id like 99999999999999999999), text with a hidden null
  // character, text that is too long, a date that is not a date, a required field left out.
  if (err?.code === "22003") return res.status(400).json({ error: "A number is too large or too small." });
  if (err?.code === "22021" || err?.code === "22P05") {
    return res.status(400).json({ error: "The text contains a character that is not allowed." });
  }
  if (err?.code === "22001") return res.status(400).json({ error: "One of the fields is too long." });
  if (err?.code === "22007" || err?.code === "22008") {
    return res.status(400).json({ error: "One of the dates is not a valid date." });
  }
  if (err?.code === "23502") return res.status(400).json({ error: "A required field is missing." });
  if (err?.code === "23505") return res.status(409).json({ error: "That value already exists." });
  if (err?.code === "23503") return res.status(400).json({ error: "Referenced record does not exist." });
  if (err?.code === "23514") return res.status(400).json({ error: "Invalid value for one of the fields." });
  if (err?.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  // The person sees a short reference they can quote; the log line with the same id has the detail.
  logEvent("error", "request.failed", describeRequestError(req, err, 500));
  return res.status(500).json({ error: "Something went wrong on our side. Please try again in a moment.", requestId: req.id });
});

export default app;
