import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { adminApiRequest } from "../../hooks/useAdminRows";
import Icon from "../shared/Icon";
import HumanAvatar from "../shared/HumanAvatar";
import { ROLES } from "../../constants/roles";
import { EASE_OUT, SPRING_SNAPPY } from "../shared/MotionPrimitives";
import "./AiAgentSideDock.css";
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

function getDashboardLabel(activeNav, role) {
  switch (activeNav) {
    case "admin-payroll":
      return "Payroll Officers Dashboard";
    case "admin-hr":
    case "hr-candidates":
      return "HR & Recruitment Database";
    case "admin-users":
    case "hr-users":
      return "Users & Profiles Directory";
    case "admin-ats":
    case "ats-pipeline":
      return "ATS & Payroll Sync";
    case "main-board":
      return "Main Board Feed";
    case "analytics":
      return "Data Analysis & AI Insights";
    case "messages":
      return "Department Email";
    case "ai-agent":
      return "Workforce AI Agent";
    case "employee-tasks":
    case "recruitment-tasks":
    case "payroll-tasks":
    case "admin-tasks":
    case "hr-tasks":
      return "Work Queue";
    case "hr-payslips":
    case "recruitment-payslips":
    case "employee-payslips":
      return "Own Payslip Details";
    default:
      if (role === ROLES.ADMIN) return "Admin Office Overview";
      if (role === ROLES.PAYROLL) return "Payroll Staff Portal";
      if (role === ROLES.RECRUITERS_HR || role === ROLES.RECRUITMENT) return "Recruitment Dashboard";
      return "Employee Portal";
  }
}

function defaultDeptForNav(activeNav, role) {
  if (activeNav === "admin-payroll" || /payslip/.test(activeNav) || role === ROLES.PAYROLL) {
    return "Payroll & Benefits";
  }
  if (activeNav === "admin-hr" || activeNav === "hr-candidates" || role === ROLES.RECRUITERS_HR) {
    return "HR & People Ops";
  }
  if (role === ROLES.RECRUITMENT) return "Recruitment";
  return "Admin & IT Support";
}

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

