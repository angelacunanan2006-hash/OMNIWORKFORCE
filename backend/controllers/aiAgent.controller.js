import { asyncHandler } from "../middleware/asyncHandler.js";
import { executeTool, runWorkforceAgent, runWorkforceAgentStream } from "../services/aiAgent.service.js";
import { isAiTimeout } from "../services/ai-deadline.js";
import { settleApproval } from "../services/aiApproval.js";
import { DEFAULT_FILE_QUESTION, describeAttachments, prepareAiAttachments } from "../services/aiAttachments.js";
import { deleteAllConversations, deleteConversation, getConversation, listConversations, saveTurn } from "../services/aiConversations.js";
import { recordAudit } from "../services/audit.js";
import { draftEmail, readDraftRequest } from "../services/emailDraft.js";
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
  if (isAiTimeout(err)) {
    return {
      status: 504,
      friendly: "The AI took too long to answer, so I stopped waiting. Please try again, or ask a shorter question.",
      retryable: true,
    };
  }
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

/**
 * Reads and checks the body of a chat request (shared by the normal and the streaming reply).
 * @returns {{ error: string } | { message: string, history: unknown, dashboardContext: string, files: object[], conversationId: string }}
 */
function readChatRequest(body) {
  const { message, history, dashboardContext, attachments, conversationId } = body || {};

  const prepared = prepareAiAttachments(attachments);
  if (prepared.error) return { error: prepared.error };

  const text = typeof message === "string" ? message.trim() : "";
  if (!text && prepared.files.length === 0) return { error: "Please enter a message for the AI agent." };
  if (text.length > 4000) return { error: "Message is too long (maximum 4,000 characters)." };

  return {
    message: text || DEFAULT_FILE_QUESTION,
    history,
    dashboardContext: typeof dashboardContext === "string" ? dashboardContext.trim().slice(0, 120) : "",
    files: prepared.files,
    conversationId: typeof conversationId === "string" ? conversationId.slice(0, 80) : "",
  };
}

/** Files are sent to Google's Gemini service, so a use is logged (counts and kinds only, never names or contents). */
async function auditAttachments(req, files) {
  if (!files.length) return;
  await recordAudit(req, {
    action: "ai_agent.attachments",
    details: { via: "ai_assistant", files: files.length, kinds: [...new Set(files.map((f) => f.kind))].join(","), bytes: files.reduce((sum, f) => sum + f.size, 0) },
  });
}

/** Saves the finished turn to the person's history. A failure here never spoils the answer itself. */
async function rememberTurn(req, request, result) {
  try {
    return await saveTurn({
      user: req.user,
      conversationId: request.conversationId,
      userText: request.message === DEFAULT_FILE_QUESTION && request.files.length ? "" : request.message,
      attachments: describeAttachments(request.files),
      reply: result.reply,
      actions: result.actions,
      followUps: result.followUps,
    });
  } catch (err) {
    console.error("AI Agent history not saved:", err?.message || err);
    return null;
  }
}

// Drafts an email for the compose window. Nothing is sent and nothing is saved: the person reads the draft,
// changes it and sends it themselves. Only the size of the request goes in the audit log, never the text.
export const draftEmailText = asyncHandler(async (req, res) => {
  const request = readDraftRequest(req.body);
  if (request.error) return res.status(400).json({ error: request.error });
  try {
    const draft = await draftEmail(request.value, req.user.role);
    await recordAudit(req, {
      action: "ai_agent.email_draft",
      details: { via: "ai_assistant", hadDraft: Boolean(request.value.subject || request.value.body), isReply: Boolean(request.value.replyTo) },
    });
    res.json(draft);
  } catch (err) {
    console.error("AI email draft error:", err?.message || err);
    const { status, friendly } = mapAgentError(err);
    res.status(status).json({ error: err?.unusableDraft ? err.message : friendly });
  }
});

