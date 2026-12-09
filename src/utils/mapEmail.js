import { ROLES } from "../constants/roles";

export function formatEmailTime(iso) {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin} min ago`;
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatFileSize(bytes = 0) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function inferRoleFromEmail(emailAddress = "") {
  const lower = String(emailAddress).toLowerCase();
  if (lower.startsWith("admin@")) return ROLES.ADMIN;
  if (lower.startsWith("hr@")) return ROLES.RECRUITERS_HR;
  if (lower.startsWith("recruitment@")) return ROLES.RECRUITMENT;
  if (lower.startsWith("payroll@")) return ROLES.PAYROLL;
  if (lower.startsWith("employee@")) return ROLES.EMPLOYEE;
  return "";
}

export function mapEmail(email, folder) {
  const sent = folder === "sent";
  const body = email.body || "";
  const attachments = Array.isArray(email.attachments)
    ? email.attachments
        .filter((item) => item && item.id && item.name)
        .map((item) => ({
          id: String(item.id),
          name: String(item.name),
          mime_type: String(item.mime_type || "application/octet-stream"),
          size: Number(item.size || 0),
        }))
    : [];

  return {
    id: String(email.id),
    folder,
    sender: sent ? `To: ${email.recipient_role}` : email.sender_email || "Unknown sender",
    senderEmail: email.sender_email || "",
    recipientRole: email.recipient_role || "",
    replyRole: sent ? email.recipient_role || "" : inferRoleFromEmail(email.sender_email),
    subject: email.subject || "(No subject)",
    body,
    attachments,
    snippet: body.length > 95 ? `${body.slice(0, 95)}…` : body,
    time: formatEmailTime(email.created_at),
    createdAt: email.created_at,
    unread: !sent && !email.is_read,
  };
}
