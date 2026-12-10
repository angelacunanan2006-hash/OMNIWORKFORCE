import "dotenv/config";
import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import usersRoutes from "./backend/routes/users.routes.js";
import applicantsRoutes from "./backend/routes/applicants.routes.js";
import payrollRoutes from "./backend/routes/payroll.routes.js";
import postsRoutes from "./backend/routes/posts.routes.js";
import emailsRoutes from "./backend/routes/emails.routes.js";
import notificationsRoutes from "./backend/routes/notifications.routes.js";
import jobPostingsRoutes from "./backend/routes/jobPostings.routes.js";
import conversationsRoutes from "./backend/routes/conversations.routes.js";
import payrollRunsRoutes from "./backend/routes/payrollRuns.routes.js";
import agentTasksRoutes from "./backend/routes/agentTasks.routes.js";
import aiAgentRoutes from "./backend/routes/aiAgent.routes.js";
import humanAgentRoutes from "./backend/routes/humanAgent.routes.js";
import analyticsRoutes from "./backend/routes/analytics.routes.js";
import auditRoutes from "./backend/routes/audit.routes.js";
import { AdaptiveRateLimitStore } from "./backend/services/pg-rate-limit-store.js";
import { initSocket } from "./backend/sockets/index.js";
import { bootstrapDatabase } from "./backend/config/bootstrapDemo.js";
import { createCorsOptionsDelegate } from "./backend/config/cors.js";

if (!process.env.JWT_SECRET || !process.env.JWT_SECRET.trim()) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
  // Remember that this secret is random per process, so MFA refuses to encrypt with it.
  process.env.JWT_SECRET_EPHEMERAL = "1";
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === "production";

function resolvePort(): number {
  const idx = process.argv.indexOf("--port");
  if (idx !== -1 && process.argv[idx + 1]) {
    const parsed = Number(process.argv[idx + 1]);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0) return envPort;
  return 3000;
}

const PORT = resolvePort();

async function startServer() {
  // Start database bootstrap immediately without blocking port 3000 binding;
  // all /api/* routes (except /api/health) await dbReadyPromise before querying.
  const dbReadyPromise = bootstrapDatabase().catch((err) => {
    console.error("Database bootstrap failed:", err);
    throw err;
  });

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Configure helmet so AI Studio iframe preview and Vite dev assets load cleanly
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

  // Prevent browsers or proxies from caching authenticated API payloads
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    next();
  });

  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

  // Ensure embedded/external Postgres schema & seed are ready before any API route runs
  app.use("/api", async (_req, _res, next) => {
    try {
      await dbReadyPromise;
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
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use("/api", apiLimiter);

  app.use("/api/users", usersRoutes);
  app.use("/api/applicants", applicantsRoutes);
  app.use("/api/payroll", payrollRoutes);
  app.use("/api/posts", postsRoutes);
  app.use("/api/emails", emailsRoutes);
  app.use("/api/notifications", notificationsRoutes);
  app.use("/api/job-postings", jobPostingsRoutes);
  app.use("/api/conversations", conversationsRoutes);
  const aiAgentLimiter = rateLimit({
  store: new AdaptiveRateLimitStore("aiAgentLimiter"),
  passOnStoreError: true,
    windowMs: 15 * 60 * 1000,
    limit: 60,
    message: { error: "Too many AI Agent requests. Please wait a few minutes and try again." },
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use("/api/ai-agent", aiAgentLimiter, aiAgentRoutes);
  app.use("/api/human-agent", humanAgentRoutes);
  app.use("/api/agent-tasks", agentTasksRoutes);
  app.use("/api/analytics", aiAgentLimiter, analyticsRoutes);

  app.use("/api/payroll-runs", payrollRunsRoutes);
app.use("/api/audit-logs", auditRoutes);

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.use((err: { code?: string; status?: number; type?: string; message?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err?.type === "entity.too.large" || err?.status === 413) {
      return res.status(413).json({ error: "That upload is too large. Files and pictures in one message can total 3 MB." });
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
    res.status(500).json({ error: "Internal server error" });
  });

  const httpServer = http.createServer(app);
  initSocket(httpServer);

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`OmniWorkforce running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start OmniWorkforce server:", err);
  process.exit(1);
});
