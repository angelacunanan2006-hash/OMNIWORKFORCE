// One set of rules for every file attached inside OmniWorkforce: Department Email and Main Board
// announcements. Pictures shown inline on the board have their own extra check in postImage.js.
//
// What is accepted: almost any ordinary file: PDF, Word, Excel, PowerPoint, CSV, text, pictures,
// and archives such as ZIP. What is refused:
//   - programs and scripts that run when opened (.exe, .bat, .js, .ps1, .jar, .apk, ...);
//   - web pages and SVG, which can carry script, and Office files with macros (.docm, .xlsm, ...);
//   - a file whose first bytes do not match what its extension says (a renamed program);
//   - anything over the size limits, which sit under the hosting platform's 4.5 MB request limit.
// The server never opens a file. It is always handed back as a download, with headers that stop
// the browser from running or sniffing it. Files are NOT scanned for viruses, so people should only
// open attachments from colleagues they trust, the same as with any email.

export const MAX_TOTAL_BYTES = 3 * 1024 * 1024; // all files in one email or announcement, together
export const MAX_NAME_LENGTH = 120;

const ZIP = [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06]]; // normal / empty archive
const OLE = [[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]];

const OOXML = (kind) => ({ mime: `application/vnd.openxmlformats-officedocument.${kind}`, label: "Office", signatures: ZIP });

// extension -> how to label it and how to recognise a genuine one
export const FILE_TYPES = {
  pdf: { mime: "application/pdf", label: "PDF", signatures: [[0x25, 0x50, 0x44, 0x46, 0x2d]] },
  docx: { ...OOXML("wordprocessingml.document"), label: "Word" },
  xlsx: { ...OOXML("spreadsheetml.sheet"), label: "Excel" },
  pptx: { ...OOXML("presentationml.presentation"), label: "PowerPoint" },
  doc: { mime: "application/msword", label: "Word", signatures: OLE },
  xls: { mime: "application/vnd.ms-excel", label: "Excel", signatures: OLE },
  ppt: { mime: "application/vnd.ms-powerpoint", label: "PowerPoint", signatures: OLE },
  odt: { mime: "application/vnd.oasis.opendocument.text", label: "OpenDocument", signatures: ZIP },
  ods: { mime: "application/vnd.oasis.opendocument.spreadsheet", label: "OpenDocument", signatures: ZIP },
  odp: { mime: "application/vnd.oasis.opendocument.presentation", label: "OpenDocument", signatures: ZIP },
  rtf: { mime: "application/rtf", label: "RTF", signatures: [[0x7b, 0x5c, 0x72, 0x74, 0x66]] },
  zip: { mime: "application/zip", label: "ZIP", signatures: ZIP },
  "7z": { mime: "application/x-7z-compressed", label: "7-Zip", signatures: [[0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]] },
  rar: { mime: "application/vnd.rar", label: "RAR", signatures: [[0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]] },
  gz: { mime: "application/gzip", label: "GZIP", signatures: [[0x1f, 0x8b]] },
  png: { mime: "image/png", label: "PNG", signatures: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  jpg: { mime: "image/jpeg", label: "JPG", signatures: [[0xff, 0xd8, 0xff]] },
  jpeg: { mime: "image/jpeg", label: "JPG", signatures: [[0xff, 0xd8, 0xff]] },
  gif: { mime: "image/gif", label: "GIF", signatures: [[0x47, 0x49, 0x46, 0x38, 0x37, 0x61], [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]] },
  webp: { mime: "image/webp", label: "WebP", check: (b) => b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  csv: { mime: "text/csv", label: "CSV", text: true },
  txt: { mime: "text/plain", label: "Text", text: true },
  log: { mime: "text/plain", label: "Text", text: true },
  md: { mime: "text/markdown", label: "Text", text: true },
  json: { mime: "application/json", label: "JSON", text: true },
};

export const GENERIC_MIME = "application/octet-stream";
export const SAFE_MIMES = new Set([...Object.values(FILE_TYPES).map((t) => t.mime), GENERIC_MIME]);
export const INLINE_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

// Types that run, install or carry script when opened. Checked on the LAST extension, so
// "invoice.pdf.exe" is caught too.
export const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "bat", "cmd", "com", "scr", "pif", "cpl", "msc", "msp", "dll", "sys", "lnk", "reg",
  "js", "jse", "vbs", "vbe", "wsf", "wsh", "ps1", "psm1", "hta", "jar", "sh", "bash", "gadget",
  "apk", "ipa", "app", "dmg", "pkg", "deb", "rpm", "iso", "swf",
  "html", "htm", "xhtml", "svg", "svgz",
  "docm", "xlsm", "pptm", "dotm", "xltm", "xlam", "ppam", "potm",
]);

