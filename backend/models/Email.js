import db from "../config/db.js";

// Every list query also pulls the sender's address — the inbox needs to
// show who a message is FROM, and the emails table only stores sender_id.
//
// The files themselves stay in the database: the list only gets each file's name, type and size
// (the "data" part is dropped inside the query), so opening the inbox never drags megabytes along.
const WITH_SENDER = `SELECT emails.id, emails.sender_id, emails.recipient, emails.recipient_role,
    emails.subject, emails.body, emails.folder, emails.is_read, emails.created_at,
    COALESCE((SELECT jsonb_agg(att - 'data') FROM jsonb_array_elements(emails.attachments) AS att), '[]'::jsonb) AS attachments,
    users.email AS sender_email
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

const Email = {
  async getInbox(recipientRole) {
    const { rows } = await db.query(
      `${WITH_SENDER} WHERE emails.recipient_role = $1 ORDER BY emails.created_at DESC`,
      [recipientRole]
    );
    return rows.map(stripAttachmentData);
  },

  async getAll() {
    const { rows } = await db.query(
      `${WITH_SENDER} ORDER BY emails.created_at DESC LIMIT 200`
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
      ? await db.query("SELECT attachments FROM emails WHERE id = $1", [emailId])
      : await db.query(
          "SELECT attachments FROM emails WHERE id = $1 AND (sender_id = $2 OR recipient_role = $3)",
          [emailId, userId, role]
        );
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

  async create({ sender_id, recipient, recipient_role, subject, body, folder, attachments = [] }) {
    const { rows } = await db.query(
      `INSERT INTO emails (sender_id, recipient, recipient_role, subject, body, attachments, folder, is_read)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, false) RETURNING *`,
      [
        sender_id,
        recipient,
        recipient_role,
        subject,
        body,
        JSON.stringify(Array.isArray(attachments) ? attachments : []),
        folder ?? "sent",
      ]
    );
    return stripAttachmentData(rows[0]);
  },

  async markRead(id, recipientRole, isAdmin = false) {
    const { rows } = isAdmin
      ? await db.query("UPDATE emails SET is_read = true WHERE id = $1 RETURNING *", [id])
      : await db.query(
          "UPDATE emails SET is_read = true WHERE id = $1 AND recipient_role = $2 RETURNING *",
          [id, recipientRole]
        );
    return stripAttachmentData(rows[0]);
  },

  async remove(id, userId, recipientRole, isAdmin = false) {
    const { rowCount } = isAdmin
      ? await db.query("DELETE FROM emails WHERE id = $1", [id])
      : await db.query(
          "DELETE FROM emails WHERE id = $1 AND (sender_id = $2 OR recipient_role = $3)",
          [id, userId, recipientRole]
        );
    return rowCount > 0;
  },
};

export default Email;
