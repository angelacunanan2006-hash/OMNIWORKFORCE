import db from "../config/db.js";

const Notification = {
  async getByUser(userId, { limit = null, offset = 0 } = {}) {
    const { rows } = await db.query(
      "SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2::bigint OFFSET $3::bigint",
      [userId, limit, offset]
    );
    return rows;
  },

  async countForUser(userId) {
    const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1", [userId]);
    return rows[0].n;
  },

  async create({ user_id, title, description }) {
    const { rows } = await db.query(
      "INSERT INTO notifications (user_id, title, description) VALUES ($1, $2, $3) RETURNING *",
      [user_id, title, description]
    );
    return rows[0];
  },

  // One notification row per user who has this role, optionally skipping
  // one user (the person who caused the event — nobody needs to be
  // notified about their own action). Returns every row created.
  async createForRole(role, title, description, excludeUserId) {
    const { rows } = await db.query(
      `INSERT INTO notifications (user_id, title, description)
       SELECT id, $2, $3 FROM users
       WHERE role = $1 AND ($4::bigint IS NULL OR id <> $4::bigint)
       RETURNING *`,
      [role, title, description, excludeUserId ?? null]
    );
    return rows;
  },

  async markRead(id, userId) {
    const { rows } = await db.query(
      "UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2 RETURNING *",
      [id, userId]
    );
    return rows[0] || null;
  },

  async markAllRead(userId) {
    await db.query("UPDATE notifications SET is_read = true WHERE user_id = $1", [userId]);
    // The newest page only, the same size the list itself uses.
    return this.getByUser(userId, { limit: 100 });
  },

  async remove(id, userId) {
    const { rowCount } = await db.query(
      "DELETE FROM notifications WHERE id = $1 AND user_id = $2",
      [id, userId]
    );
    return rowCount > 0;
  },
};

export default Notification;
