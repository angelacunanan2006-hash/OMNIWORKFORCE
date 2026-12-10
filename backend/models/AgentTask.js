import db from "../config/db.js";
import { ROLES } from "../constants/roles.js";

const SELECT = `
  SELECT t.id, t.assigned_to, t.assigned_by, t.title, t.description, t.category, t.priority,
         t.status, t.due_at, t.created_at, t.updated_at, t.completed_at,
         au.email AS assignee_email,
         COALESCE(has.display_name, au.email) AS assignee_name,
         bu.email AS assigner_email
  FROM agent_tasks t
  JOIN users au ON au.id = t.assigned_to
  LEFT JOIN human_agent_status has ON has.user_id = t.assigned_to
  LEFT JOIN users bu ON bu.id = t.assigned_by
`;

// Open work first (urgent and earliest due at the top), finished work last.
const ORDER = `
  ORDER BY (t.status = 'Done'),
           CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Normal' THEN 2 ELSE 3 END,
           t.due_at ASC NULLS LAST,
           t.id DESC
`;

const AgentTask = {
  async listForUser(userId) {
    const { rows } = await db.query(`${SELECT} WHERE t.assigned_to = $1 ${ORDER} LIMIT 200`, [userId]);
    return rows;
  },

  async listAll() {
    const { rows } = await db.query(`${SELECT} ${ORDER} LIMIT 500`);
    return rows;
  },

  async findById(id) {
    const { rows } = await db.query(`${SELECT} WHERE t.id = $1`, [id]);
    return rows[0] || null;
  },

  async listAssignableAgents() {
    const { rows } = await db.query(
      `SELECT u.id, u.email, COALESCE(has.display_name, u.email) AS name
       FROM users u
       LEFT JOIN human_agent_status has ON has.user_id = u.id
       WHERE u.role = $1
       ORDER BY u.email ASC`,
      [ROLES.EMPLOYEE]
    );
    return rows;
  },

  async findAgentById(userId) {
    const { rows } = await db.query("SELECT id, email, role FROM users WHERE id = $1", [userId]);
    return rows[0] || null;
  },

  async create({ assignedTo, assignedBy, title, description, category, priority, dueAt }) {
    const { rows } = await db.query(
      `INSERT INTO agent_tasks (assigned_to, assigned_by, title, description, category, priority, due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [assignedTo, assignedBy ?? null, title, description || "", category, priority, dueAt]
    );
    return AgentTask.findById(rows[0].id);
  },

  async setStatus(id, status) {
    await db.query(
      `UPDATE agent_tasks
       SET status = $2,
           updated_at = NOW(),
           completed_at = CASE WHEN $2 = 'Done' THEN NOW() ELSE NULL END
       WHERE id = $1`,
      [id, status]
    );
    return AgentTask.findById(id);
  },

  async countAll() {
    const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM agent_tasks");
    return rows[0].n;
  },
};

export default AgentTask;
