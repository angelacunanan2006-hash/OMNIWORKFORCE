// What people may attach for the AI assistant. The server repeats every check
// (backend/services/aiAttachments.js); checking here gives an instant, friendly answer.
// The assistant reads pictures, PDF and plain text. Other ordinary files are fine in email,
// but the assistant cannot open them yet, so they are refused here with the reason.
import { BLOCKED_EXTENSIONS, MAX_TOTAL_BYTES, extensionOf, fileBadge, fileToBase64 } from "./attachmentRules";

export { fileBadge };
export const AI_MAX_FILES = 3;
export const AI_READABLE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "pdf", "txt", "csv", "md", "json", "log"];
export const AI_ACCEPT = AI_READABLE_EXTENSIONS.map((ext) => `.${ext}`).join(",");
export const AI_ATTACH_HINT = "The assistant can read pictures (PNG, JPG, WebP, GIF), PDF and text files (TXT, CSV, MD, JSON, LOG). Up to 3 files, 3 MB in total. Files are read for that message only and are not saved.";

export function formatSize(bytes = 0) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

/**
 * @param {{ name?: string, size?: number }} file
 * @param {{ count?: number, total?: number }} current  what is already attached
 * @returns {string} a message to show, or "" when the file is fine
 */
export function checkAiFile(file, { count = 0, total = 0 } = {}) {
  const name = file?.name || "That file";
  if (count >= AI_MAX_FILES) return `You can attach up to ${AI_MAX_FILES} files to one message.`;
  const ext = extensionOf(name);
  if (BLOCKED_EXTENSIONS.has(ext)) return `"${name}" cannot be attached: .${ext} files can run programs or scripts.`;
  if (!AI_READABLE_EXTENSIONS.includes(ext)) {
    return `"${name}" cannot be read by the assistant yet. Attach a picture, PDF or text file (for Word or Excel, save it as PDF or CSV first).`;
  }
  if (!file?.size) return `"${name}" is empty.`;
  if (file.size > MAX_TOTAL_BYTES) return `"${name}" is over 3 MB. Please attach a smaller file.`;
  if (total + file.size > MAX_TOTAL_BYTES) return "Files can total 3 MB per message. Remove one first.";
  return "";
}

export async function filesToPayload(items) {
  return Promise.all(items.map(async (item) => ({ name: item.name, size: item.size, data: await fileToBase64(item.file) })));
}
