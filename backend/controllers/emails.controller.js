import crypto from "node:crypto";
import Email from "../models/Email.js";
import User from "../models/User.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { notifyRole, notifyUser } from "../services/notify.js";
import { ALL_ROLES, ROLES } from "../constants/roles.js";
import {
  DOWNLOAD_HEADERS,
  INLINE_IMAGE_MIMES,
  MAX_TOTAL_BYTES,
  SAFE_MIMES,
  GENERIC_MIME,
  cleanFileName,
  contentDisposition,
  parseAttachment,
} from "../services/fileAttachment.js";

const MAX_ATTACHMENTS = 5;

function badRequest(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Turns the files the browser sent ({ name, dataUrl | data }) into what is stored with the email.
// The kind of file comes from its name and its first bytes, never from what the browser claims.
function validateAndNormalizeAttachments(rawAttachments) {
  if (rawAttachments === undefined || rawAttachments === null) return [];
  if (!Array.isArray(rawAttachments)) throw badRequest("attachments must be an array.");
  if (rawAttachments.length > MAX_ATTACHMENTS) {
    throw badRequest(`You can attach up to ${MAX_ATTACHMENTS} files per email.`);
  }

  let totalBytes = 0;
  const normalized = [];
  for (const item of rawAttachments) {
    if (!item || typeof item !== "object") throw badRequest("Invalid attachment entry.");

    let base64 = "";
    if (typeof item.dataUrl === "string" && item.dataUrl.trim()) {
      const match = item.dataUrl.trim().match(/^data:[^;,\s]*(?:;[^;,\s]+)*;base64,([A-Za-z0-9+/=\s]+)$/);
      if (!match) throw badRequest(`Invalid file encoding for "${cleanFileName(item.name) || "attachment"}".`);
      base64 = match[1];
    } else if (typeof item.data === "string") {
      base64 = item.data;
    }

    const parsed = parseAttachment({ name: item.name, data: base64 });
    if (parsed.error) throw badRequest(parsed.error);

    totalBytes += parsed.buffer.length;
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw badRequest(`Files in one email can total ${MAX_TOTAL_BYTES / (1024 * 1024)} MB. Remove a file or send it in a second email.`, 413);
    }
    normalized.push({
      id: `att-${crypto.randomUUID()}`,
      name: parsed.name,
      mime_type: parsed.mime,
      size: parsed.buffer.length,
      data: parsed.buffer.toString("base64"),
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
    return res.json(await Email.getAll(req.user.id));
  }
  res.json(await Email.getInbox(req.user.id, req.user.role));
});

// recipient_role is who the message is going TO — separate from
// req.user.role, which is who's SENDING it. sender_id is always the
// logged-in user, never client input.
//
// Two kinds of message:
//  - a DEPARTMENT message (no recipient_user_id): everyone in recipient_role sees it and is notified;
//  - a PRIVATE message (recipient_user_id = one person, which is what a reply uses): only the sender and that
//    one person see it and only that person is notified. The person must be in recipient_role.
export const create = asyncHandler(async (req, res) => {
  let recipient = typeof req.body?.recipient === "string" ? req.body.recipient.trim() : "";
  const recipient_role = typeof req.body?.recipient_role === "string" ? req.body.recipient_role.trim() : "";
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
  const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  const rawPerson = req.body?.recipient_user_id;
  const isPrivate = rawPerson !== undefined && rawPerson !== null && rawPerson !== "";

  if ((!isPrivate && !recipient) || !recipient_role || !subject || !body) {
    return res.status(400).json({ error: "recipient, recipient_role, subject, and body are required" });
  }
  if (!ALL_ROLES.includes(recipient_role)) {
    return res.status(400).json({ error: "recipient_role must be a valid organization department role." });
  }
  if (recipient.length > 254 || subject.length > 200 || body.length > 10000) {
    return res.status(400).json({ error: "Email fields exceed maximum allowed length." });
  }

  let person = null;
  if (isPrivate) {
    if (!/^\d{1,15}$/.test(String(rawPerson))) {
      return res.status(400).json({ error: "recipient_user_id must be a valid user id." });
    }
    person = await User.getById(String(rawPerson));
    if (!person) return res.status(404).json({ error: "That person was not found." });
    if (person.role !== recipient_role) {
      return res.status(400).json({ error: "That person is not in the chosen department." });
    }
    recipient = person.email;
  }

  const attachments = validateAndNormalizeAttachments(req.body?.attachments);

  const email = await Email.create({
    sender_id: req.user.id,
    recipient,
    recipient_id: person ? person.id : null,
    recipient_role,
    subject,
    body,
    attachments,
    folder: "sent",
  });

  if (person) {
    // Only the one person is told. Nobody else in the department hears about it.
    if (String(person.id) !== String(req.user.id)) await notifyUser(person.id, "New email", subject);
  } else {
    // Everyone in the receiving department gets notified — except the sender
    await notifyRole(recipient_role, "New email", subject, req.user.id);
  }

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

  const safeMime = SAFE_MIMES.has(attachment.mime_type) ? attachment.mime_type : GENERIC_MIME;
  const safeName = cleanFileName(attachment.name) || "attachment";
  const isInline = req.query.inline === "1" && INLINE_IMAGE_MIMES.has(safeMime);

  const buffer = Buffer.from(attachment.data, "base64");
  res.set({
    ...DOWNLOAD_HEADERS,
    "Content-Type": safeMime,
    "Content-Length": String(buffer.length),
    "Content-Disposition": contentDisposition(safeName, isInline),
  });
  res.send(buffer);
});

export const markRead = asyncHandler(async (req, res) => {
  const updated = await Email.markRead(req.params.id, req.user.id, req.user.role, req.user.role === ROLES.ADMIN);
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
