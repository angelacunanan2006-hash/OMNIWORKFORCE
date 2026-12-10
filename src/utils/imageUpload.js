// Gets a picture ready to attach to a Main Board announcement.
//
// Phone photos are often 3–8 MB, but the hosting platform refuses any request over 4.5 MB and the
// server keeps pictures under 2 MB. So the browser shrinks the picture first: it is scaled down to
// at most 1600 pixels on its longest side and re-saved as a JPEG, which is plenty for a feed card
// and usually lands at 100–400 KB. Small pictures and small animated GIFs go through untouched.

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // keep in step with MAX_IMAGE_BYTES on the server
export const MAX_PICKED_FILE_BYTES = 15 * 1024 * 1024; // refuse absurd files before decoding them
export const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

const KEEP_AS_IS_BYTES = 600 * 1024;
const KEEP_GIF_BYTES = 1536 * 1024;
const KEEP_MAX_SIDE = 1600;
// Tried in order until the result fits: [longest side, JPEG quality]
export const SHRINK_STEPS = [
  [1600, 0.85],
  [1280, 0.72],
  [1024, 0.6],
];

/** Scales width/height down so the longest side is at most `max`, never up. */
export function fitWithin(width, height, max) {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Size in bytes of the picture inside a data URL. */
export function dataUrlBytes(dataUrl) {
  const comma = typeof dataUrl === "string" ? dataUrl.indexOf(",") : -1;
  if (comma < 0) return 0;
  const encoded = dataUrl.slice(comma + 1);
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  return Math.floor((encoded.length * 3) / 4) - padding;
}

function readAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the attached image file."));
    reader.readAsDataURL(blob);
  });
}

async function decode(file) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // fall through to the <img> route (older browsers, odd files)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("That image could not be opened. Try a different picture."));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * @param {File} file the picture the person chose
 * @returns {Promise<string>} a data URL no bigger than MAX_UPLOAD_BYTES
 * @throws {Error} with a message that can be shown to the person as it is
 */
export async function prepareAnnouncementImage(file) {
  if (!file || !ALLOWED_IMAGE_TYPES.includes(file.type)) throw new Error("Please attach a PNG, JPG, WEBP, or GIF image.");
  if (file.size > MAX_PICKED_FILE_BYTES) throw new Error("That picture is over 15 MB. Please choose a smaller one.");

  // Animated GIFs would lose their movement if redrawn, so a small one is sent as it is.
  if (file.type === "image/gif" && file.size <= KEEP_GIF_BYTES) return readAsDataUrl(file);

  const bitmap = await decode(file);
  const width = bitmap.width || bitmap.naturalWidth;
  const height = bitmap.height || bitmap.naturalHeight;

  if (file.size <= KEEP_AS_IS_BYTES && Math.max(width, height) <= KEEP_MAX_SIDE && file.type !== "image/gif") {
    bitmap.close?.();
    return readAsDataUrl(file);
  }

  for (const [side, quality] of SHRINK_STEPS) {
    const size = fitWithin(width, height, side);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    // JPEG has no see-through areas; white is what a transparent PNG logo looks like on the feed.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    if (dataUrlBytes(dataUrl) <= MAX_UPLOAD_BYTES) {
      bitmap.close?.();
      return dataUrl;
    }
  }
  bitmap.close?.();
  throw new Error("That picture is too detailed to attach. Please choose a simpler or smaller one.");
}
