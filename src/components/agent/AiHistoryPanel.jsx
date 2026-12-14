import { useEffect, useState } from "react";
import Icon from "../shared/Icon";
import "./AiHistoryPanel.css";

function whenLabel(iso) {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const yesterday = new Date(now.getTime() - 86400000).toDateString() === date.toDateString();
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today, ${time}`;
  if (yesterday) return `Yesterday, ${time}`;
  return date.toLocaleDateString([], { month: "short", day: "numeric", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

/**
 * The list of this person's saved AI chats: reopen one, delete one, or delete them all.
 * Deleting asks for a second click on the spot (no pop-up dialogs).
 */
export default function AiHistoryPanel({
  open,
  onClose,
  conversations,
  currentId,
  loading,
  error,
  busy = false,
  onLoad,
  onOpen,
  onDelete,
  onDeleteAll,
  compact = false,
  variant = "popover",
  onNewChat,
}) {
  const [confirming, setConfirming] = useState("");
  const [menuFor, setMenuFor] = useState("");
  const isSidebar = variant === "sidebar";

  useEffect(() => {
    if (open) onLoad?.();
    else {
      setConfirming("");
      setMenuFor("");
    }
    // Load each time the panel is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!menuFor) return undefined;
    const closeOnClickElsewhere = (event) => {
      if (!event.target.closest?.(".ai-history-menu, .ai-history-more")) setMenuFor("");
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMenuFor("");
    };
    document.addEventListener("mousedown", closeOnClickElsewhere);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnClickElsewhere);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuFor]);

  if (!open) return null;

  return (
    <section className={`ai-history ${compact ? "is-compact" : ""} ${isSidebar ? "is-sidebar" : ""}`} aria-label="Chat history">
      {isSidebar ? (
        <>
          <div className="ai-history-toprow">
            <button type="button" className="ai-history-new" onClick={onNewChat}>
              <Icon style={{ width: 15, height: 15 }}>
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </Icon>
              New chat
            </button>
            {/* Only shown where the list slides over the conversation (see the CSS), so it can be put away. */}
            <button type="button" className="ai-history-close ai-history-slide-close" onClick={onClose} aria-label="Close chat history">
              <Icon style={{ width: 14, height: 14 }}>
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </Icon>
            </button>
          </div>
          <h2 className="ai-history-recents">Recents</h2>
        </>
      ) : (
        <>
          <header className="ai-history-head">
            <h2>Chat history</h2>
            <button type="button" className="ai-history-close" onClick={onClose} aria-label="Close chat history">
              <Icon style={{ width: 14, height: 14 }}>
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </Icon>
            </button>
          </header>
          <p className="ai-history-note">Saved on the server for your account only. Files you attach are never saved, only their names.</p>
        </>
      )}

      {error && (
        <p className="ai-history-error" role="alert">
          {error}
        </p>
      )}

      {loading && conversations.length === 0 ? (
        <p className="ai-history-empty">Loading your chats…</p>
      ) : conversations.length === 0 ? (
        <p className="ai-history-empty">No saved chats yet. Your conversations with the AI assistant will appear here.</p>
      ) : (
        <ul className="ai-history-list">
          {conversations.map((item) => (
            <li key={item.id} className={`ai-history-item ${item.id === currentId ? "is-current" : ""}`}>
              {confirming === item.id ? (
                <div className="ai-history-confirm" role="group" aria-label={`Delete ${item.title}?`}>
                  <span>Delete this chat?</span>
                  <button
                    type="button"
                    className="ai-history-danger"
                    onClick={async () => {
                      setConfirming("");
                      await onDelete(item.id);
                    }}
                  >
                    Delete
                  </button>
                  <button type="button" className="ai-history-plain" onClick={() => setConfirming("")}>
                    Keep
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="ai-history-open"
                    disabled={busy}
                    title={busy ? "Wait for the current answer to finish" : undefined}
                    onClick={() => onOpen(item.id)}
                  >
                    <strong>{item.title}</strong>
                    <span>
                      {whenLabel(item.updatedAt)}
                      {item.messageCount ? ` · ${Math.ceil(item.messageCount / 2)} ${Math.ceil(item.messageCount / 2) === 1 ? "question" : "questions"}` : ""}
                    </span>
                  </button>
                  {isSidebar ? (
                    <>
                      <button
                        type="button"
                        className="ai-history-more"
                        aria-label={`Options for chat: ${item.title}`}
                        aria-haspopup="menu"
                        aria-expanded={menuFor === item.id}
                        onClick={() => setMenuFor((current) => (current === item.id ? "" : item.id))}
                      >
                        <Icon style={{ width: 16, height: 16 }}>
                          <circle cx="5" cy="12" r="1.6" />
                          <circle cx="12" cy="12" r="1.6" />
                          <circle cx="19" cy="12" r="1.6" />
                        </Icon>
                      </button>
                      {menuFor === item.id && (
                        <div className="ai-history-menu" role="menu" aria-label={`Options for chat: ${item.title}`}>
                          <button
                            type="button"
                            role="menuitem"
                            className="ai-history-menu-danger"
                            onClick={() => {
                              setMenuFor("");
                              setConfirming(item.id);
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <button type="button" className="ai-history-trash" onClick={() => setConfirming(item.id)} aria-label={`Delete chat: ${item.title}`}>
                      <Icon style={{ width: 14, height: 14 }}>
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6M14 11v6" />
                        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                      </Icon>
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {isSidebar && (
        <p className="ai-history-note">Saved for your account only. Files you attach are never saved, only their names.</p>
      )}

      {conversations.length > 0 && (
        <footer className="ai-history-foot">
          {confirming === "ALL" ? (
            <div className="ai-history-confirm" role="group" aria-label="Delete all chats?">
              <span>Delete all {conversations.length} chats?</span>
              <button
                type="button"
                className="ai-history-danger"
                onClick={async () => {
                  setConfirming("");
                  await onDeleteAll();
                }}
              >
                Delete all
              </button>
              <button type="button" className="ai-history-plain" onClick={() => setConfirming("")}>
                Keep
              </button>
            </div>
          ) : (
            <button type="button" className="ai-history-plain" onClick={() => setConfirming("ALL")}>
              Delete all history
            </button>
          )}
        </footer>
      )}
    </section>
  );
}
