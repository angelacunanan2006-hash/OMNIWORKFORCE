import crypto from "node:crypto";
import Email from "../models/Email.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { notifyRole } from "../services/notify.js";
import { ALL_ROLES, ROLES } from "../constants/roles.js";

const MAX_ATTACHMENTS = 5;
const MAX_FILE_BYTES = 2.5 * 1024 * 1024; // 2.5 MB per file
const MAX_TOTAL_BYTES = 4 * 1024 * 1024; // 4 MB total per email

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const SAFE_INLINE_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const EXTENSION_MIME_FALLBACK = {
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function sanitizeFilename(rawName) {
  const base = String(rawName || "attachment")
    .replace(/[/\\]/g, "_")
    .replace(/[\u0000-\u001F\u007F"<>|:*?]/g, "")
    .replace(/^\.+/, "")
    .trim();
  const clean = base.slice(0, 140);
  return clean || "attachment";
}

function inferMimeFromExtension(filename) {
  const idx = filename.lastIndexOf(".");
  if (idx === -1) return "";
  const ext = filename.slice(idx).toLowerCase();
  return EXTENSION_MIME_FALLBACK[ext] || "";
}

function validateAndNormalizeAttachments(rawAttachments) {
  if (rawAttachments === undefined || rawAttachments === null) return [];
  if (!Array.isArray(rawAttachments)) {
    const err = new Error("attachments must be an array.");
    err.status = 400;
    throw err;
  }
  if (rawAttachments.length > MAX_ATTACHMENTS) {
    const err = new Error(`You can attach up to ${MAX_ATTACHMENTS} files per email.`);
    err.status = 400;
    throw err;
  }

  let totalBytes = 0;
  const normalized = [];

  for (const item of rawAttachments) {
    if (!item || typeof item !== "object") {
      const err = new Error("Invalid attachment entry.");
      err.status = 400;
      throw err;
    }

    const safeName = sanitizeFilename(item.name);
    let mimeType = typeof item.mime_type === "string" ? item.mime_type.trim().toLowerCase() : "";
    let base64Data = "";

    if (typeof item.dataUrl === "string" && item.dataUrl.trim()) {
      const match = item.dataUrl.trim().match(/^data:([^;,\s]+)?;base64,([A-Za-z0-9+/=\s]+)$/);
      if (!match) {
        const err = new Error(`Invalid file encoding for "${safeName}".`);
        err.status = 400;
        throw err;
      }
      if (!mimeType && match[1]) mimeType = match[1].trim().toLowerCase();
      base64Data = match[2].replace(/\s+/g, "");
    } else if (typeof item.data === "string" && item.data.trim()) {
      const cleaned = item.data.replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
        const err = new Error(`Invalid base64 content for "${safeName}".`);
        err.status = 400;
        throw err;
      }
      base64Data = cleaned;
    } else {
      const err = new Error(`Attachment "${safeName}" has no file data.`);
      err.status = 400;
      throw err;
    }

    if (!mimeType || mimeType === "application/octet-stream") {
      mimeType = inferMimeFromExtension(safeName);
    }

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      const err = new Error(
        `Unsupported file type for "${safeName}". Allowed: PDF, Word, Excel, PowerPoint, CSV, TXT, PNG, JPG, WEBP, GIF.`
      );
      err.status = 400;
      throw err;
    }

    const buffer = Buffer.from(base64Data, "base64");
    const size = buffer.length;
    if (size === 0) {
      const err = new Error(`Attachment "${safeName}" is empty.`);
      err.status = 400;
      throw err;
    }
    if (size > MAX_FILE_BYTES) {
      const err = new Error(`"${safeName}" exceeds the 2.5 MB per-file limit.`);
      err.status = 413;
      throw err;
    }
    totalBytes += size;
    if (totalBytes > MAX_TOTAL_BYTES) {
      const err = new Error("Total attachments exceed the 4 MB limit per email.");
      err.status = 413;
      throw err;
    }

    normalized.push({
      id: `att-${crypto.randomUUID()}`,
      name: safeName,
      mime_type: mimeType === "application/csv" ? "text/csv" : mimeType,
      size,
      data: buffer.toString("base64"),
    });
  }

  return normalized;
}

// "inbox" is the logged-in user's own department (Admin Office can view all
// department emails for full administrative oversight), and "sent" is their
// own sent mail — always taken from the verified token.
export const getByFolder = asyncHandler(async (req, res) => {
  const folder = req.query.folder || "inbox";
  if (folder === "sent") {
    return res.json(await Email.getSent(req.user.id));
  }
  if (req.user.role === ROLES.ADMIN) {
    return res.json(await Email.getAll());
  }
  res.json(await Email.getInbox(req.user.role));
});

// recipient_role is who the message is going TO — separate from
// req.user.role, which is who's SENDING it. sender_id is always the
// logged-in user, never client input.
export const create = asyncHandler(async (req, res) => {
  const recipient = typeof req.body?.recipient === "string" ? req.body.recipient.trim() : "";
  const recipient_role = typeof req.body?.recipient_role === "string" ? req.body.recipient_role.trim() : "";
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";

  if (!recipient || !recipient_role || !subject || !body) {
    return res.status(400).json({ error: "recipient, recipient_role, subject, and body are required" });
  }
  if (!ALL_ROLES.includes(recipient_role)) {
    return res.status(400).json({ error: "recipient_role must be a valid organization department role." });
  }
  if (recipient.length > 254 || subject.length > 200 || body.length > 10000) {
    return res.status(400).json({ error: "Email fields exceed maximum allowed length." });
  }

  const attachments = validateAndNormalizeAttachments(req.body?.attachments);

  const email = await Email.create({
    sender_id: req.user.id,
    recipient,
    recipient_role,
    subject,
    body,
    attachments,
    folder: "sent",
  });

  // Everyone in the receiving department gets notified — except the sender
  await notifyRole(recipient_role, "New email", subject, req.user.id);

  res.status(201).json(email);
});

export const downloadAttachment = asyncHandler(async (req, res) => {
  const emailId = req.params.id;
  const attachmentId = req.params.attachmentId;

  const attachment = await Email.getAttachment(emailId, attachmentId, {
    userId: req.user.id,
    role: req.user.role,
    isAdmin: req.user.role === ROLES.ADMIN,
  });

  if (!attachment) {
    return res.status(404).json({ error: "Attachment not found." });
  }

  const safeMime = ALLOWED_MIME_TYPES.has(attachment.mime_type)
    ? attachment.mime_type
    : "application/octet-stream";
  const safeName = sanitizeFilename(attachment.name);
  const asciiFallback = safeName.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
  const isInline = req.query.inline === "1" && SAFE_INLINE_IMAGE_MIMES.has(safeMime);

  const buffer = Buffer.from(attachment.data, "base64");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", safeMime);
  res.setHeader("Content-Length", String(buffer.length));
  res.setHeader(
    "Content-Disposition",
    `${isInline ? "inline" : "attachment"}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
  );
  res.send(buffer);
});

export const markRead = asyncHandler(async (req, res) => {
  const updated = await Email.markRead(req.params.id, req.user.role, req.user.role === ROLES.ADMIN);
  if (!updated) return res.status(404).json({ error: "Email not found" });
  res.json(updated);
});

export const remove = asyncHandler(async (req, res) => {
  const removed = await Email.remove(
    req.params.id,
    req.user.id,
    req.user.role,
    req.user.role === ROLES.ADMIN
  );
  if (!removed) return res.status(404).json({ error: "Email not found" });
  res.status(204).end();
});
