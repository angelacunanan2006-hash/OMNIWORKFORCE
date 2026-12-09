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
import aiAgentRoutes from "../backend/routes/aiAgent.routes.js";
import humanAgentRoutes from "../backend/routes/humanAgent.routes.js";
import analyticsRoutes from "../backend/routes/analytics.routes.js";
import { bootstrapDatabase } from "../backend/config/bootstrapDemo.js";
import { createCorsOptionsDelegate } from "../backend/config/cors.js";

if (!process.env.JWT_SECRET || !process.env.JWT_SECRET.trim()) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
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

app.use(
  helmet({
    contentSecurityPolicy: false,
    frameguard: false,
    referrerPolicy: { policy: "no-referrer" },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: false,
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
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: { error: "Too many login attempts. Please try again in 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/users/login", loginLimiter);

const captchaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  message: { error: "Too many verification requests. Please wait a few minutes and try again." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/users/captcha", captchaLimiter);
app.use("/api/users/setup-claim", loginLimiter);

const passwordResetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: { error: "Too many password reset requests. Please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/users/password/forgot", passwordResetRequestLimiter);

const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: { error: "Too many password reset attempts. Please request a new link later." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/users/password/reset", passwordResetLimiter);

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api", apiLimiter);

const aiAgentLimiter = rateLimit({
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
app.use("/api/analytics", aiAgentLimiter, analyticsRoutes);
app.use("/api/payroll-runs", payrollRunsRoutes);

app.use((err, _req, res, _next) => {
  if (err?.type === "entity.too.large" || err?.status === 413) {
    return res.status(413).json({ error: "Uploaded payload is too large. Please keep attachments under 4 MB." });
  }
  if (err?.code === "22P02") {
    return res.status(400).json({ error: "Invalid identifier or field format." });
  }
  if (err?.code === "23505") return res.status(409).json({ error: "That value already exists." });
  if (err?.code === "23503") return res.status(400).json({ error: "Referenced record does not exist." });
  if (err?.code === "23514") return res.status(400).json({ error: "Invalid value for one of the fields." });
  if (err?.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(err);
  return res.status(500).json({ error: "Internal server error" });
});

export default app;
