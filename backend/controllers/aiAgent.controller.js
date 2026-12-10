import { asyncHandler } from "../middleware/asyncHandler.js";
import { runWorkforceAgent, runWorkforceAgentStream } from "../services/aiAgent.service.js";
import { ROLES } from "../constants/roles.js";

const ROLE_CAPABILITIES = {
  [ROLES.ADMIN]: [
    "Manage users, roles, job postings & ATS candidates",
    "Run exact payroll summaries, record updates & payroll runs",
    "Inspect live hiring funnel & payroll variance analytics",
    "Publish/react/manage Main Board, emails & Team Messenger",
    "Open, claim, resolve support tickets & navigate any view",
  ],
  [ROLES.RECRUITERS_HR]: [
    "Add & advance candidates, inspect readiness & open roles",
    "Publish & react on Main Board, send emails & Team DMs",
    "Check your paid payslips & clear notifications",
    "Open, claim & resolve support tickets or navigate views",
  ],
  [ROLES.RECRUITMENT]: [
    "Add candidates, track open roles & funnel analytics",
    "Check paid payslips, react on Main Board & message teammates",
    "Send department emails, manage support tickets & navigate",
  ],
  [ROLES.PAYROLL]: [
    "Exact payroll totals, update records & create/review runs",
    "Publish payroll notices, react on Main Board & message staff",
    "Check ATS onboarding, manage support tickets & navigate",
  ],
  [ROLES.EMPLOYEE]: [
    "Break down paid payslips & statutory deductions",
    "React on Main Board, browse open roles & check notifications",
    "Send department emails, Team Messenger DMs & open support tickets",
  ],
};

function mapAgentError(err) {
  const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 502;
  const rawMsg = String(err?.message || "");
  let friendly = "The AI Agent could not complete your request right now. Please try again.";
  let retryable = true;

  if (status === 503 || /API_KEY_INVALID|PERMISSION_DENIED|API key/i.test(rawMsg)) {
    friendly =
      "AI service credentials are missing or invalid. Please check your configuration in Settings > Secrets.";
    retryable = false;
  } else if (status === 429 || /RESOURCE_EXHAUSTED|\bquota\b|\brate[\s_-]?limit/i.test(rawMsg)) {
    friendly =
      "AI usage quota was temporarily reached on the current API key. Please wait a moment and try again, or attach a billing-enabled API key in Settings > Secrets for higher limits.";
  } else if (err?.status && err.status >= 400 && err.status < 500 && rawMsg) {
    friendly = rawMsg;
  }

  return { status, friendly, retryable };
}

export const getCapabilities = asyncHandler(async (req, res) => {
  res.json({
    role: req.user.role,
    email: req.user.email,
    capabilities: ROLE_CAPABILITIES[req.user.role] || ROLE_CAPABILITIES[ROLES.EMPLOYEE],
  });
});

export const chat = asyncHandler(async (req, res) => {
  const { message, history, dashboardContext } = req.body || {};

  if (typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "Please enter a message for the AI agent." });
  }
  if (message.trim().length > 4000) {
    return res.status(400).json({ error: "Message is too long (maximum 4,000 characters)." });
  }

  const safeContext =
    typeof dashboardContext === "string" ? dashboardContext.trim().slice(0, 120) : "";

  try {
    const result = await runWorkforceAgent({
      user: req.user,
      req,
      message,
      history,
      dashboardContext: safeContext,
    });
    res.json(result);
  } catch (err) {
    console.error("AI Agent error:", err);
    const { status, friendly } = mapAgentError(err);
    res.status(status).json({ error: friendly });
  }
});

export const chatStream = asyncHandler(async (req, res) => {
  const { message, history, dashboardContext } = req.body || {};

  if (typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "Please enter a message for the AI agent." });
  }
  if (message.trim().length > 4000) {
    return res.status(400).json({ error: "Message is too long (maximum 4,000 characters)." });
  }

  const safeContext =
    typeof dashboardContext === "string" ? dashboardContext.trim().slice(0, 120) : "";

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const abortController = new AbortController();
  let streamClosed = false;

  req.on("close", () => {
    streamClosed = true;
    abortController.abort();
  });

  const writeSse = (eventType, payload) => {
    if (streamClosed || res.writableEnded) return;
    res.write(`event: ${eventType}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    await runWorkforceAgentStream({
      user: req.user,
      req,
      message,
      history,
      dashboardContext: safeContext,
      signal: abortController.signal,
      onEvent: (event) => {
        if (!event || !event.type) return;
        const { type, ...rest } = event;
        writeSse(type, rest);
      },
    });
  } catch (err) {
    if (err?.name !== "AbortError" && !streamClosed) {
      console.error("AI Agent stream error:", err);
      const { friendly, retryable } = mapAgentError(err);
      writeSse("error", { error: friendly, retryable });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});
