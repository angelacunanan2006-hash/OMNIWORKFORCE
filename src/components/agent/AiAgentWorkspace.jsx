import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import AiAgentAvatar from "../shared/AiAgentAvatar";
import HumanAvatar from "../shared/HumanAvatar";
import { EASE_OUT } from "../shared/MotionPrimitives";
import { useAiAgentSession } from "./AiAgentSessionContext";
import AgentMessageContent from "./AgentMessageContent";
import AiApprovalCard from "./AiApprovalCard";
import SlashCommandMenu from "./SlashCommandMenu";
import { getQuickActionCategories, getQuickActionsForRole } from "./aiAgentCatalog";
import "./AiAgentWorkspace.css";

export default function AiAgentWorkspace({
  role,
  email,
  authHeader,
  showToast,
  onEscalateToHuman,
}) {
  const {
    messages,
    streaming,
    error,
    setError,
    sendMessage,
    stopStreaming,
    retryMessage,
    clearSession,
    decideApproval,
  } = useAiAgentSession();

  const [input, setInput] = useState("");
  const [escalating, setEscalating] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  const roleActions = useMemo(() => getQuickActionsForRole(role), [role]);
  const categories = useMemo(() => getQuickActionCategories(role), [role]);
  const starterActions = useMemo(() => roleActions.slice(0, 4), [roleActions]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: streaming ? "auto" : "smooth", block: "end" });
  }, [messages, streaming]);

  // Auto-grow textarea height smoothly up to 160px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const handleSubmitText = (textToSend) => {
    const clean = (textToSend ?? input).trim();
    if (!clean || streaming) return;
    if (!textToSend) setInput("");
    setActionsMenuOpen(false);
    sendMessage(clean, { dashboardContext: "AI Agent Workspace" });
  };

  const handleSelectAction = (action) => {
    setActionsMenuOpen(false);
    if (action.mode === "prefill") {
      setInput(action.prompt);
      setTimeout(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(action.prompt.length, action.prompt.length);
        }
      }, 0);
      return;
    }
    setInput("");
    sendMessage(action.prompt, { dashboardContext: "AI Agent Workspace" });
  };

  const handleCopy = (msg) => {
    if (!msg?.text) return;
    navigator.clipboard?.writeText(msg.text).then(
      () => {
        setCopiedId(msg.id);
        setTimeout(() => setCopiedId((prev) => (prev === msg.id ? "" : prev)), 1600);
      },
      () => {}
    );
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSubmitText();
    }
  };

  const escalateToHumanAgent = async () => {
    if (escalating) return;
    setEscalating(true);
    setError("");
    try {
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      const subject = lastUser
        ? `AI Handoff: ${lastUser.text.slice(0, 95)}`
        : `Live Human Specialist Request (${role})`;
      const contextLines = messages
        .slice(-6)
        .map((m) => `${m.role === "user" ? "User" : "AI Agent"}: ${(m.text || "").slice(0, 260)}`)
        .join("\n");
      const department = /payroll|payslip|salary|tax|deduction|night diff/i.test(
        subject + contextLines
      )
        ? "Payroll & Benefits"
        : /candidate|applicant|interview|recruit|job/i.test(subject + contextLines)
          ? "Recruitment"
          : /hmo|leave|hr|onboard/i.test(subject + contextLines)
            ? "HR & People Ops"
            : "Admin & IT Support";

      const response = await fetch("/api/human-agent/tickets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader || {}),
        },
        body: JSON.stringify({
          department,
          priority: "High",
          subject,
          message:
            lastUser?.text ||
            "Requesting live assistance from an OmniWorkforce human specialist.",
          source: "AI Escalation",
          aiContext:
            contextLines ||
            `Escalated directly from Workforce AI Agent by ${email} (${role}).`,
        }),
      });
      const ticket = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(ticket?.error || "Could not hand off to a human specialist.");
      }
      showToast?.(`Escalated to Human Agent Desk (${ticket.ticket_code}).`);
      onEscalateToHuman?.(ticket.id);
    } catch (err) {
      setError(err?.message || "Could not escalate to a human agent.");
    } finally {
      setEscalating(false);
    }
  };

  return (
    <section className="agent-gemini-shell" aria-label="OmniWorkforce AI Agent">
      <header className="agent-gemini-topbar">
        <div className="agent-gemini-brand">
          <span className="agent-gemini-icon" aria-hidden="true">
            <AiAgentAvatar thinking={streaming} />
          </span>
          <div className="agent-gemini-title">
            <h1>OmniWorkforce AI</h1>
            <span>{role}</span>
          </div>
        </div>
        <div className="agent-gemini-top-actions">
          <button
            type="button"
            className="agent-top-btn"
            disabled={escalating}
            onClick={escalateToHumanAgent}
          >
            {escalating ? "Connecting…" : "Human Support"}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              className="agent-top-btn"
              onClick={() => {
                clearSession();
                setInput("");
              }}
            >
              New chat
            </button>
          )}
        </div>
      </header>

      <div className="agent-gemini-scroll" role="log" aria-live="polite">
        <div className="agent-gemini-column">
          {messages.length === 0 ? (
            <div className="agent-gemini-welcome">
              <div className="agent-welcome-emblem" aria-hidden="true">
                <AiAgentAvatar />
              </div>
              <h2>How can I help with OmniWorkforce today?</h2>
              <p>
                Ask anything or run live actions across your authorized <strong>{role}</strong>{" "}
                workspace—payroll, hiring pipeline, Main Board, emails, and support.
              </p>

              <div className="agent-starter-grid">
                {starterActions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="agent-starter-card"
                    disabled={streaming}
                    onClick={() => handleSelectAction(item)}
                  >
                    <strong>{item.title}</strong>
                    <span>{item.description}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="agent-gemini-thread">
              <AnimatePresence initial={false}>
                {messages.map((msg) => {
                  const isStreamingMsg = msg.status === "streaming";
                  const isStoppedMsg = msg.status === "stopped";
                  const isUser = msg.role === "user";

                  return (
                    <motion.div
                      key={msg.id}
                      className={`agent-turn ${isUser ? "is-user" : "is-agent"}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: EASE_OUT }}
                    >
                      {isUser ? (
                        <div className="agent-user-row">
                          <div className="agent-user-pill">
                            <p className="agent-user-text">{msg.text}</p>
                          </div>
                          <div className="agent-user-avatar" aria-hidden="true">
                            <HumanAvatar name={email || role} />
                          </div>
                        </div>
                      ) : (
                        <div className="agent-response-row">
                          <div className="agent-avatar" aria-hidden="true">
                            <AiAgentAvatar thinking={isStreamingMsg} />
                          </div>
                          <div className={`agent-response-body ${msg.isError ? "is-error" : ""}`}>
                            {msg.actions && msg.actions.length > 0 && (
                              <div className="agent-actions-trace" aria-label="Completed system checks">
                                {msg.actions.map((action, idx) => (
                                  <div
                                    key={action.id || `${action.tool}-${idx}`}
                                    className={`agent-action-row ${
                                      action.state === "running"
                                        ? "is-running"
                                        : action.mutated
                                          ? "is-mutation"
                                          : ""
                                    }`}
                                  >
                                    {action.state === "running" ? (
                                      <span className="ai-step-spinner" aria-hidden="true" />
                                    ) : (
                                      <Icon style={{ width: 13, height: 13 }}>
                                        <polyline points="20 6 9 17 4 12" />
                                      </Icon>
                                    )}
                                    <strong>{action.label}</strong>
                                    {action.summary && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>{action.summary}</span>
                                      </>
                                    )}
                                    {action.approval && (
                                      <AiApprovalCard approval={action.approval} onDecide={decideApproval} />
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                            {msg.text ? (
                              <AgentMessageContent text={msg.text} isStreaming={isStreamingMsg} />
                            ) : isStreamingMsg ? (
                              <div className="agent-thinking-inline">
                                <span>{msg.livePhase || "Thinking…"}</span>
                                <span className="agent-dots" aria-hidden="true">
                                  <i />
                                  <i />
                                  <i />
                                </span>
                              </div>
                            ) : null}

                            {!isStreamingMsg && (
                              <div className="agent-msg-footer">
                                <div className="agent-msg-time">
                                  {msg.time}
                                  {isStoppedMsg ? " · Stopped" : ""}
                                </div>
                                <div className="agent-msg-utils">
                                  {msg.text && !msg.isError && (
                                    <button
                                      type="button"
                                      className="ai-msg-util-btn"
                                      onClick={() => handleCopy(msg)}
                                    >
                                      {copiedId === msg.id ? "Copied" : "Copy"}
                                    </button>
                                  )}
                                  {(msg.isError || isStoppedMsg) && msg.sourcePrompt && (
                                    <button
                                      type="button"
                                      className="ai-msg-util-btn is-retry"
                                      disabled={streaming}
                                      onClick={() =>
                                        retryMessage(msg.id, {
                                          dashboardContext: "AI Agent Workspace",
                                        })
                                      }
                                    >
                                      Retry
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            {!isStreamingMsg &&
                              !msg.isError &&
                              Array.isArray(msg.followUps) &&
                              msg.followUps.length > 0 && (
                                <div className="agent-followups">
                                  {msg.followUps.map((item) => (
                                    <button
                                      key={item.label}
                                      type="button"
                                      className="ai-followup-btn"
                                      disabled={streaming}
                                      onClick={() => handleSubmitText(item.prompt)}
                                    >
                                      {item.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="agent-gemini-composer-dock">
        <div className="agent-gemini-column">
          {error && (
            <div className="agent-inline-error" role="alert">
              {error}
            </div>
          )}

          <div className="agent-gemini-input-shell">
            <SlashCommandMenu
              open={actionsMenuOpen}
              items={roleActions}
              categories={categories}
              onSelect={handleSelectAction}
              onClose={() => setActionsMenuOpen(false)}
            />

            <form
              className="agent-gemini-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (streaming) {
                  stopStreaming();
                } else {
                  handleSubmitText();
                }
              }}
            >
              <textarea
                ref={textareaRef}
                className="agent-gemini-textarea"
                rows={1}
                placeholder="Ask OmniWorkforce AI anything…"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                disabled={streaming}
                aria-label="Ask OmniWorkforce AI"
              />

              <div className="agent-gemini-form-bar">
                <button
                  type="button"
                  className={`agent-quick-trigger ${actionsMenuOpen ? "active" : ""}`}
                  disabled={streaming}
                  onClick={() => setActionsMenuOpen((prev) => !prev)}
                >
                  <Icon style={{ width: 14, height: 14 }}>
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </Icon>
                  <span>Quick actions</span>
                </button>

                <div className="agent-gemini-submit-wrap">
                  {streaming ? (
                    <motion.button
                      type="submit"
                      className="agent-stop-btn"
                      whileTap={{ scale: 0.96 }}
                    >
                      <Icon style={{ width: 13, height: 13 }}>
                        <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
                      </Icon>
                      <span>Stop</span>
                    </motion.button>
                  ) : (
                    <motion.button
                      type="submit"
                      className="agent-gemini-send-btn"
                      disabled={!input.trim()}
                      whileTap={input.trim() ? { scale: 0.95 } : undefined}
                      aria-label="Send message"
                    >
                      <Icon style={{ width: 16, height: 16 }}>
                        <line x1="22" y1="2" x2="11" y2="13" />
                        <polygon points="22 2 15 22 11 13 2 9 22 2" />
                      </Icon>
                    </motion.button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
