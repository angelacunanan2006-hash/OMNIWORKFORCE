import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { adminApiRequest } from "../../hooks/useAdminRows";
import Icon from "../shared/Icon";
import HumanAvatar from "../shared/HumanAvatar";
import { EASE_OUT, SPRING_SNAPPY } from "../shared/MotionPrimitives";
import "./HumanAgentWorkspace.css";
import { friendlyMessage } from "../../utils/loadFailure";
import useFallbackRefresh, { OPEN_CHAT_REFRESH_MS, sameItems } from "../../hooks/useFallbackRefresh";

// What makes a request look different: its status, who has it, how many messages it holds, and its last change.
const TICKET_SIGNATURE = (t) => `${t.id}|${t.status}|${t.assigned_agent_id ?? ""}|${t.message_count ?? ""}|${t.updated_at ?? ""}`;

const DEPARTMENTS = [
  "HR & People Ops",
  "Recruitment",
  "Payroll & Benefits",
  "Admin & IT Support",
];

const PRIORITIES = ["Normal", "High", "Urgent"];
const AVAILABILITIES = ["Online", "Busy", "Away"];
const STATUS_FILTERS = ["All", "Waiting", "In Progress", "Resolved"];

const QUICK_REPLIES = [
  "Hi! I've claimed your request and I'm reviewing your BPO account details now.",
  "I've verified your payroll cutoff record and forwarded the adjustment for approval.",
  "Your HR document request has been queued — I will send the updated form shortly.",
  "Thank you for reaching out! Is there anything else I can assist you with today?",
];