export const chat = asyncHandler(async (req, res) => {
  const request = readChatRequest(req.body);
  if (request.error) return res.status(400).json({ error: request.error });
  await auditAttachments(req, request.files);

  try {
    const result = await runWorkforceAgent({
      user: req.user,
      req,
      message: request.message,
      history: request.history,
      dashboardContext: request.dashboardContext,
      attachments: request.files,
    });
    const saved = await rememberTurn(req, request, result);
    res.json({ ...result, ...(saved ? { conversationId: saved.conversationId, conversationTitle: saved.title } : {}) });
  } catch (err) {
    console.error("AI Agent error:", err);
    const { status, friendly } = mapAgentError(err);
    res.status(status).json({ error: friendly });
  }
});

export const chatStream = asyncHandler(async (req, res) => {
  const request = readChatRequest(req.body);
  if (request.error) return res.status(400).json({ error: request.error });
  await auditAttachments(req, request.files);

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

  let finished = null;
  try {
    await runWorkforceAgentStream({
      user: req.user,
      req,
      message: request.message,
      history: request.history,
      dashboardContext: request.dashboardContext,
      attachments: request.files,
      signal: abortController.signal,
      onEvent: (event) => {
        if (!event || !event.type) return;
        const { type, ...rest } = event;
        if (type === "done") finished = rest;
        writeSse(type, rest);
      },
    });
    // The answer is complete: remember it, then tell the browser which conversation it belongs to.
    if (finished) {
      const saved = await rememberTurn(req, request, finished);
      if (saved) writeSse("saved", { conversationId: saved.conversationId, title: saved.title, created: saved.created });
    }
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

const APPROVAL_PROBLEMS = {
  "not-found": [404, "That approval was not found. Ask the assistant again."],
  "already-used": [409, "That approval was already used or cancelled."],
  expired: [410, "That approval expired. Ask the assistant again and confirm within a few minutes."],
};

/**
 * Confirm or Cancel button on an assistant card. Only the card's id is sent, never the details:
 * the server runs exactly what it saved when the card was made, once, for the same signed-in person.
 */
export const decideApproval = asyncHandler(async (req, res) => {
  const { approvalId, decision } = req.body || {};
  const settled = await settleApproval(req.user, approvalId, decision === "decline" ? "declined" : "approved");
  if (settled.kind !== "ok") {
    const [status, error] = APPROVAL_PROBLEMS[settled.kind] || APPROVAL_PROBLEMS["not-found"];
    return res.status(status).json({ error, code: settled.kind });
  }

  if (settled.decision === "declined") {
    await recordAudit(req, {
      action: "ai_agent.approval_declined",
      details: { via: "ai_assistant", tool: settled.tool },
    });
    return res.json({ status: "declined", label: "Cancelled", summary: "Nothing was changed.", mutated: false });
  }

  const outcome = await executeTool(settled.tool, settled.args, req.user, { req, approved: true });
  res.json({
    status: outcome.mutated ? "done" : "failed",
    label: outcome.label,
    summary: outcome.summary,
    mutated: Boolean(outcome.mutated),
    ...(outcome.navTarget ? { navTarget: outcome.navTarget } : {}),
  });
});

// ---- Chat history (each person sees only their own) ----

const iso = (value) => (value instanceof Date ? value.toISOString() : value ? new Date(value).toISOString() : null);

export const listHistory = asyncHandler(async (req, res) => {
  const rows = await listConversations(req.user);
  res.json(rows.map((row) => ({ id: row.id, title: row.title, updatedAt: iso(row.updated_at), messageCount: row.message_count })));
});

export const openHistory = asyncHandler(async (req, res) => {
  const conversation = await getConversation(req.user, req.params.id);
  if (!conversation) return res.status(404).json({ error: "That chat was not found. It may have been deleted." });
  res.json({
    id: conversation.id,
    title: conversation.title,
    messages: conversation.messages.map((row) => ({
      id: `h-${row.id}`,
      role: row.role,
      text: row.body,
      actions: row.actions || [],
      followUps: row.follow_ups || [],
      attachments: row.attachments || [],
      createdAt: iso(row.created_at),
    })),
  });
});

export const removeHistory = asyncHandler(async (req, res) => {
  const removed = await deleteConversation(req.user, req.params.id);
  if (!removed) return res.status(404).json({ error: "That chat was not found. It may have been deleted." });
  res.json({ deleted: 1 });
});

export const removeAllHistory = asyncHandler(async (req, res) => {
  res.json({ deleted: await deleteAllConversations(req.user) });
});
