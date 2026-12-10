import db from "../config/db.js";

const REACTION_TYPES = ["like", "love", "celebrate", "insightful", "support", "fire"];

const Post = {
  // viewerId is optional — pass the logged-in user's id to also get back
  // whether *that* user has reacted to each post.
  async getAll(viewerId, { limit = null, offset = 0 } = {}) {
    const { rows: posts } = await db.query(
      // An uploaded picture is stored inside the row as a data URL. The list gets a short address
      // for it ("/api/posts/12/image") rather than the picture itself; ordinary web addresses and
      // bundled files (the seeded celebration photo) are passed through unchanged.
      `SELECT posts.id, posts.author_id, posts.body, posts.created_at,
              CASE WHEN posts.image LIKE 'data:%' THEN '/api/posts/' || posts.id || '/image' ELSE posts.image END AS image,
              users.email AS author_email, users.role AS author_role
       FROM posts
       LEFT JOIN users ON users.id = posts.author_id
       ORDER BY posts.created_at DESC, posts.id DESC
       LIMIT $1::bigint OFFSET $2::bigint`,
      [limit, offset]
    );
    const postIds = posts.map((post) => post.id);

    // File names, types and sizes only; the files themselves are fetched one at a time.
    const { rows: fileRows } = await db.query(
      "SELECT id, post_id, file_name, mime_type, size_bytes FROM post_attachments WHERE post_id = ANY($1::bigint[]) ORDER BY id",
      [postIds]
    );
    const filesByPost = new Map();
    for (const row of fileRows) {
      const list = filesByPost.get(String(row.post_id)) || [];
      list.push({
        id: String(row.id),
        name: row.file_name,
        mime_type: row.mime_type,
        size: Number(row.size_bytes),
        url: `/api/posts/${row.post_id}/attachments/${row.id}`,
      });
      filesByPost.set(String(row.post_id), list);
    }

    const { rows: reactionCounts } = await db.query(
      "SELECT post_id, type, COUNT(*) AS count FROM reactions WHERE post_id = ANY($1::bigint[]) GROUP BY post_id, type",
      [postIds]
    );

    let viewerReactions = [];
    if (viewerId) {
      const result = await db.query(
        "SELECT post_id, type FROM reactions WHERE user_id = $1 AND post_id = ANY($2::bigint[])",
        [viewerId, postIds]
      );
      viewerReactions = result.rows;
    }

    return posts.map((post) => {
      const reactions = {};
      for (const type of REACTION_TYPES) reactions[type] = { count: 0, reacted: false };
      for (const row of reactionCounts) {
        if (row.post_id === post.id && reactions[row.type]) {
          // Postgres COUNT(*) comes back as a BIGINT, which the pg driver
          // returns as a STRING (not a number) to avoid silent precision
          // loss on huge counts. Needs an explicit Number() conversion —
          // better-sqlite3 never had this quirk, it just returned a real number.
          reactions[row.type].count = Number(row.count);
        }
      }
      for (const row of viewerReactions) {
        if (row.post_id === post.id && reactions[row.type]) reactions[row.type].reacted = true;
      }
      return { ...post, attachments: filesByPost.get(String(post.id)) || [], reactions };
    });
  },

  async count() {
    const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM posts");
    return rows[0].n;
  },

  async getImageById(id) {
    const { rows } = await db.query("SELECT image FROM posts WHERE id = $1 AND image LIKE 'data:%'", [id]);
    return rows[0]?.image ?? null;
  },

  async create({ author_id, body, image }) {
    const { rows } = await db.query(
      "INSERT INTO posts (author_id, body, image) VALUES ($1, $2, $3) RETURNING id",
      [author_id, body, image ?? null]
    );
    return rows[0].id;
  },

  // One announcement with its picture and files, saved together or not at all.
  async createWithAttachments({ author_id, body, image, attachments = [] }) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        "INSERT INTO posts (author_id, body, image) VALUES ($1, $2, $3) RETURNING id",
        [author_id, body, image ?? null]
      );
      for (const file of attachments) {
        await client.query(
          `INSERT INTO post_attachments (post_id, file_name, mime_type, size_bytes, data)
           VALUES ($1, $2, $3, $4, $5)`,
          [rows[0].id, file.name, file.mime, file.buffer.length, file.buffer]
        );
      }
      await client.query("COMMIT");
      return rows[0].id;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  },

  async getAttachment(postId, attachmentId) {
    const { rows } = await db.query(
      "SELECT file_name, mime_type, data FROM post_attachments WHERE id = $1 AND post_id = $2",
      [attachmentId, postId]
    );
    return rows[0] || null;
  },

  async remove(id) {
    await db.query("DELETE FROM posts WHERE id = $1", [id]);
  },

  // Toggles a reaction on/off for a given user + post + type
  // Counts only, for one post. Used for live updates: one broadcast goes to
  // everyone, so it can't include "did *you* react" (that differs per
  // person) — each client keeps its own reacted flag from its own request.
  async getReactionCounts(postId) {
    const { rows } = await db.query(
      "SELECT type, COUNT(*) AS count FROM reactions WHERE post_id = $1 GROUP BY type",
      [postId]
    );
    const counts = {};
    for (const type of REACTION_TYPES) counts[type] = 0;
    for (const row of rows) counts[row.type] = Number(row.count);
    return counts;
  },

  async toggleReaction(postId, userId, type) {
    if (!REACTION_TYPES.includes(type)) {
      throw new Error(`Invalid reaction type: ${type}`);
    }
    const { rows } = await db.query(
      "SELECT id FROM reactions WHERE post_id = $1 AND user_id = $2 AND type = $3",
      [postId, userId, type]
    );
    if (rows[0]) {
      await db.query("DELETE FROM reactions WHERE id = $1", [rows[0].id]);
      return { reacted: false };
    }
    await db.query("INSERT INTO reactions (post_id, user_id, type) VALUES ($1, $2, $3)", [postId, userId, type]);
    return { reacted: true };
  },
};

export default Post;