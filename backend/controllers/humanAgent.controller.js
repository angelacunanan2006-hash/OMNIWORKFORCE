import HumanAgent, {
  AGENT_AVAILABILITIES,
  HUMAN_AGENT_ROLES,
  SUPPORT_DEPARTMENTS,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  isHumanAgentRole,
} from "../models/HumanAgent.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { broadcast, emitToRoles, emitToUser } from "../sockets/index.js";
import { notifyRole } from "../services/notify.js";
import { ROLES } from "../constants/roles.js";

const DEPARTMENT_TO_ROLE = {
  "HR & People Ops": ROLES.RECRUITERS_HR,
  Recruitment: ROLES.RECRUITMENT,
  "Payroll & Benefits": ROLES.PAYROLL,
  "Admin & IT Support": ROLES.ADMIN,
};

function parseTicketId(raw) {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function canAccessTicket(user, ticket) {
  if (!ticket) return false;
  if (isHumanAgentRole(user.role)) return true;
  return Number(ticket.requester_id) === Number(user.id);
}

function emitTicketUpdate(ticket, eventName = "human-agent:ticket-updated") {
  if (!ticket) return;
  emitToRoles(HUMAN_AGENT_ROLES, eventName, ticket);
  emitToUser(ticket.requester_id, eventName, ticket);
}

export const getOverview = asyncHandler(async (req, res) => {
  const [agents, tickets] = await Promise.all([
    HumanAgent.listAgents(),
    HumanAgent.listTicketsForUser(req.user),
  ]);
  const myAgent = agents.find((a) => Number(a.user_id) === Number(req.user.id)) || null;
  res.json({
    isHumanAgent: isHumanAgentRole(req.user.role),
    myAvailability: myAgent?.availability || (isHumanAgentRole(req.user.role) ? "Online" : null),
    agents,
    tickets,
  });
});

export const updateAvailability = asyncHandler(async (req, res) => {
  if (!isHumanAgentRole(req.user.role)) {
    return res.status(403).json({ error: "Only staff specialists can update agent availability." });
  }
  const availability = typeof req.body?.availability === "string" ? req.body.availability.trim() : "";
  if (!AGENT_AVAILABILITIES.includes(availability)) {
    return res.status(400).json({ error: `Availability must be one of: ${AGENT_AVAILABILITIES.join(", ")}` });
  }
  const updated = await HumanAgent.setAvailability(req.user, availability);
  const agents = await HumanAgent.listAgents();
  broadcast("human-agent:agents-updated", agents);
  res.json({ updated, agents });
});

export const createTicket = asyncHandler(async (req, res) => {
  const department = typeof req.body?.department === "string" ? req.body.department.trim() : "";
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim().slice(0, 180) : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 3000) : "";
  const priorityRaw = typeof req.body?.priority === "string" ? req.body.priority.trim() : "Normal";
  const priority = SUPPORT_PRIORITIES.includes(priorityRaw) ? priorityRaw : "Normal";
  const source = req.body?.source === "AI Escalation" ? "AI Escalation" : "Direct";
  const aiContext =
    typeof req.body?.aiContext === "string" && req.body.aiContext.trim()
      ? req.body.aiContext.trim().slice(0, 2000)
      : null;

  if (!SUPPORT_DEPARTMENTS.includes(department)) {
    return res.status(400).json({ error: "Please choose a valid BPO support department." });
  }
  if (!subject || !message) {
    return res.status(400).json({ error: "Subject and message details are required." });
  }

  const ticket = await HumanAgent.createTicket({
    requester: req.user,
    department,
    subject,
    priority,
    message,
    source,
    aiContext,
  });

  emitTicketUpdate(ticket, "human-agent:ticket-created");

  const targetRole = DEPARTMENT_TO_ROLE[department] || ROLES.ADMIN;
  await notifyRole(
    targetRole,
    `Live Human Agent Request (${ticket.ticket_code})`,
    `${subject} — ${department}`,
    req.user.id
  );

  res.status(201).json(ticket);
});

export const listTicketMessages = asyncHandler(async (req, res) => {
  const ticketId = parseTicketId(req.params.id);
  if (!ticketId) return res.status(400).json({ error: "Invalid ticket ID." });

  const ticket = await HumanAgent.getTicketById(ticketId);
  if (!ticket) return res.status(404).json({ error: "Support ticket not found." });
  if (!canAccessTicket(req.user, ticket)) {
    return res.status(403).json({ error: "You do not have access to this support ticket." });
  }

  const messages = await HumanAgent.listMessages(ticketId);
  res.json({ ticket, messages });
});