function getInitials(name = "") {
  return (name || "?")
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

function formatTime(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatShortDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function HumanAgentWorkspace({
  role,
  email,
  authHeader,
  socket,
  showToast,
  initialTicketId,
  onClearInitialTicket,
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isHumanAgent, setIsHumanAgent] = useState(false);
  const [myAvailability, setMyAvailability] = useState("Online");
  const [agents, setAgents] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [statusFilter, setStatusFilter] = useState("All");
  const [selectedTicketId, setSelectedTicketId] = useState("");
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [sending, setSending] = useState(false);
  const [updatingTicket, setUpdatingTicket] = useState(false);

  // New live human agent request modal
  const [requestOpen, setRequestOpen] = useState(false);
  const [reqDepartment, setReqDepartment] = useState("HR & People Ops");
  const [reqPriority, setReqPriority] = useState("Normal");
  const [reqSubject, setReqSubject] = useState("");
  const [reqMessage, setReqMessage] = useState("");
  const [submittingRequest, setSubmittingRequest] = useState(false);

  const bottomRef = useRef(null);

  const selectedTicket = useMemo(
    () => tickets.find((t) => String(t.id) === String(selectedTicketId)) || null,
    [tickets, selectedTicketId]
  );

  const loadOverview = async (preferredTicketId) => {
    try {
      const data = await adminApiRequest("/human-agent/overview", authHeader);
      setIsHumanAgent(Boolean(data.isHumanAgent));
      if (data.myAvailability) setMyAvailability(data.myAvailability);
      setAgents(Array.isArray(data.agents) ? data.agents : []);
      const rows = Array.isArray(data.tickets) ? data.tickets : [];
      setTickets(rows);
      setError("");

      const target = preferredTicketId || initialTicketId;
      if (target && rows.some((t) => String(t.id) === String(target))) {
        setSelectedTicketId(String(target));
        if (initialTicketId) onClearInitialTicket?.();
      } else if (!selectedTicketId && rows.length > 0) {
        setSelectedTicketId(String(rows[0].id));
      }
    } catch (err) {
      setError(friendlyMessage(err, "Could not load Human Agent Desk."));
    } finally {
      setLoading(false);
    }
  };

  const loadMessages = async (ticketId) => {
    if (!ticketId) {
      setMessages([]);
      return;
    }
    setMessagesLoading(true);
    try {
      const data = await adminApiRequest(`/human-agent/tickets/${ticketId}/messages`, authHeader);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      if (data.ticket) {
        setTickets((prev) =>
          prev.map((item) => (String(item.id) === String(data.ticket.id) ? data.ticket : item))
        );
      }
    } catch (err) {
      setError(friendlyMessage(err, "Could not load session messages."));
    } finally {
      setMessagesLoading(false);
    }
  };

  useEffect(() => {
    loadOverview(initialTicketId);
  }, [authHeader, initialTicketId]);

  useEffect(() => {
    if (selectedTicketId) {
      loadMessages(selectedTicketId);
    } else {
      setMessages([]);
    }
  }, [selectedTicketId, authHeader]);

  // Real-time Socket.IO event listeners with idempotent state updates
  useEffect(() => {
    if (!socket) return undefined;

    const upsertTicket = (ticket) => {
      if (!ticket?.id) return;
      setTickets((prev) => {
        const exists = prev.some((item) => String(item.id) === String(ticket.id));
        if (exists) {
          return prev.map((item) => (String(item.id) === String(ticket.id) ? ticket : item));
        }
        return [ticket, ...prev];
      });
    };

    const onAgentsUpdated = (nextAgents) => {
      if (Array.isArray(nextAgents)) setAgents(nextAgents);
    };

    const onTicketCreated = (ticket) => {
      upsertTicket(ticket);
    };

    const onTicketUpdated = (ticket) => {
      upsertTicket(ticket);
    };

    const onMessageNew = ({ ticketId, message, ticket }) => {
      if (ticket) upsertTicket(ticket);
      if (String(ticketId) === String(selectedTicketId) && message?.id) {
        setMessages((prev) =>
          prev.some((m) => String(m.id) === String(message.id)) ? prev : [...prev, message]
        );
      }
    };

    socket.on("human-agent:agents-updated", onAgentsUpdated);
    socket.on("human-agent:ticket-created", onTicketCreated);
    socket.on("human-agent:ticket-updated", onTicketUpdated);
    socket.on("human-agent:message-new", onMessageNew);

    return () => {
      socket.off("human-agent:agents-updated", onAgentsUpdated);
      socket.off("human-agent:ticket-created", onTicketCreated);
      socket.off("human-agent:ticket-updated", onTicketUpdated);
      socket.off("human-agent:message-new", onMessageNew);
    };
  }, [socket, selectedTicketId]);

  // The hosted website has no live connection. Once a minute, quietly look for new requests and replies; nothing
  // is redrawn or scrolled when nothing changed, and a failed refresh says nothing.
  useFallbackRefresh(socket, async () => {
    const data = await adminApiRequest("/human-agent/overview", authHeader);
    if (data.myAvailability) setMyAvailability(data.myAvailability);
    if (Array.isArray(data.agents)) setAgents(data.agents);
    if (Array.isArray(data.tickets)) setTickets((current) => (sameItems(current, data.tickets, TICKET_SIGNATURE) ? current : data.tickets));
  });
  // While a request is open, look for new replies every few seconds.
  useFallbackRefresh(
    socket,
    async () => {
      const latest = await adminApiRequest(`/human-agent/tickets/${selectedTicketId}/messages`, authHeader);
      if (Array.isArray(latest.messages)) setMessages((current) => (sameItems(current, latest.messages, (m) => String(m.id)) ? current : latest.messages));
    },
    { enabled: Boolean(selectedTicketId), intervalMs: OPEN_CHAT_REFRESH_MS }
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const queueCounts = useMemo(() => {
    const counts = { All: tickets.length, Waiting: 0, "In Progress": 0, Resolved: 0 };
    for (const t of tickets) {
      if (counts[t.status] !== undefined) counts[t.status] += 1;
    }
    return counts;
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    if (statusFilter === "All") return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const changeAvailability = async (nextAvailability) => {
    if (!isHumanAgent || nextAvailability === myAvailability) return;
    const prev = myAvailability;
    setMyAvailability(nextAvailability);
    try {
      const data = await adminApiRequest("/human-agent/availability", authHeader, {
        method: "PATCH",
        body: JSON.stringify({ availability: nextAvailability }),
      });
      if (Array.isArray(data.agents)) setAgents(data.agents);
      showToast?.(`Human Agent status set to ${nextAvailability}.`);
    } catch (err) {
      setMyAvailability(prev);
      setError(friendlyMessage(err, "Could not update availability."));
    }
  };

  const createSupportRequest = async (event) => {
    event.preventDefault();
    if (!reqSubject.trim() || !reqMessage.trim() || submittingRequest) return;
    setSubmittingRequest(true);
    setError("");
    try {
      const ticket = await adminApiRequest("/human-agent/tickets", authHeader, {
        method: "POST",
        body: JSON.stringify({
          department: reqDepartment,
          priority: reqPriority,
          subject: reqSubject.trim(),
          message: reqMessage.trim(),
          source: "Direct",
        }),
      });
      setRequestOpen(false);
      setReqSubject("");
      setReqMessage("");
      setTickets((prev) =>
        prev.some((t) => String(t.id) === String(ticket.id)) ? prev : [ticket, ...prev]
      );
      setSelectedTicketId(String(ticket.id));
      showToast?.(`Live Human Agent request ${ticket.ticket_code} opened.`);
    } catch (err) {
      setError(friendlyMessage(err, "Could not create support request."));
    } finally {
      setSubmittingRequest(false);
    }
  };

  const sendReply = async (event) => {
    if (event) event.preventDefault();
    if (!selectedTicket || !replyBody.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      const data = await adminApiRequest(
        `/human-agent/tickets/${selectedTicket.id}/messages`,
        authHeader,
        {
          method: "POST",
          body: JSON.stringify({ body: replyBody.trim() }),
        }
      );
      if (data.message?.id) {
        setMessages((prev) =>
          prev.some((m) => String(m.id) === String(data.message.id))
            ? prev
            : [...prev, data.message]
        );
      }
      if (data.ticket) {
        setTickets((prev) =>
          prev.map((item) => (String(item.id) === String(data.ticket.id) ? data.ticket : item))
        );
      }
      setReplyBody("");
    } catch (err) {
      setError(friendlyMessage(err, "Could not send reply."));
    } finally {
      setSending(false);
    }
  };

  const handleClaim = async () => {
    if (!selectedTicket || updatingTicket) return;
    setUpdatingTicket(true);
    try {
      const data = await adminApiRequest(
        `/human-agent/tickets/${selectedTicket.id}/claim`,
        authHeader,
        { method: "PATCH" }
      );
      if (data.ticket) {
        setTickets((prev) =>
          prev.map((item) => (String(item.id) === String(data.ticket.id) ? data.ticket : item))
        );
      }
      if (Array.isArray(data.messages)) setMessages(data.messages);
      showToast?.(`Claimed ${selectedTicket.ticket_code}. You are now live.`);
    } catch (err) {
      setError(friendlyMessage(err, "Could not claim ticket."));
    } finally {
      setUpdatingTicket(false);
    }
  };

  const handleTransfer = async (targetDept) => {
    if (!selectedTicket || updatingTicket || targetDept === selectedTicket.department) return;
    setUpdatingTicket(true);
    try {
      const data = await adminApiRequest(
        `/human-agent/tickets/${selectedTicket.id}/transfer`,
        authHeader,
        {
          method: "PATCH",
          body: JSON.stringify({ department: targetDept }),
        }
      );
      if (data.ticket) {
        setTickets((prev) =>
          prev.map((item) => (String(item.id) === String(data.ticket.id) ? data.ticket : item))
        );
      }
      if (Array.isArray(data.messages)) setMessages(data.messages);
      showToast?.(`Transferred ${selectedTicket.ticket_code} to ${targetDept}.`);
    } catch (err) {
      setError(friendlyMessage(err, "Could not transfer ticket."));
    } finally {
      setUpdatingTicket(false);
    }
  };

  const handleStatusChange = async (nextStatus) => {
    if (!selectedTicket || updatingTicket) return;
    setUpdatingTicket(true);
    try {
      const data = await adminApiRequest(
        `/human-agent/tickets/${selectedTicket.id}/status`,
        authHeader,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      if (data.ticket) {
        setTickets((prev) =>
          prev.map((item) => (String(item.id) === String(data.ticket.id) ? data.ticket : item))
        );
      }
      if (Array.isArray(data.messages)) setMessages(data.messages);
      showToast?.(`${selectedTicket.ticket_code} marked ${nextStatus}.`);
    } catch (err) {
      setError(friendlyMessage(err, "Could not update ticket status."));
    } finally {
      setUpdatingTicket(false);
    }
  };

  const onlineAgentsCount = agents.filter((a) => a.availability === "Online").length;

  return (
    <section className="human-agent-page">
      <div className="human-agent-header">
        <div>
          <h1>Live Human Agent Desk</h1>
          <p>
            {isHumanAgent
              ? `Real-time human specialist console for ${role}. Claim incoming requests, handle AI escalations, and assist staff live.`
              : "Connect directly with live OmniWorkforce HR, Recruitment, Payroll, and Admin specialists in real time."}
          </p>
        </div>

        <div className="human-agent-header-actions">
          {isHumanAgent && (
            <div className="agent-availability-switch" role="group" aria-label="My agent availability">
              {AVAILABILITIES.map((status) => (
                <button
                  key={status}
                  type="button"
                  className={`avail-btn ${status.toLowerCase()} ${myAvailability === status ? "active" : ""}`}
                  onClick={() => changeAvailability(status)}
                >
                  <span className={`avail-dot ${status.toLowerCase()}`} />
                  <span>{status}</span>
                </button>
              ))}
            </div>
          )}

          <motion.button
            type="button"
            className="btn-primary btn-small human-new-req-btn"
            onClick={() => setRequestOpen(true)}
            whileTap={{ scale: 0.96 }}
          >
            <Icon style={{ width: 15, height: 15 }}>
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <line x1="12" y1="8" x2="12" y2="14" />
              <line x1="9" y1="11" x2="15" y2="11" />
            </Icon>
            <span>{isHumanAgent ? "New Ticket" : "Request Live Agent"}</span>
          </motion.button>
        </div>
      </div>

      {/* Live BPO Human Specialists Strip */}
      <section className="dash-card human-roster-card" aria-label="Live BPO Human Specialists">
        <div className="human-roster-head">
          <h2>BPO Human Specialists Roster</h2>
          <span className="human-roster-meta">
            {onlineAgentsCount} of {agents.length} specialists online now
          </span>
        </div>
        <div className="human-roster-grid">
          {agents.map((agent) => (
            <div className="human-specialist-tile" key={agent.user_id}>
              <div className="human-specialist-top">
                <span className="human-specialist-avatar" aria-hidden="true">
                  <HumanAvatar name={agent.display_name} />
                  <i className={`avail-dot ${String(agent.availability || "Online").toLowerCase()}`} />
                </span>
                <div className="human-specialist-info">
                  <strong>{agent.display_name}</strong>
                  <span>{agent.department}</span>
                </div>
                <span className={`human-avail-label ${String(agent.availability || "Online").toLowerCase()}`}>
                  {agent.availability}
                </span>
              </div>
              <p className="human-specialist-specialty">{agent.specialty}</p>
              <div className="human-specialist-foot">
                <span>{agent.shift_label}</span>
                <span>{agent.active_tickets || 0} active</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {error && (
        <div className="admin-notice admin-notice-error" role="alert">
          {error}
        </div>
      )}

      {/* Two-Pane Real-Time Queue + Live Chat Desk */}
      <div className="human-desk-shell">
        <aside className="human-queue-pane">
          <div className="human-queue-header">
            <strong>{isHumanAgent ? "Live Support Queue" : "My Support Sessions"}</strong>
            <span className="human-queue-count">{tickets.length}</span>
          </div>

          <div className="human-queue-filters" role="tablist" aria-label="Filter support queue">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                role="tab"
                aria-selected={statusFilter === st}
                className={`human-filter-btn ${statusFilter === st ? "active" : ""}`}
                onClick={() => setStatusFilter(st)}
              >
                <span>{st}</span>
                <em>{queueCounts[st] || 0}</em>
              </button>
            ))}
          </div>

          <div className="human-queue-list">
            {loading ? (
              <div className="human-queue-empty">Loading live queue…</div>
            ) : filteredTickets.length === 0 ? (
              <div className="human-queue-empty">
                No {statusFilter === "All" ? "" : statusFilter.toLowerCase()} support sessions.
              </div>
            ) : (
              filteredTickets.map((ticket) => {
                const active = String(ticket.id) === String(selectedTicketId);
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    className={`human-ticket-item ${active ? "active" : ""}`}
                    onClick={() => setSelectedTicketId(String(ticket.id))}
                  >
                    <div className="human-ticket-top">
                      <span className="human-ticket-code">{ticket.ticket_code}</span>
                      <span className={`human-status-tag ${ticket.status.toLowerCase().replace(/\s+/g, "-")}`}>
                        {ticket.status}
                      </span>
                    </div>
                    <strong className="human-ticket-subject">{ticket.subject}</strong>
                    <div className="human-ticket-meta">
                      <span>{ticket.department}</span>
                      {ticket.source === "AI Escalation" && (
                        <span className="human-source-tag">AI Handoff</span>
                      )}
                      {ticket.priority !== "Normal" && (
                        <span className={`human-priority-tag ${ticket.priority.toLowerCase()}`}>
                          {ticket.priority}
                        </span>
                      )}
                    </div>
                    <p className="human-ticket-preview">
                      {ticket.last_message || "Session opened"}
                    </p>
                    <div className="human-ticket-foot">
                      <span>{ticket.requester_name}</span>
                      <time>{formatShortDate(ticket.updated_at)}</time>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <div className="human-chat-pane">
          {selectedTicket ? (
            <>
              <header className="human-chat-header">
                <div className="human-chat-title">
                  <div className="human-chat-title-row">
                    <span className="human-ticket-code">{selectedTicket.ticket_code}</span>
                    <h2>{selectedTicket.subject}</h2>
                  </div>
                  <p>
                    Requester: <strong>{selectedTicket.requester_name}</strong> ({selectedTicket.requester_email}) ·{" "}
                    Department: <strong>{selectedTicket.department}</strong> ·{" "}
                    Assigned:{" "}
                    <strong>{selectedTicket.assigned_agent_name || "Unassigned (Waiting)"}</strong>
                  </p>
                </div>

                {isHumanAgent && (
                  <div className="human-agent-controls">
                    {(!selectedTicket.assigned_agent_id || selectedTicket.status === "Waiting") && (
                      <motion.button
                        type="button"
                        className="btn-primary btn-small"
                        disabled={updatingTicket}
                        onClick={handleClaim}
                        whileTap={{ scale: 0.96 }}
                      >
                        Claim &amp; Join
                      </motion.button>
                    )}

                    <select
                      className="human-transfer-select"
                      aria-label="Transfer ticket department"
                      disabled={updatingTicket}
                      value={selectedTicket.department}
                      onChange={(event) => handleTransfer(event.target.value)}
                    >
                      {DEPARTMENTS.map((dept) => (
                        <option key={dept} value={dept}>
                          {dept}
                        </option>
                      ))}
                    </select>

                    {selectedTicket.status !== "Resolved" ? (
                      <button
                        type="button"
                        className="admin-secondary-btn"
                        disabled={updatingTicket}
                        onClick={() => handleStatusChange("Resolved")}
                      >
                        Mark Resolved
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="admin-secondary-btn"
                        disabled={updatingTicket}
                        onClick={() => handleStatusChange("In Progress")}
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                )}
              </header>

              {selectedTicket.ai_context && (
                <div className="human-ai-context-banner">
                  <strong>AI Agent Escalation Context</strong>
                  <p>{selectedTicket.ai_context}</p>
                </div>
              )}

              <div className="human-chat-messages" role="log" aria-live="polite">
                {messagesLoading ? (
                  <div className="human-queue-empty">Loading live transcript…</div>
                ) : messages.length === 0 ? (
                  <div className="human-queue-empty">No messages yet in this session.</div>
                ) : (
                  messages.map((msg) => {
                    if (msg.sender_type === "system") {
                      return (
                        <div className="human-system-msg" key={msg.id}>
                          <span>{msg.body}</span>
                          <time>{formatTime(msg.created_at)}</time>
                        </div>
                      );
                    }
                    const isMine =
                      msg.sender_email &&
                      email &&
                      msg.sender_email.toLowerCase() === email.toLowerCase();
                    return (
                      <motion.div
                        key={msg.id}
                        className={`human-msg-row ${isMine ? "mine" : ""}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18, ease: EASE_OUT }}
                      >
                        {!isMine && (
                          <span className="human-msg-avatar" aria-hidden="true">
                            <HumanAvatar name={msg.sender_name || msg.sender_email} />
                          </span>
                        )}
                        <div className={`human-msg-bubble ${msg.sender_type}`}>
                          <div className="human-msg-sender">
                            <strong>{msg.sender_name || msg.sender_email}</strong>
                            <span>
                              {msg.sender_type === "agent" ? "Human Specialist" : "Staff Requester"}
                            </span>
                          </div>
                          <p>{msg.body}</p>
                          <time>{formatTime(msg.created_at)}</time>
                        </div>
                      </motion.div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {isHumanAgent && selectedTicket.status !== "Resolved" && (
                <div className="human-quick-replies">
                  {QUICK_REPLIES.map((tpl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className="human-quick-chip"
                      onClick={() => setReplyBody(tpl)}
                    >
                      {tpl.slice(0, 44)}…
                    </button>
                  ))}
                </div>
              )}

              <form className="human-chat-composer" onSubmit={sendReply}>
                <textarea
                  rows={2}
                  placeholder={
                    selectedTicket.status === "Resolved"
                      ? "This session is resolved. Send a follow-up message if needed…"
                      : "Type a real-time message to this live human session… (Enter to send)"
                  }
                  value={replyBody}
                  onChange={(event) => setReplyBody(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      sendReply();
                    }
                  }}
                  disabled={sending}
                  aria-label="Live human agent message"
                />
                <motion.button
                  type="submit"
                  className="btn-primary human-send-btn"
                  disabled={sending || !replyBody.trim()}
                  whileTap={replyBody.trim() && !sending ? { scale: 0.96 } : undefined}
                >
                  <Icon style={{ width: 15, height: 15 }}>
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </Icon>
                  <span>{sending ? "Sending…" : "Send"}</span>
                </motion.button>
              </form>
            </>
          ) : (
            <div className="human-chat-empty">
              <div className="human-empty-icon" aria-hidden="true">
                <Icon style={{ width: 24, height: 24 }}>
                  <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                  <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                </Icon>
              </div>
              <h2>Live Human Agent Desk</h2>
              <p>
                Select an active support session on the left, or open a new request to chat live with an OmniWorkforce specialist.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Create New Human Agent Request Modal */}
      <AnimatePresence>
        {requestOpen && (
          <motion.div
            className="candidate-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="human-req-modal-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            onClick={() => setRequestOpen(false)}
          >
            <motion.form
              className="candidate-modal-card"
              onSubmit={createSupportRequest}
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="candidate-modal-header">
                <div>
                  <h2 id="human-req-modal-title" style={{ margin: 0, fontSize: "1.04rem" }}>
                    Connect with a Live Human Agent
                  </h2>
                  <p style={{ margin: "4px 0 0", fontSize: "0.8rem", color: "var(--text-muted)" }}>
                    Route your question directly to an online BPO specialist.
                  </p>
                </div>
                <button
                  type="button"
                  className="candidate-modal-close"
                  onClick={() => setRequestOpen(false)}
                  aria-label="Close request modal"
                >
                  <Icon style={{ width: 17, height: 17 }}>
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </Icon>
                </button>
              </header>

              <div className="candidate-modal-body human-req-form-body">
                <div className="human-req-two-col">
                  <label>
                    Department Specialist
                    <select
                      value={reqDepartment}
                      onChange={(event) => setReqDepartment(event.target.value)}
                    >
                      {DEPARTMENTS.map((dept) => (
                        <option key={dept} value={dept}>
                          {dept}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Priority
                    <select
                      value={reqPriority}
                      onChange={(event) => setReqPriority(event.target.value)}
                    >
                      {PRIORITIES.map((prio) => (
                        <option key={prio} value={prio}>
                          {prio}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label>
                  Subject
                  <input
                    required
                    maxLength={180}
                    placeholder="e.g. Question about Night Shift Differential or HMO renewal"
                    value={reqSubject}
                    onChange={(event) => setReqSubject(event.target.value)}
                  />
                </label>

                <label>
                  How can a human specialist help?
                  <textarea
                    required
                    rows={4}
                    maxLength={3000}
                    placeholder="Describe your question or request so the specialist can assist right away…"
                    value={reqMessage}
                    onChange={(event) => setReqMessage(event.target.value)}
                  />
                </label>
              </div>

              <footer className="candidate-modal-footer">
                <button
                  type="button"
                  className="admin-secondary-btn"
                  onClick={() => setRequestOpen(false)}
                >
                  Cancel
                </button>
                <motion.button
                  type="submit"
                  className="btn-primary btn-small"
                  style={{ margin: 0 }}
                  disabled={submittingRequest}
                  whileTap={{ scale: 0.96 }}
                >
                  {submittingRequest ? "Connecting…" : "Start Live Session"}
                </motion.button>
              </footer>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
