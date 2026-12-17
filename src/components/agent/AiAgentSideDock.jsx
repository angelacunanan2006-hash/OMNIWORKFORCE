import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import AiAgentAvatar from "../shared/AiAgentAvatar";
import HumanAvatar from "../shared/HumanAvatar";
import { EASE_OUT, SPRING_SNAPPY } from "../shared/MotionPrimitives";
import { useAiAgentSession } from "./AiAgentSessionContext";
import AgentMessageContent from "./AgentMessageContent";
import AiApprovalCard from "./AiApprovalCard";
import AiHistoryPanel from "./AiHistoryPanel";
import AiAttachmentTray, { AiAttachButton, SentAttachments } from "./AiAttachmentTray";
import { useAiAttachments } from "./useAiAttachments";
import SlashCommandMenu from "./SlashCommandMenu";
import { getDashboardMeta, getQuickActionsForRole } from "./aiAgentCatalog";
import "./AiAgentSideDock.css";
import { friendlyMessage } from "../../utils/loadFailure";

export default function AiAgentSideDock({
  open,
  onToggle,
  role,
  email,
  activeNav,
  onExpandFull,
}) {
  const {
    messages,
    streaming,
    error,
    sendMessage,
    stopStreaming,
    retryMessage,
    clearSession,
    decideApproval,
    conversationId,
    conversations,
    historyLoading,
    historyError,
    loadHistory,
    openConversation,
    deleteConversation,
    deleteAllHistory,
  } = useAiAgentSession();

  const attachments = useAiAttachments();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [input, setInput] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  const dashboardMeta = useMemo(() => getDashboardMeta(activeNav, role), [activeNav, role]);
  const roleActions = useMemo(() => getQuickActionsForRole(role), [role]);

  const normalizedFilter = filterQuery.trim().toLowerCase();
  const visibleQuickActions = useMemo(() => {
    if (!normalizedFilter) return dashboardMeta.quickActions;
    return dashboardMeta.quickActions.filter((item) =>
      `${item.title} ${item.description} ${item.prompt}`
        .toLowerCase()
        .includes(normalizedFilter)
    );
  }, [dashboardMeta.quickActions, normalizedFilter]);

  const visibleMessages = useMemo(() => {
    if (!normalizedFilter) return messages;
    return messages.filter((msg) => {
      const actionText = (msg.actions || [])
        .map((a) => `${a.label} ${a.summary || ""}`)
        .join(" ");
      return `${msg.text || ""} ${actionText}`.toLowerCase().includes(normalizedFilter);
    });
  }, [messages, normalizedFilter]);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: streaming ? "auto" : "smooth", block: "end" });
    }
  }, [messages, streaming, open]);

  useEffect(() => {
    setInput("");
    setFilterQuery("");
    setActionsMenuOpen(false);
    setHistoryOpen(false);
    attachments.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, role]);

  const canSend = Boolean(input.trim()) || attachments.items.length > 0;

  const handleSubmitText = async (textToSend) => {
    const clean = (textToSend ?? input).trim();
    const hasFiles = !textToSend && attachments.items.length > 0;
    if ((!clean && !hasFiles) || streaming) return;
    let files = [];
    if (hasFiles) {
      try {
        files = await attachments.take();
      } catch (err) {
        attachments.setError(friendlyMessage(err, "Could not read the file."));
        return;
      }
    }
    if (!textToSend) setInput("");
    setActionsMenuOpen(false);
    setHistoryOpen(false);
    sendMessage(clean, { dashboardContext: dashboardMeta.label, attachments: files });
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
    sendMessage(action.prompt, { dashboardContext: dashboardMeta.label });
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

  if (!open) {
    return null;
  }

  return (
    <aside className="ai-side-dock" aria-label="OmniWorkforce AI Agent side panel">
      <header className="ai-dock-header">
        <div className="ai-dock-brand">
          <span className="ai-dock-icon" aria-hidden="true">
            <AiAgentAvatar thinking={streaming} />
          </span>
          <div className="ai-dock-title-wrap">
            <strong>OmniWorkforce AI</strong>
            <small>{streaming ? "Responding…" : "All-in-One Assistant"}</small>
          </div>
        </div>
        <div className="ai-dock-header-btns">
          <button
            type="button"
            className="ai-dock-icon-btn"
            title="Open full AI Agent tab"
            aria-label="Open full AI Agent tab"
            onClick={onExpandFull}
          >
            <Icon style={{ width: 14, height: 14 }}>
              <polyline points="15 3 21 3 21 9" />
              <polyline points="9 21 3 21 3 15" />
              <line x1="21" y1="3" x2="14" y2="10" />
              <line x1="3" y1="21" x2="10" y2="14" />
            </Icon>
          </button>
          <button
            type="button"
            className="ai-dock-icon-btn"
            title="Collapse AI side panel"
            aria-label="Collapse AI side panel"
            onClick={onToggle}
          >
            <Icon style={{ width: 15, height: 15 }}>
              <polyline points="9 18 15 12 9 6" />
            </Icon>
          </button>
        </div>
      </header>

      <div className="ai-dock-context-bar">
        <div className="ai-dock-meta-line">
          <span className="ai-dock-role-text">{role}</span>
          <span aria-hidden="true">·</span>
          <span className="ai-dock-screen-text">{dashboardMeta.label}</span>
        </div>
        <div className="ai-dock-bar-actions">
          <button
            type="button"
            className={`ai-dock-link-btn ${filterOpen || filterQuery ? "active" : ""}`}
            onClick={() => {
              setFilterOpen((prev) => {
                if (prev) setFilterQuery("");
                return !prev;
              });
            }}
          >
            Search
          </button>
          <button
            type="button"
            className={`ai-dock-link-btn ${historyOpen ? "active" : ""}`}
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((prev) => !prev)}
          >
            History
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              className="ai-dock-link-btn"
              onClick={() => {
                clearSession();
                attachments.clear();
                setFilterQuery("");
                setHistoryOpen(false);
              }}
            >
              New chat
            </button>
          )}
        </div>
      </div>

      <AiHistoryPanel
        compact
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        conversations={conversations}
        currentId={conversationId}
        loading={historyLoading}
        error={historyError}
        busy={streaming}
        onLoad={loadHistory}
        onOpen={async (id) => {
          if (await openConversation(id)) setHistoryOpen(false);
        }}
        onDelete={deleteConversation}
        onDeleteAll={deleteAllHistory}
      />

      {filterOpen && (
        <div className="ai-dock-search-bar">
          <input
            type="search"
            className="ai-dock-search-input"
            placeholder="Search chat messages…"
            aria-label="Search AI Agent chat messages"
            value={filterQuery}
            onChange={(event) => setFilterQuery(event.target.value)}
          />
          {filterQuery && (
            <button
              type="button"
              className="ai-dock-link-btn"
              onClick={() => setFilterQuery("")}
            >
              Reset
            </button>
          )}
        </div>
      )}

      <div className="ai-dock-thread" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="ai-dock-empty">
            <div className="ai-dock-empty-hero">
              <span className="ai-dock-empty-avatar" aria-hidden="true">
                <AiAgentAvatar />
              </span>
              <p className="ai-dock-empty-lead">
                Ask me to inspect live records, navigate screens, or run any{" "}
                <strong>{role}</strong> action.
              </p>
            </div>
            <div className="ai-dock-prompt-stack">
              {visibleQuickActions.length > 0 ? (
                visibleQuickActions.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    className="ai-dock-prompt-btn"
                    disabled={streaming}
                    onClick={() => handleSelectAction(action)}
                  >
                    <div className="ai-dock-prompt-head">
                      <strong>{action.title}</strong>
                      <span className="ai-dock-prompt-mode">
                        {action.mode === "prefill" ? "Draft" : "Run"}
                      </span>
                    </div>
                    <span className="ai-dock-prompt-desc">{action.description}</span>
                  </button>
                ))
              ) : (
                <p className="ai-dock-empty-lead">No quick actions match "{filterQuery}".</p>
              )}
            </div>
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="ai-dock-empty">
            <p className="ai-dock-empty-lead">
              No messages match <strong>"{filterQuery}"</strong>.
            </p>
            <button
              type="button"
              className="ai-dock-prompt-btn"
              onClick={() => setFilterQuery("")}
            >
              Clear search filter
            </button>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {visibleMessages.map((msg) => {
              const isStreamingMsg = msg.status === "streaming";
              const isStoppedMsg = msg.status === "stopped";
              return (
                <motion.div
                  key={msg.id}
                  className={`ai-dock-msg ${msg.role === "user" ? "mine" : "agent"}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, ease: EASE_OUT }}
                >
                  {msg.role !== "user" && (
                    <span className="ai-dock-msg-avatar" aria-hidden="true">
                      <AiAgentAvatar thinking={isStreamingMsg} />
                    </span>
                  )}
                  <div className={`ai-dock-bubble ${msg.isError ? "is-error" : ""}`}>
                    {msg.actions && msg.actions.length > 0 && (
                      <div className="ai-dock-tools" aria-label="System actions">
                        {msg.actions.map((act, i) => (
                          <div
                            key={act.id || `${act.tool}-${i}`}
                            className={`ai-dock-tool-step ${
                              act.state === "running"
                                ? "is-running"
                                : act.mutated
                                  ? "is-mutation"
                                  : ""
                            }`}
                          >
                            {act.state === "running" ? (
                              <span className="ai-step-spinner" aria-hidden="true" />
                            ) : (
                              <Icon style={{ width: 11, height: 11 }}>
                                <polyline points="20 6 9 17 4 12" />
                              </Icon>
                            )}
                            <span className="ai-dock-tool-label">{act.label}</span>
                            {act.summary && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="ai-dock-tool-summary">{act.summary}</span>
                              </>
                            )}
                            {act.approval && <AiApprovalCard approval={act.approval} onDecide={decideApproval} />}
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.role === "user" ? (
                      <>
                        {msg.text ? <p className="ai-dock-user-text">{msg.text}</p> : null}
                        <SentAttachments attachments={msg.attachments} />
                      </>
                    ) : msg.text ? (
                      <AgentMessageContent
                        text={msg.text}
                        compact
                        isStreaming={isStreamingMsg}
                      />
                    ) : isStreamingMsg ? (
                      <div className="ai-dock-thinking">
                        <span>{msg.livePhase || "Thinking…"}</span>
                        <span className="agent-dots" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                      </div>
                    ) : null}

                    {msg.role === "agent" && !isStreamingMsg && (
                      <div className="ai-dock-msg-footer">
                        <time>
                          {msg.time}
                          {isStoppedMsg ? " · Stopped" : ""}
                        </time>
                        <div className="ai-dock-msg-utils">
                          {msg.text && !msg.isError && (
                            <button
                              type="button"
                              className="ai-msg-util-btn"
                              onClick={() => handleCopy(msg)}
                            >
                              {copiedId === msg.id ? "Copied" : "Copy"}
                            </button>
                          )}
                          {(msg.isError || isStoppedMsg) && msg.sourcePrompt !== undefined && (
                            <button
                              type="button"
                              className="ai-msg-util-btn is-retry"
                              disabled={streaming}
                              onClick={() =>
                                retryMessage(msg.id, { dashboardContext: dashboardMeta.label })
                              }
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {msg.role === "user" && <time>{msg.time}</time>}

                    {msg.role === "agent" &&
                      !isStreamingMsg &&
                      !msg.isError &&
                      Array.isArray(msg.followUps) &&
                      msg.followUps.length > 0 && (
                        <div className="ai-dock-followups">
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
                  {msg.role === "user" && (
                    <span className="ai-dock-msg-avatar user" aria-hidden="true">
                      <HumanAvatar name={email || role} />
                    </span>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="ai-dock-error" role="alert">
          {error}
        </div>
      )}

      <div className="ai-dock-composer-wrap">
        <SlashCommandMenu
          open={actionsMenuOpen}
          items={roleActions}
          onSelect={handleSelectAction}
          onClose={() => setActionsMenuOpen(false)}
          compact
        />
        <div className="ai-dock-composer-toolbar">
          <button
            type="button"
            className={`ai-cmd-trigger-btn ${actionsMenuOpen ? "active" : ""}`}
            disabled={streaming}
            onClick={() => setActionsMenuOpen((prev) => !prev)}
          >
            <Icon style={{ width: 12, height: 12 }}>
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </Icon>
            <span>Quick actions</span>
          </button>
          <AiAttachButton compact onPick={attachments.add} disabled={streaming || attachments.items.length >= 3} />
        </div>
        <AiAttachmentTray items={attachments.items} error={attachments.error} onRemove={attachments.remove} disabled={streaming} />
        <form
          className="ai-dock-composer"
          onDragOver={(event) => {
            if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
          }}
          onDrop={(event) => {
            if (!event.dataTransfer?.files?.length) return;
            event.preventDefault();
            if (!streaming) attachments.add(event.dataTransfer.files);
          }}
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
            rows={2}
            placeholder={attachments.items.length ? "Add a question about the files (optional)…" : "Ask OmniWorkforce AI anything…"}
            aria-label="Ask OmniWorkforce AI Agent"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={(event) => {
              if (event.clipboardData?.files?.length && !streaming) {
                event.preventDefault();
                attachments.add(event.clipboardData.files);
              }
            }}
            disabled={streaming}
          />
          {streaming ? (
            <motion.button
              type="submit"
              className="ai-dock-stop-btn"
              whileTap={{ scale: 0.95 }}
              aria-label="Stop generating"
              title="Stop generating"
            >
              <Icon style={{ width: 13, height: 13 }}>
                <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
              </Icon>
            </motion.button>
          ) : (
            <motion.button
              type="submit"
              className="btn-primary ai-dock-send-btn"
              disabled={!canSend}
              whileTap={canSend ? { scale: 0.95 } : undefined}
              aria-label="Send to AI Agent"
            >
              <Icon style={{ width: 14, height: 14 }}>
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </Icon>
            </motion.button>
          )}
        </form>
      </div>
    </aside>
  );
}
