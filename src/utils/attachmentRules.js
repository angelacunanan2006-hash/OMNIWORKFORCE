// What people may attach in the browser (Department Email and Main Board announcements).
// The server repeats every one of these checks (backend/services/fileAttachment.js); checking here
// as well just gives an instant, friendly answer instead of waiting for an upload to fail.

export const MAX_TOTAL_BYTES = 3 * 1024 * 1024; // all files in one message, together (keep in step with the server)

// Programs and scripts that run when opened, web pages/SVG that can carry script, and Office files
// with macros. Keep in step with BLOCKED_EXTENSIONS on the server.
export const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "bat", "cmd", "com", "scr", "pif", "cpl", "msc", "msp", "dll", "sys", "lnk", "reg",
  "js", "jse", "vbs", "vbe", "wsf", "wsh", "ps1", "psm1", "hta", "jar", "sh", "bash", "gadget",
  "apk", "ipa", "app", "dmg", "pkg", "deb", "rpm", "iso", "swf",
  "html", "htm", "xhtml", "svg", "svgz",
  "docm", "xlsm", "pptm", "dotm", "xltm", "xlam", "ppam", "potm",
]);

export const ATTACH_HINT = "Any ordinary file: PDF, Word, Excel, PowerPoint, ZIP, pictures… (programs and scripts are not allowed). Up to 3 MB in total.";

export function extensionOf(name = "") {
  const text = String(name);
  const dot = text.lastIndexOf(".");
  return dot > 0 ? text.slice(dot + 1).toLowerCase() : "";
}

/** Short label for a file chip: "PDF", "ZIP", "DOCX"… */
export function fileBadge(name = "") {
  return extensionOf(name).toUpperCase().slice(0, 5) || "FILE";
}

/**
 * Checks one picked file against what is already attached.
 * @returns {string} a message to show, or "" when the file is fine
 */
export function checkPickedFile(file, { count = 0, total = 0, maxFiles = 5 } = {}) {
  if (count >= maxFiles) return `You can attach up to ${maxFiles} files here.`;
  const name = file?.name || "That file";
  const ext = extensionOf(name);
  if (BLOCKED_EXTENSIONS.has(ext)) return `"${name}" cannot be attached: .${ext} files can run programs or scripts.`;
  if (!file?.size) return `"${name}" is empty.`;
  if (file.size > MAX_TOTAL_BYTES) return `"${name}" is over 3 MB. Please attach a smaller file.`;
  if (total + file.size > MAX_TOTAL_BYTES) return "Files can total 3 MB per message. Remove one first, or send it separately.";
  return "";
}

/** The file's contents as plain base64 text (no "data:" prefix). */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      resolve(text.slice(text.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error(`Could not read "${file?.name || "the file"}".`));
    reader.readAsDataURL(file);
  });
}

/** Downloads a file that needs the signed-in header, by fetching it first. */
export async function downloadWithAuth(url, authHeader, fileName) {
  const response = await fetch(url, { headers: { ...authHeader } });
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    throw new Error(error || "Could not download the file.");
  }
  const blob = await response.blob();
  const link = document.createElement("a");
  const objectUrl = URL.createObjectURL(blob);
  link.href = objectUrl;
  link.download = fileName || "attachment";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
