import db from "../config/db.js";
import { ROLES } from "../constants/roles.js";

export const SUPPORT_DEPARTMENTS = [
  "HR & People Ops",
  "Recruitment",
  "Payroll & Benefits",
  "Admin & IT Support",
];

export const SUPPORT_PRIORITIES = ["Normal", "High", "Urgent"];
export const SUPPORT_STATUSES = ["Waiting", "In Progress", "Resolved"];
export const AGENT_AVAILABILITIES = ["Online", "Busy", "Away"];

export const HUMAN_AGENT_ROLES = [
  ROLES.ADMIN,
  ROLES.RECRUITERS_HR,
  ROLES.RECRUITMENT,
  ROLES.PAYROLL,
];

export function isHumanAgentRole(role) {
  return HUMAN_AGENT_ROLES.includes(role);
}

const ROLE_TO_DEPARTMENT = {
  [ROLES.RECRUITERS_HR]: "HR & People Ops",
  [ROLES.RECRUITMENT]: "Recruitment",
  [ROLES.PAYROLL]: "Payroll & Benefits",
  [ROLES.ADMIN]: "Admin & IT Support",
};

const ROLE_TO_SPECIALTY = {
  [ROLES.RECRUITERS_HR]: "HMO, Onboarding & Employee Relations",
  [ROLES.RECRUITMENT]: "Internal Transfers, Referrals & Interviews",
  [ROLES.PAYROLL]: "Payslips, Night Diff, Tax & Remittances",
  [ROLES.ADMIN]: "Site Operations, Access & Escalations",
};