const BASE64_BODY = /^[A-Za-z0-9+/]+={0,2}$/;

/** Keeps letters, digits, spaces and . _ - ( ) only, drops any folder part, and caps the length. */
export function cleanFileName(raw) {
  const base = String(raw ?? "").split(/[\\/]/).pop() || "";
  let name = base
    .replace(/[^\p{L}\p{N} ._()-]/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+/, "")
    .replace(/[. ]+$/, "")
    .trim();
  if (name.length > MAX_NAME_LENGTH) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : "";
    name = name.slice(0, MAX_NAME_LENGTH - ext.length) + ext;
  }
  return name;
}

export function extensionOf(name) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function startsWith(buffer, bytes) {
  return buffer.length >= bytes.length && bytes.every((byte, index) => buffer[index] === byte);
}

// CSV and text files come in many encodings (Excel's plain "CSV" is not UTF-8), so only the one
// thing that gives a program away is checked: binary zero bytes (UTF-16 text is let through).
function looksLikeText(buffer) {
  if (startsWith(buffer, [0xff, 0xfe]) || startsWith(buffer, [0xfe, 0xff])) return true;
  return !buffer.subarray(0, 8192).includes(0);
}

function matchesType(type, buffer) {
  if (type.text) return looksLikeText(buffer);
  if (type.check) return type.check(buffer);
  return type.signatures.some((signature) => startsWith(buffer, signature));
}

/**
 * @param {{ name?: unknown, data?: unknown }} item  `data` is the file as plain base64 text
 * @returns {{ name: string, mime: string, buffer: Buffer } | { error: string }}
 */
export function parseAttachment(item) {
  const name = cleanFileName(item?.name);
  if (!name) return { error: "Every attached file needs a name." };

  const ext = extensionOf(name);
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return { error: `"${name}" cannot be attached: .${ext} files can run programs or scripts. Put it in a ZIP only if it is a document or picture.` };
  }

  const data = typeof item?.data === "string" ? item.data.replace(/\s+/g, "") : "";
  if (!data || !BASE64_BODY.test(data)) return { error: `"${name}" could not be read. Please attach it again.` };
  const tooBig = `"${name}" is too large. Files in one message can total ${MAX_TOTAL_BYTES / (1024 * 1024)} MB.`;
  // Check the text length first so an enormous string is never decoded.
  if (data.length > Math.ceil((MAX_TOTAL_BYTES * 4) / 3) + 4) return { error: tooBig };

  const buffer = Buffer.from(data, "base64");
  if (buffer.length === 0) return { error: `"${name}" is empty.` };
  if (buffer.length > MAX_TOTAL_BYTES) return { error: tooBig };

  const type = FILE_TYPES[ext];
  if (type && !matchesType(type, buffer)) return { error: `"${name}" is not a real ${type.label} file.` };
  // Not on the known list (and not blocked): accepted, but only ever sent back as a plain download.
  return { name, mime: type ? type.mime : GENERIC_MIME, buffer };
}

/** Header value for a safe download name, in the form every browser understands. */
export function contentDisposition(name, inline = false) {
  const ascii = String(name).replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export const DOWNLOAD_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cache-Control": "private, max-age=3600",
};
