import Post from "../models/Post.js";
import { LIST_LIMITS, parsePaging, setPageHeaders } from "../services/listLimit.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { broadcast } from "../sockets/index.js";
import { parseImageDataUrl } from "../services/postImage.js";
import {
  DOWNLOAD_HEADERS,
  GENERIC_MIME,
  MAX_TOTAL_BYTES,
  SAFE_MIMES,
  contentDisposition,
  parseAttachment,
} from "../services/fileAttachment.js";

const MAX_ANNOUNCEMENT_FILES = 3;

export const getAll = asyncHandler(async (req, res) => {
  const { limit, offset } = parsePaging(req.query, LIST_LIMITS.posts);
  const [posts, total] = await Promise.all([Post.getAll(req.user.id, { limit, offset }), Post.count()]);
  setPageHeaders(res, { total, limit, offset, returned: posts.length });
  res.json(posts);
});

// author_id is always the logged-in user, from the verified token.
// The live broadcast only happens after requireAuth + requireRole have
// already allowed this request through, so a role that isn't allowed to
// post (Recruitment, Agent/Employee) never triggers one.
const MAX_POST_BODY_LEN = 1000;

export const create = asyncHandler(async (req, res) => {
  const rawBody = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  if (!rawBody) return res.status(400).json({ error: "Announcement text is required." });
  if (rawBody.length > MAX_POST_BODY_LEN) {
    return res.status(400).json({ error: `Announcement must be ${MAX_POST_BODY_LEN} characters or fewer.` });
  }

  let safeImage = null;
  let imageBytes = 0;
  if (req.body?.image != null && req.body.image !== "") {
    const parsed = parseImageDataUrl(req.body.image);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    safeImage = req.body.image;
    imageBytes = parsed.buffer.length;
  }

  const rawFiles = req.body?.attachments;
  if (rawFiles != null && !Array.isArray(rawFiles)) {
    return res.status(400).json({ error: "attachments must be a list of files." });
  }
  if ((rawFiles?.length || 0) > MAX_ANNOUNCEMENT_FILES) {
    return res.status(400).json({ error: `You can attach up to ${MAX_ANNOUNCEMENT_FILES} files to one announcement.` });
  }
  const files = [];
  let totalBytes = imageBytes;
  for (const item of rawFiles || []) {
    const parsed = parseAttachment(item);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    totalBytes += parsed.buffer.length;
    files.push(parsed);
  }
  if (totalBytes > MAX_TOTAL_BYTES) {
    return res.status(413).json({
      error: `The picture and files in one announcement can total ${MAX_TOTAL_BYTES / (1024 * 1024)} MB. Remove a file or post it separately.`,
    });
  }

  const postId = await Post.createWithAttachments({ author_id: req.user.id, body: rawBody, image: safeImage, attachments: files });
  const posts = await Post.getAll(req.user.id);
  const newPost = posts.find((post) => String(post.id) === String(postId)) || posts[0];
  broadcast("post:created", newPost);
  res.status(201).json(newPost);
});

export const getImage = asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const stored = Number.isInteger(id) && id > 0 ? await Post.getImageById(id) : null;
  const parsed = stored ? parseImageDataUrl(stored) : null;
  if (!parsed || parsed.error) return res.status(404).json({ error: "Image not found." });
  res.set({
    "Content-Type": parsed.mime,
    "Content-Length": String(parsed.buffer.length),
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  res.send(parsed.buffer);
});

// A file attached to an announcement. Always sent as a download, never shown inside the page.
export const getAttachment = asyncHandler(async (req, res) => {
  const postId = Number(req.params.id);
  const attachmentId = Number(req.params.attachmentId);
  const file =
    Number.isInteger(postId) && postId > 0 && Number.isInteger(attachmentId) && attachmentId > 0
      ? await Post.getAttachment(postId, attachmentId)
      : null;
  if (!file) return res.status(404).json({ error: "File not found." });
  const buffer = Buffer.from(file.data);
  res.set({
    ...DOWNLOAD_HEADERS,
    "Content-Type": SAFE_MIMES.has(file.mime_type) ? file.mime_type : GENERIC_MIME,
    "Content-Length": String(buffer.length),
    "Content-Disposition": contentDisposition(file.file_name),
  });
  res.send(buffer);
});

export const remove = asyncHandler(async (req, res) => {
  await Post.remove(req.params.id);
  broadcast("post:deleted", { id: String(req.params.id) });
  res.status(204).end();
});

const VALID_REACTION_TYPES = ["like", "love", "celebrate", "insightful", "support", "fire"];

// user_id is always the logged-in user reacting, from the verified token
export const toggleReaction = asyncHandler(async (req, res) => {
  const type = typeof req.body?.type === "string" ? req.body.type.trim().toLowerCase() : "";
  if (!VALID_REACTION_TYPES.includes(type)) {
    return res.status(400).json({
      error: "Reaction type must be like, love, celebrate, insightful, support, or fire.",
    });
  }
  const result = await Post.toggleReaction(req.params.id, req.user.id, type);
  const counts = await Post.getReactionCounts(req.params.id);
  broadcast("post:reactions", { postId: String(req.params.id), counts });
  res.json({ ...result, counts });
});
