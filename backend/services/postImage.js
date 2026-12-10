// Checks the image attached to a Main Board announcement before it is stored or served.
//
// An announcement image arrives as a data URL ("data:image/png;base64,..."). The browser shrinks
// pictures before sending (see src/utils/imageUpload.js); this is the server's own check, because
// the server can never trust the browser:
//   - only PNG, JPEG, WebP or GIF (no SVG: an SVG file can carry script);
//   - the file's first bytes must really match the type it claims, so a web page or program
//     cannot be smuggled in under an image label;
//   - a size ceiling that stays under the 4.5 MB request limit of the hosting platform.

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
// base64 text is 4/3 the size of the bytes, plus the short "data:...;base64," prefix.
const MAX_DATA_URL_LENGTH = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64;

const PREFIX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/;
const BASE64_BODY = /^[A-Za-z0-9+/]+={0,2}$/;

const MIME_BY_NAME = { png: "image/png", jpeg: "image/jpeg", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

function startsWith(buffer, bytes, offset = 0) {
  return bytes.every((byte, index) => buffer[offset + index] === byte);
}

const SIGNATURES = {
  "image/png": (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/jpeg": (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  "image/gif": (b) => startsWith(b, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || startsWith(b, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
  "image/webp": (b) => startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8),
};

/**
 * @returns {{ mime: string, buffer: Buffer } | { error: string }}
 */
export function parseImageDataUrl(value) {
  if (typeof value !== "string") return { error: "The image could not be read. Please attach it again." };
  if (value.length > MAX_DATA_URL_LENGTH) {
    return { error: `The image is too large. Please use a picture under ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.` };
  }
  const prefix = PREFIX.exec(value);
  if (!prefix) return { error: "Only PNG, JPG, WebP or GIF images can be attached." };

  const encoded = value.slice(prefix[0].length);
  if (!encoded || !BASE64_BODY.test(encoded)) return { error: "The image data is not valid. Please attach it again." };

  const buffer = Buffer.from(encoded, "base64");
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return { error: `The image is too large. Please use a picture under ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.` };
  }

  const mime = MIME_BY_NAME[prefix[1]];
  if (!SIGNATURES[mime](buffer)) return { error: "That file is not a real image of the type it claims to be." };
  return { mime, buffer };
}
