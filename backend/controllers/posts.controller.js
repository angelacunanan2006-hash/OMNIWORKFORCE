import Post from "../models/Post.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { broadcast } from "../sockets/index.js";

export const getAll = asyncHandler(async (req, res) => {
  res.json(await Post.getAll(req.user.id));
});

// author_id is always the logged-in user, from the verified token.
// The live broadcast only happens after requireAuth + requireRole have
// already allowed this request through, so a role that isn't allowed to
// post (Recruitment, Agent/Employee) never triggers one.
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_POST_BODY_LEN = 1000;
const MAX_IMAGE_DATA_LEN = 5 * 1024 * 1024; // 5MB base64 ceiling

export const create = asyncHandler(async (req, res) => {
  const rawBody = typeof req.body?.body === "string" ? req.body.body.trim() : "";
  if (!rawBody) return res.status(400).json({ error: "Announcement text is required." });
  if (rawBody.length > MAX_POST_BODY_LEN) {
    return res.status(400).json({ error: `Announcement must be ${MAX_POST_BODY_LEN} characters or fewer.` });
  }

  let safeImage = null;
  if (req.body?.image != null && req.body.image !== "") {
    if (typeof req.body.image !== "string" || req.body.image.length > MAX_IMAGE_DATA_LEN) {
      return res.status(400).json({ error: "Image attachment must be a valid image under 5 MB." });
    }
    if (!SAFE_DATA_IMAGE_RE.test(req.body.image)) {
      return res.status(400).json({ error: "Only PNG, JPG, WebP, or GIF image attachments are allowed." });
    }
    safeImage = req.body.image;
  }

  await Post.create({ author_id: req.user.id, body: rawBody, image: safeImage });
  const posts = await Post.getAll(req.user.id);
  const newPost = posts[0];
  broadcast("post:created", newPost);
  res.status(201).json(newPost);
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