function defaultDisplayName(email = "") {
  const local = email.split("@")[0] || "Specialist";
  return local
    .split(/[._-]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ");
}

const TICKET_SELECT = `
  SELECT t.*,
         req.email AS requester_email,
         req.role AS requester_role,
         COALESCE(req_app.name, req.email) AS requester_name,
         agt.email AS assigned_agent_email,
         agt.role AS assigned_agent_role,
         COALESCE(has.display_name, agt_app.name, agt.email) AS assigned_agent_name,
         (
           SELECT COUNT(*)::int
           FROM support_ticket_messages m
           WHERE m.ticket_id = t.id
         ) AS message_count,
         (
           SELECT m.body
           FROM support_ticket_messages m
           WHERE m.ticket_id = t.id
           ORDER BY m.created_at DESC, m.id DESC
           LIMIT 1
         ) AS last_message
  FROM support_tickets t
  JOIN users req ON req.id = t.requester_id
  LEFT JOIN applicants req_app ON LOWER(req_app.email) = LOWER(req.email)
  LEFT JOIN users agt ON agt.id = t.assigned_agent_id
  LEFT JOIN human_agent_status has ON has.user_id = agt.id
  LEFT JOIN applicants agt_app ON LOWER(agt_app.email) = LOWER(agt.email)
`;

const HumanAgent = {
  async listAgents() {
    const { rows } = await db.query(
      `SELECT has.user_id, has.display_name, has.department, has.specialty,
              has.shift_label, has.availability, has.updated_at,
              u.email, u.role,
              (
                SELECT COUNT(*)::int
                FROM support_tickets st
                WHERE st.assigned_agent_id = has.user_id AND st.status = 'In Progress'
              ) AS active_tickets
       FROM human_agent_status has
       JOIN users u ON u.id = has.user_id
       ORDER BY
         CASE has.availability WHEN 'Online' THEN 0 WHEN 'Busy' THEN 1 ELSE 2 END,
         has.display_name ASC`
    );
    return rows;
  },

  async setAvailability(user, availability) {
    const displayName = await this.resolveAgentName(user);
    const department = ROLE_TO_DEPARTMENT[user.role] || "Admin & IT Support";
    const specialty = ROLE_TO_SPECIALTY[user.role] || "Live Workforce Support";
    const { rows } = await db.query(
      `INSERT INTO human_agent_status (user_id, display_name, department, specialty, availability, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (user_id)
       DO UPDATE SET availability = EXCLUDED.availability, updated_at = now()
       RETURNING *`,
      [user.id, displayName, department, specialty, availability]
    );
    return rows[0];
  },

  async resolveAgentName(user) {
    const { rows } = await db.query(
      `SELECT COALESCE(has.display_name, a.name) AS name
       FROM users u
       LEFT JOIN human_agent_status has ON has.user_id = u.id
       LEFT JOIN applicants a ON LOWER(a.email) = LOWER(u.email)
       WHERE u.id = $1
       LIMIT 1`,
      [user.id]
    );
    return rows[0]?.name || defaultDisplayName(user.email);
  },

  async listTicketsForUser(user) {
    if (isHumanAgentRole(user.role)) {
      const { rows } = await db.query(
        `${TICKET_SELECT}
         ORDER BY
           CASE t.status WHEN 'Waiting' THEN 0 WHEN 'In Progress' THEN 1 ELSE 2 END,
           t.updated_at DESC`
      );
      return rows;
    }

    const { rows } = await db.query(
      `${TICKET_SELECT}
       WHERE t.requester_id = $1
       ORDER BY t.updated_at DESC`,
      [user.id]
    );
    return rows;
  },

  async getTicketById(ticketId) {
    const { rows } = await db.query(`${TICKET_SELECT} WHERE t.id = $1 LIMIT 1`, [ticketId]);
    return rows[0] || null;
  },

  async createTicket({ requester, department, subject, priority, message, source = "Direct", aiContext = null }) {
    let ticketId;
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const seqRes = await client.query("SELECT COALESCE(MAX(id), 0)::int + 1001 AS next_num FROM support_tickets");
      const ticketCode = `HAG-${seqRes.rows[0].next_num}`;

      const insertRes = await client.query(
        `INSERT INTO support_tickets (
           ticket_code, requester_id, department, subject, priority, status, source, ai_context
         )
         VALUES ($1, $2, $3, $4, $5, 'Waiting', $6, $7)
         RETURNING id`,
        [ticketCode, requester.id, department, subject, priority, source, aiContext]
      );
      ticketId = insertRes.rows[0].id;

      await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, body)
         VALUES ($1, $2, 'requester', $3)`,
        [ticketId, requester.id, message]
      );

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return this.getTicketById(ticketId);
  },

  async claimTicket(ticketId, agentUser) {
    const agentName = await this.resolveAgentName(agentUser);
    let found = false;
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `UPDATE support_tickets
         SET assigned_agent_id = $1,
             status = 'In Progress',
             updated_at = now()
         WHERE id = $2
         RETURNING id`,
        [agentUser.id, ticketId]
      );
      if (!rows.length) {
        await client.query("ROLLBACK");
        return null;
      }
      found = true;
      await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, body)
         VALUES ($1, $2, 'system', $3)`,
        [ticketId, agentUser.id, `${agentName} (${agentUser.role}) claimed this request and joined the live session.`]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return found ? this.getTicketById(ticketId) : null;
  },

  async transferTicket(ticketId, agentUser, department) {
    const agentName = await this.resolveAgentName(agentUser);
    let found = false;
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `UPDATE support_tickets
         SET department = $1,
             assigned_agent_id = NULL,
             status = 'Waiting',
             updated_at = now()
         WHERE id = $2
         RETURNING id`,
        [department, ticketId]
      );
      if (!rows.length) {
        await client.query("ROLLBACK");
        return null;
      }
      found = true;
      await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, body)
         VALUES ($1, $2, 'system', $3)`,
        [ticketId, agentUser.id, `${agentName} transferred this ticket to ${department}.`]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return found ? this.getTicketById(ticketId) : null;
  },

  async updateStatus(ticketId, agentUser, status, resolutionNote = "") {
    const agentName = await this.resolveAgentName(agentUser);
    let found = false;
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `UPDATE support_tickets
         SET status = $1,
             resolution_note = CASE WHEN $2 <> '' THEN $2 ELSE resolution_note END,
             assigned_agent_id = COALESCE(assigned_agent_id, $3),
             updated_at = now()
         WHERE id = $4
         RETURNING id`,
        [status, resolutionNote, agentUser.id, ticketId]
      );
      if (!rows.length) {
        await client.query("ROLLBACK");
        return null;
      }
      found = true;
      const noteText =
        status === "Resolved"
          ? `${agentName} marked this session as Resolved.${resolutionNote ? ` Summary: ${resolutionNote}` : ""}`
          : `${agentName} updated status to ${status}.`;
      await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, body)
         VALUES ($1, $2, 'system', $3)`,
        [ticketId, agentUser.id, noteText]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    return found ? this.getTicketById(ticketId) : null;
  },

  async listMessages(ticketId) {
    const { rows } = await db.query(
      `SELECT m.id, m.ticket_id, m.sender_id, m.sender_type, m.body, m.created_at,
              u.email AS sender_email,
              u.role AS sender_role,
              COALESCE(has.display_name, a.name, u.email, 'System') AS sender_name
       FROM support_ticket_messages m
       LEFT JOIN users u ON u.id = m.sender_id
       LEFT JOIN human_agent_status has ON has.user_id = u.id
       LEFT JOIN applicants a ON LOWER(a.email) = LOWER(u.email)
       WHERE m.ticket_id = $1
       ORDER BY m.created_at ASC, m.id ASC`,
      [ticketId]
    );
    return rows;
  },

  async addMessage({ ticketId, sender, senderType, body }) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, body)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [ticketId, sender.id, senderType, body]
      );

      // If an agent replies to a waiting ticket, automatically claim it into In Progress
      if (senderType === "agent") {
        await client.query(
          `UPDATE support_tickets
           SET assigned_agent_id = COALESCE(assigned_agent_id, $1),
               status = CASE WHEN status = 'Waiting' THEN 'In Progress' ELSE status END,
               updated_at = now()
           WHERE id = $2`,
          [sender.id, ticketId]
        );
      } else {
        await client.query(
          `UPDATE support_tickets SET updated_at = now() WHERE id = $1`,
          [ticketId]
        );
      }

      await client.query("COMMIT");
      const list = await client.query(
        `SELECT m.id, m.ticket_id, m.sender_id, m.sender_type, m.body, m.created_at,
                u.email AS sender_email,
                u.role AS sender_role,
                COALESCE(has.display_name, a.name, u.email, 'System') AS sender_name
         FROM support_ticket_messages m
         LEFT JOIN users u ON u.id = m.sender_id
         LEFT JOIN human_agent_status has ON has.user_id = u.id
         LEFT JOIN applicants a ON LOWER(a.email) = LOWER(u.email)
         WHERE m.id = $1`,
        [rows[0].id]
      );
      return list.rows[0];
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  },
};

export default HumanAgent;