export const postTicketMessage = asyncHandler(async (req, res) => {
  const ticketId = parseTicketId(req.params.id);
  if (!ticketId) return res.status(400).json({ error: "Invalid ticket ID." });

  const body = typeof req.body?.body === "string" ? req.body.body.trim().slice(0, 3000) : "";
  if (!body) return res.status(400).json({ error: "Message text cannot be empty." });

  const ticket = await HumanAgent.getTicketById(ticketId);
  if (!ticket) return res.status(404).json({ error: "Support ticket not found." });
  if (!canAccessTicket(req.user, ticket)) {
    return res.status(403).json({ error: "You do not have access to this support ticket." });
  }

  const senderType =
    Number(ticket.requester_id) === Number(req.user.id) && !isHumanAgentRole(req.user.role)
      ? "requester"
      : Number(ticket.requester_id) === Number(req.user.id) &&
          Number(ticket.assigned_agent_id) !== Number(req.user.id)
        ? "requester"
        : "agent";

  const message = await HumanAgent.addMessage({
    ticketId,
    sender: req.user,
    senderType,
    body,
  });

  const updatedTicket = await HumanAgent.getTicketById(ticketId);
  const payload = { ticketId, message, ticket: updatedTicket };
  emitToRoles(HUMAN_AGENT_ROLES, "human-agent:message-new", payload);
  emitToUser(updatedTicket.requester_id, "human-agent:message-new", payload);
  emitTicketUpdate(updatedTicket);

  res.status(201).json({ message, ticket: updatedTicket });
});

export const claimTicket = asyncHandler(async (req, res) => {
  if (!isHumanAgentRole(req.user.role)) {
    return res.status(403).json({ error: "Only staff specialists can claim live tickets." });
  }
  const ticketId = parseTicketId(req.params.id);
  if (!ticketId) return res.status(400).json({ error: "Invalid ticket ID." });

  const updated = await HumanAgent.claimTicket(ticketId, req.user);
  if (!updated) return res.status(404).json({ error: "Support ticket not found." });

  const messages = await HumanAgent.listMessages(ticketId);
  emitTicketUpdate(updated);
  const latestSystem = messages[messages.length - 1];
  if (latestSystem) {
    const payload = { ticketId, message: latestSystem, ticket: updated };
    emitToRoles(HUMAN_AGENT_ROLES, "human-agent:message-new", payload);
    emitToUser(updated.requester_id, "human-agent:message-new", payload);
  }
  res.json({ ticket: updated, messages });
});

export const transferTicket = asyncHandler(async (req, res) => {
  if (!isHumanAgentRole(req.user.role)) {
    return res.status(403).json({ error: "Only staff specialists can transfer tickets." });
  }
  const ticketId = parseTicketId(req.params.id);
  if (!ticketId) return res.status(400).json({ error: "Invalid ticket ID." });

  const department = typeof req.body?.department === "string" ? req.body.department.trim() : "";
  if (!SUPPORT_DEPARTMENTS.includes(department)) {
    return res.status(400).json({ error: "Choose a valid target department." });
  }

  const updated = await HumanAgent.transferTicket(ticketId, req.user, department);
  if (!updated) return res.status(404).json({ error: "Support ticket not found." });

  const messages = await HumanAgent.listMessages(ticketId);
  emitTicketUpdate(updated);
  const latestSystem = messages[messages.length - 1];
  if (latestSystem) {
    const payload = { ticketId, message: latestSystem, ticket: updated };
    emitToRoles(HUMAN_AGENT_ROLES, "human-agent:message-new", payload);
    emitToUser(updated.requester_id, "human-agent:message-new", payload);
  }
  res.json({ ticket: updated, messages });
});

export const updateTicketStatus = asyncHandler(async (req, res) => {
  if (!isHumanAgentRole(req.user.role)) {
    return res.status(403).json({ error: "Only staff specialists can change ticket status." });
  }
  const ticketId = parseTicketId(req.params.id);
  if (!ticketId) return res.status(400).json({ error: "Invalid ticket ID." });

  const status = typeof req.body?.status === "string" ? req.body.status.trim() : "";
  if (!SUPPORT_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Status must be one of: ${SUPPORT_STATUSES.join(", ")}` });
  }
  const resolutionNote =
    typeof req.body?.resolutionNote === "string" ? req.body.resolutionNote.trim().slice(0, 600) : "";

  const updated = await HumanAgent.updateStatus(ticketId, req.user, status, resolutionNote);
  if (!updated) return res.status(404).json({ error: "Support ticket not found." });

  const messages = await HumanAgent.listMessages(ticketId);
  emitTicketUpdate(updated);
  const latestSystem = messages[messages.length - 1];
  if (latestSystem) {
    const payload = { ticketId, message: latestSystem, ticket: updated };
    emitToRoles(HUMAN_AGENT_ROLES, "human-agent:message-new", payload);
    emitToUser(updated.requester_id, "human-agent:message-new", payload);
  }
  res.json({ ticket: updated, messages });
});