export default function HumanAgentSideDock({
  open,
  onToggle,
  role,
  email,
  activeNav,
  authHeader,
  socket,
  showToast,
  onExpandFull,
  dockMode = "human",
  onSwitchDockMode,
}) {
  const [loading, setLoading] = useState(true);
  const [isHumanAgent, setIsHumanAgent] = useState(false);
  const [agents, setAgents] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [selectedTicketId, setSelectedTicketId] = useState("");
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [sending, setSending] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState("");

  // Inline new live request form
  const [newFormOpen, setNewFormOpen] = useState(false);
  const [reqDept, setReqDept] = useState(() => defaultDeptForNav(activeNav, role));
  const [reqSubject, setReqSubject] = useState("");
  const [reqMessage, setReqMessage] = useState("");
  const [creating, setCreating] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");

  const bottomRef = useRef(null);
  const dashboardLabel = useMemo(() => getDashboardLabel(activeNav, role), [activeNav, role]);

  useEffect(() => {
    setReqDept(defaultDeptForNav(activeNav, role));
  }, [activeNav, role]);

  const filteredTickets = useMemo(() => {
    if (statusFilter === "all") return tickets;
    return tickets.filter((t) => (t.status || "").toLowerCase() === statusFilter);
  }, [tickets, statusFilter]);

  useEffect(() => {
    if (filteredTickets.length > 0 && !filteredTickets.some((t) => String(t.id) === String(selectedTicketId))) {
      setSelectedTicketId(String(filteredTickets[0].id));
    }
  }, [filteredTickets, selectedTicketId]);

  const selectedTicket = useMemo(
    () => filteredTickets.find((t) => String(t.id) === String(selectedTicketId)) || null,
    [filteredTickets, selectedTicketId]
  );

  const onlineAgents = useMemo(
    () => agents.filter((a) => a.availability === "Online"),
    [agents]
  );

  const loadOverview = async () => {
    try {
      const data = await adminApiRequest("/human-agent/overview", authHeader);
      setIsHumanAgent(Boolean(data.isHumanAgent));
      setAgents(Array.isArray(data.agents) ? data.agents : []);
      const rows = Array.isArray(data.tickets) ? data.tickets : [];
      setTickets(rows);
      setSelectedTicketId((prev) => {
        if (prev && rows.some((t) => String(t.id) === String(prev))) return prev;
        return rows.length > 0 ? String(rows[0].id) : "";
      });
      setError("");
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
      setError("");
    } catch (err) {
      setError(friendlyMessage(err, "Could not load messages."));
    } finally {
      setMessagesLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setSelectedTicketId("");
    setMessages([]);
    loadOverview();
  }, [authHeader, email, role]);

  useEffect(() => {
    if (selectedTicketId) loadMessages(selectedTicketId);
    else setMessages([]);
  }, [selectedTicketId, authHeader]);

  // The hosted website has no live connection. While the dock is open, once a minute, quietly look for new
  // replies; nothing is redrawn or scrolled when nothing changed, and a failed refresh says nothing.
  useFallbackRefresh(
    socket,
    async () => {
      const data = await adminApiRequest("/human-agent/overview", authHeader);
      if (Array.isArray(data.agents)) setAgents(data.agents);
      if (Array.isArray(data.tickets)) setTickets((current) => (sameItems(current, data.tickets, TICKET_SIGNATURE) ? current : data.tickets));
    },
    { enabled: open }
  );
  // While a request is open in the dock, look for new replies every few seconds.
  useFallbackRefresh(
    socket,
    async () => {
      const latest = await adminApiRequest(`/human-agent/tickets/${selectedTicketId}/messages`, authHeader);
      if (Array.isArray(latest.messages)) setMessages((current) => (sameItems(current, latest.messages, (m) => String(m.id)) ? current : latest.messages));
    },
    { enabled: open && Boolean(selectedTicketId), intervalMs: OPEN_CHAT_REFRESH_MS }
  );

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, open]);

  // Real-time Socket.IO updates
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
    const onTicketCreated = (ticket) => upsertTicket(ticket);
    const onTicketUpdated = (ticket) => upsertTicket(ticket);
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
      setReplyBody("");
      if (data.message?.id) {
        setMessages((prev) =>
          prev.some((m) => String(m.id) === String(data.message.id)) ? prev : [...prev, data.message]
        );
      }
      if (data.ticket) {
        setTickets((prev) =>
          prev.map((item) => (String(item.id) === String(data.ticket.id) ? data.ticket : item))
        );
      }
    } catch (err) {
      setError(friendlyMessage(err, "Could not send message."));
    } finally {
      setSending(false);
    }
  };

  const handleClaim = async () => {
    if (!selectedTicket || claiming) return;
    setClaiming(true);
    setError("");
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
      showToast?.(`Claimed ${selectedTicket.ticket_code}.`);
    } catch (err) {
      setError(friendlyMessage(err, "Could not claim session."));
    } finally {
      setClaiming(false);
    }
  };

  const createRequest = async (event) => {
    event.preventDefault();
    if (!reqSubject.trim() || !reqMessage.trim() || creating) return;
    setCreating(true);
    setError("");
    try {
      const ticket = await adminApiRequest("/human-agent/tickets", authHeader, {
        method: "POST",
        body: JSON.stringify({
          department: reqDept,
          priority: "Normal",
          subject: reqSubject.trim(),
          message: reqMessage.trim(),
          source: "Direct",
        }),
      });
      setNewFormOpen(false);
      setReqSubject("");
      setReqMessage("");
      setTickets((prev) =>
        prev.some((t) => String(t.id) === String(ticket.id)) ? prev : [ticket, ...prev]
      );
      setSelectedTicketId(String(ticket.id));
      showToast?.(`Opened live Human Agent session ${ticket.ticket_code}.`);
    } catch (err) {
      setError(friendlyMessage(err, "Could not open live request."));
    } finally {
      setCreating(false);
    }
  };

  const headsetIcon = (
    <>
      <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
      <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
    </>
  );

  if (!open) {
    return (
      <aside className="ai-dock-collapsed-rail" aria-label="Live Human Agent side rail">
        <motion.button
          type="button"
          className="ai-dock-rail-btn"
          onClick={onToggle}
          title="Open Live Human Agent"
          whileHover={{ x: -2 }}
          whileTap={{ scale: 0.96 }}
          transition={SPRING_SNAPPY}
        >
          <span className="ai-dock-rail-icon" aria-hidden="true">
            <Icon style={{ width: 18, height: 18 }}>{headsetIcon}</Icon>
          </span>
          <span className="ai-dock-rail-label">Human Agent</span>
        </motion.button>
      </aside>
    );
  }

  return (
    <aside className="ai-side-dock" aria-label="Live Human Agent side panel">
      <header className="ai-dock-header">
        <div className="ai-dock-brand">
          <span className="ai-dock-icon human-dock-icon" aria-hidden="true">
            <Icon style={{ width: 16, height: 16 }}>{headsetIcon}</Icon>
          </span>
          <div className="ai-dock-title-wrap">
            <strong>Live Human Agent</strong>
            <small>{dashboardLabel}</small>
          </div>
        </div>
        <div className="ai-dock-header-btns">
          <button
            type="button"
            className="ai-dock-icon-btn"
            title="Open full Human Agent Desk"
            aria-label="Open full Human Agent Desk"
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
            title="Collapse Human Agent panel"
            aria-label="Collapse Human Agent panel"
            onClick={onToggle}
          >
            <Icon style={{ width: 15, height: 15 }}>
              <polyline points="9 18 15 12 9 6" />
            </Icon>
          </button>
        </div>
      </header>

      {onSwitchDockMode && (
        <div className="dock-mode-switch" role="tablist" aria-label="Side assistant mode">
          <button
            type="button"
            role="tab"
            aria-selected={dockMode === "ai"}
            className={`dock-mode-btn ${dockMode === "ai" ? "active" : ""}`}
            onClick={() => onSwitchDockMode("ai")}
          >
            AI Agent
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={dockMode === "human"}
            className={`dock-mode-btn ${dockMode === "human" ? "active" : ""}`}
            onClick={() => onSwitchDockMode("human")}
          >
            Human Agent
          </button>
        </div>
      )}

      <div className="ai-dock-context-bar">
        <span className="human-dock-online-tag">
          <i className="human-dock-dot" aria-hidden="true" />
          <span>{onlineAgents.length} online</span>
        </span>
        <div className="ai-dock-bar-actions">
          <button
            type="button"
            className="ai-dock-link-btn"
            onClick={() => setNewFormOpen((v) => !v)}
          >
            {newFormOpen ? "Cancel" : "+ New Session"}
          </button>
          <button
            type="button"
            className="ai-dock-link-btn"
            onClick={onExpandFull}
          >
            Full Desk
          </button>
        </div>
      </div>

      {/* Specialists mini avatars */}
      {agents.length > 0 && (
        <div className="human-dock-specialists" aria-label="Online human specialists">
          {agents.map((agent) => (
            <span
              key={agent.user_id}
              className="human-dock-specialist-chip"
              title={`${agent.display_name} (${agent.department}) · ${agent.availability}`}
            >
              <span className="human-dock-mini-av">
                <HumanAvatar name={agent.display_name} />
                <i
                  className={`human-dock-mini-dot ${String(agent.availability || "Online").toLowerCase()}`}
                />
              </span>
              <span>{agent.display_name.split(" ")[0]}</span>
            </span>
          ))}
        </div>
      )}

      {/* New Live Human Request Mini Form */}
      <AnimatePresence initial={false}>
        {newFormOpen && (
          <motion.form
            className="human-dock-new-form"
            onSubmit={createRequest}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
          >
            <select
              aria-label="Support department"
              value={reqDept}
              onChange={(e) => setReqDept(e.target.value)}
            >
              {DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Subject (e.g. Payroll or hiring inquiry)"
              value={reqSubject}
              onChange={(e) => setReqSubject(e.target.value)}
            />
            <textarea
              required
              rows={2}
              placeholder="Message for the live human specialist…"
              value={reqMessage}
              onChange={(e) => setReqMessage(e.target.value)}
            />
            <button
              type="submit"
              className="btn-primary btn-small"
              style={{ margin: 0, width: "100%" }}
              disabled={creating}
            >
              {creating ? "Connecting…" : "Start Live Chat"}
            </button>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Ticket Status Filter & Picker */}
      {tickets.length > 0 && (
        <>
          <div className="ai-dock-filter-strip" role="tablist" aria-label="Filter live sessions by status">
            {[
              { id: "all", label: `All (${tickets.length})` },
              {
                id: "waiting",
                label: `Waiting (${tickets.filter((t) => (t.status || "").toLowerCase() === "waiting").length})`,
              },
              {
                id: "in progress",
                label: `In Progress (${tickets.filter((t) => (t.status || "").toLowerCase() === "in progress").length})`,
              },
              {
                id: "resolved",
                label: `Resolved (${tickets.filter((t) => (t.status || "").toLowerCase() === "resolved").length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.id}
                className={`ai-dock-filter-chip ${statusFilter === tab.id ? "active" : ""}`}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filteredTickets.length > 0 && (
            <div className="human-dock-ticket-bar">
              <select
                className="human-dock-ticket-select"
                aria-label="Select live support session"
                value={selectedTicketId}
                onChange={(e) => setSelectedTicketId(e.target.value)}
              >
                {filteredTickets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.ticket_code} · {t.subject} ({t.status})
                  </option>
                ))}
              </select>
              {isHumanAgent &&
                selectedTicket &&
                (!selectedTicket.assigned_agent_id || selectedTicket.status === "Waiting") && (
                  <button
                    type="button"
                    className="human-dock-claim-btn"
                    disabled={claiming}
                    onClick={handleClaim}
                  >
                    {claiming ? "…" : "Claim"}
                  </button>
                )}
            </div>
          )}
        </>
      )}

      {/* Live Messages Feed */}
      <div className="ai-dock-thread" role="log" aria-live="polite">
        {loading ? (
          <div className="ai-dock-empty">
            <p className="ai-dock-empty-lead">Connecting to Live Human Agent Desk…</p>
          </div>
        ) : !selectedTicket ? (
          <div className="ai-dock-empty">
            <p className="ai-dock-empty-lead">
              No active live human support sessions yet. Click <strong>+ New Session</strong> to
              connect directly with an OmniWorkforce specialist.
            </p>
            <button
              type="button"
              className="ai-dock-prompt-btn"
              onClick={() => setNewFormOpen(true)}
            >
              Start a live chat with a human specialist
            </button>
          </div>
        ) : messagesLoading ? (
          <div className="ai-dock-empty">
            <p className="ai-dock-empty-lead">Loading live conversation…</p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((msg) => {
              if (msg.sender_type === "system") {
                return (
                  <div className="human-dock-system" key={msg.id}>
                    {msg.body}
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
                  className={`ai-dock-msg ${isMine ? "mine" : "agent"}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.15, ease: EASE_OUT }}
                >
                  <div className="ai-dock-bubble">
                    {!isMine && (
                      <div className="human-dock-sender">
                        <strong>{msg.sender_name || "Human Specialist"}</strong>
                      </div>
                    )}
                    <p className="ai-dock-user-text">{msg.body}</p>
                    <time>{formatTime(msg.created_at)}</time>
                  </div>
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

      {selectedTicket && (
        <form className="ai-dock-composer" onSubmit={sendReply}>
          <textarea
            rows={2}
            placeholder={
              isHumanAgent
                ? `Reply to ${selectedTicket.requester_name}…`
                : `Message ${selectedTicket.assigned_agent_name || "Human Agent"}…`
            }
            aria-label="Message Live Human Agent"
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendReply();
              }
            }}
            disabled={sending}
          />
          <motion.button
            type="submit"
            className="btn-primary ai-dock-send-btn"
            disabled={sending || !replyBody.trim()}
            whileTap={replyBody.trim() && !sending ? { scale: 0.95 } : undefined}
            aria-label="Send message to Human Agent"
          >
            <Icon style={{ width: 14, height: 14 }}>
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </Icon>
          </motion.button>
        </form>
      )}
    </aside>
  );
}
