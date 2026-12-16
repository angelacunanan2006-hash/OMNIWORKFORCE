import db from "../config/db.js";

// Every list query also pulls the sender's address — the inbox needs to
// show who a message is FROM, and the emails table only stores sender_id.
//
// The files themselves stay in the database: the list only gets each file's name, type and size
// (the "data" part is dropped inside the query), so opening the inbox never drags megabytes along.
const WITH_SENDER = `SELECT emails.id, emails.sender_id, emails.recipient, emails.recipient_id, emails.recipient_role,
    emails.subject, emails.body, emails.folder, emails.is_read, emails.created_at,
    COALESCE((SELECT jsonb_agg(att - 'data') FROM jsonb_array_elements(emails.attachments) AS att), '[]'::jsonb) AS attachments,
    users.email AS sender_email, users.role AS sender_role
  FROM emails LEFT JOIN users ON users.id = emails.sender_id`;

function stripAttachmentData(row) {
  if (!row) return row;
  const raw = Array.isArray(row.attachments) ? row.attachments : [];
  return {
    ...row,
    attachments: raw
      .filter((item) => item && typeof item === "object" && item.id && item.name)
      .map((item) => ({
        id: String(item.id),
        name: String(item.name),
        mime_type: String(item.mime_type || "application/octet-stream"),
        size: Number(item.size || 0),
      })),
  };
}

// Who may see an email. A DEPARTMENT email (no recipient_id) is seen by its sender, everyone in the receiving
// department, and Admin Office (oversight of department mail). A PRIVATE email (recipient_id set: a message to one
// person, or a reply) is seen by its sender and that one person only, and by nobody else, Admin Office included.
// $1 is the viewer's user id and $2 the viewer's role.
const CAN_SEE = `(emails.sender_id = $1 OR emails.recipient_id = $1 OR (emails.recipient_id IS NULL AND emails.recipient_role = $2))`;
const CAN_SEE_AS_ADMIN = `(emails.recipient_id IS NULL OR emails.recipient_id = $1 OR emails.sender_id = $1)`;
// The receiving side only (what lands in the inbox, and what can be marked as read).
const IS_FOR_ME = `(emails.recipient_id = $1 OR (emails.recipient_id IS NULL AND emails.recipient_role = $2))`;

const Email = {
  async getInbox(userId, role) {
    const { rows } = await db.query(
      `${WITH_SENDER} WHERE ${IS_FOR_ME} ORDER BY emails.created_at DESC`,
      [userId, role]
    );
    return rows.map(stripAttachmentData);
  },

  // Admin Office: every department email, plus its own private ones (never other people's private ones).
  async getAll(adminId) {
    const { rows } = await db.query(
      `${WITH_SENDER} WHERE ${CAN_SEE_AS_ADMIN} ORDER BY emails.created_at DESC LIMIT 200`,
      [adminId]
    );
    return rows.map(stripAttachmentData);
  },

  async getSent(senderId) {
    const { rows } = await db.query(
      `${WITH_SENDER} WHERE emails.sender_id = $1 ORDER BY emails.created_at DESC`,
      [senderId]
    );
    return rows.map(stripAttachmentData);
  },

  async getById(id) {
    const { rows } = await db.query("SELECT * FROM emails WHERE id = $1", [id]);
    return stripAttachmentData(rows[0]);
  },

  async getAttachment(emailId, attachmentId, { userId, role, isAdmin = false }) {
    const { rows } = isAdmin
      ? await db.query(`SELECT attachments FROM emails WHERE id = $2 AND ${CAN_SEE_AS_ADMIN}`, [userId, emailId])
      : await db.query(`SELECT attachments FROM emails WHERE id = $3 AND ${CAN_SEE}`, [userId, role, emailId]);
    const row = rows[0];
    if (!row) return null;
    const list = Array.isArray(row.attachments) ? row.attachments : [];
    const found = list.find((item) => item && String(item.id) === String(attachmentId));
    if (!found || typeof found.data !== "string") return null;
    return {
      id: String(found.id),
      name: String(found.name || "attachment"),
      mime_type: String(found.mime_type || "application/octet-stream"),
      size: Number(found.size || 0),
      data: found.data,
    };
  },

  // recipient_id set = a private message to that one person; left out = a department message.
  async create({ sender_id, recipient, recipient_id = null, recipient_role, subject, body, folder, attachments = [] }) {
    const { rows } = await db.query(
      `INSERT INTO emails (sender_id, recipient, recipient_id, recipient_role, subject, body, attachments, folder, is_read)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, false) RETURNING *`,
      [
        sender_id,
        recipient,
        recipient_id ?? null,
        recipient_role,
        subject,
        body,
        JSON.stringify(Array.isArray(attachments) ? attachments : []),
        folder ?? "sent",
      ]
    );
    return stripAttachmentData(rows[0]);
  },

  async markRead(id, userId, role, isAdmin = false) {
    const { rows } = isAdmin
      ? await db.query(
          "UPDATE emails SET is_read = true WHERE id = $2 AND (emails.recipient_id IS NULL OR emails.recipient_id = $1) RETURNING *",
          [userId, id]
        )
      : await db.query(`UPDATE emails SET is_read = true WHERE id = $3 AND ${IS_FOR_ME} RETURNING *`, [userId, role, id]);
    return stripAttachmentData(rows[0]);
  },

  async remove(id, userId, role, isAdmin = false) {
    const { rowCount } = isAdmin
      ? await db.query(`DELETE FROM emails WHERE id = $2 AND ${CAN_SEE_AS_ADMIN}`, [userId, id])
      : await db.query(`DELETE FROM emails WHERE id = $3 AND ${CAN_SEE}`, [userId, role, id]);
    return rowCount > 0;
  },
};

export default Email;
