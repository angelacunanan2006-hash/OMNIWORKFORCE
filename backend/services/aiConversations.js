// Chat history for the AI assistant.
//
// The server saves a turn (what the person asked + what the assistant answered) when the answer is
// finished, so history cannot be written or changed from the browser. A person only ever sees
// their own conversations: every query below filters by the signed-in user's id, and another
// person's conversation id behaves exactly like one that does not exist.
//
// Kept per message: the text, the checks the assistant ran (label and summary), any approval card
// (id, wording, expiry: the card still needs a live approval on the server), follow-up buttons, and the
// NAME, SIZE and KIND of attached files. The files themselves are never stored.
import crypto from "node:crypto";
import db from "../config/db.js";

export const MAX_CONVERSATIONS_PER_USER = 100;
export const MAX_MESSAGES_PER_CONVERSATION = 300;
export const MAX_TITLE_LENGTH = 80;
const MAX_BODY_LENGTH = 20000;
const MAX_ACTIONS_KEPT = 12;
const MAX_FOLLOW_UPS_KEPT = 6;

const text = (value, max) => String(value ?? "").slice(0, max);

export function titleFrom(message, attachmentNames = []) {
  const clean = String(message ?? "").replace(/\s+/g, " ").trim();
  const base = clean || (attachmentNames.length ? `File: ${attachmentNames[0]}` : "New chat");
  return base.length > MAX_TITLE_LENGTH ? `${base.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…` : base;
}

function cleanActions(actions) {
  if (!Array.isArray(actions)) return [];
  return actions.slice(0, MAX_ACTIONS_KEPT).map((action) => {
    const kept = {
      label: text(action?.label, 160),
      summary: text(action?.summary, 400),
      mutated: Boolean(action?.mutated),
    };
    const card = action?.pendingApproval;
    if (card && card.id) {
      kept.approval = {
        id: text(card.id, 80),
        summary: text(card.summary, 400),
        lines: Array.isArray(card.lines) ? card.lines.slice(0, 12).map((line) => text(line, 300)) : [],
        expiresAt: card.expiresAt ? text(card.expiresAt, 40) : null,
      };
    }
    return kept;
  });
}

function cleanFollowUps(followUps) {
  if (!Array.isArray(followUps)) return [];
  return followUps
    .slice(0, MAX_FOLLOW_UPS_KEPT)
    .filter((item) => item && typeof item.label === "string" && typeof item.prompt === "string")
    .map((item) => ({ label: text(item.label, 80), prompt: text(item.prompt, 600) }));
}

async function ownedConversation(queryable, userId, conversationId) {
  if (typeof conversationId !== "string" || !conversationId) return null;
  const { rows } = await queryable.query("SELECT id, title FROM ai_conversations WHERE id = $1 AND user_id = $2", [conversationId, userId]);
  return rows[0] || null;
}

/**
 * Saves one finished turn. Continues `conversationId` when it belongs to this person, otherwise
 * starts a new conversation (an id that is not theirs is ignored, never written to).
 * @returns {Promise<{ conversationId: string, title: string, created: boolean }>}
 */
export async function saveTurn({ user, conversationId, userText, attachments = [], reply, actions, followUps }) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    let conversation = await ownedConversation(client, user.id, conversationId);
    let created = false;
    if (!conversation) {
      const id = crypto.randomUUID();
      const title = titleFrom(userText, attachments.map((file) => file.name));
      await client.query("INSERT INTO ai_conversations (id, user_id, title) VALUES ($1, $2, $3)", [id, user.id, title]);
      conversation = { id, title };
      created = true;
    }

    await client.query(
      "INSERT INTO ai_conversation_messages (conversation_id, role, body, attachments) VALUES ($1, 'user', $2, $3::jsonb)",
      [conversation.id, text(userText, MAX_BODY_LENGTH), JSON.stringify(attachments.map((file) => ({ name: text(file.name, 120), size: Number(file.size) || 0, kind: text(file.kind, 10) })))]
    );
    await client.query(
      "INSERT INTO ai_conversation_messages (conversation_id, role, body, actions, follow_ups) VALUES ($1, 'agent', $2, $3::jsonb, $4::jsonb)",
      [conversation.id, text(reply || "Done.", MAX_BODY_LENGTH), JSON.stringify(cleanActions(actions)), JSON.stringify(cleanFollowUps(followUps))]
    );
    await client.query("UPDATE ai_conversations SET updated_at = NOW() WHERE id = $1", [conversation.id]);

    // Keep each conversation and each person's list from growing without limit: drop the oldest.
    await client.query(
      `DELETE FROM ai_conversation_messages WHERE conversation_id = $1
         AND id NOT IN (SELECT id FROM ai_conversation_messages WHERE conversation_id = $1 ORDER BY id DESC LIMIT ${MAX_MESSAGES_PER_CONVERSATION})`,
      [conversation.id]
    );
    await client.query(
      `DELETE FROM ai_conversations WHERE user_id = $1
         AND id NOT IN (SELECT id FROM ai_conversations WHERE user_id = $1 ORDER BY updated_at DESC, created_at DESC LIMIT ${MAX_CONVERSATIONS_PER_USER})`,
      [user.id]
    );
    await client.query("COMMIT");
    return { conversationId: conversation.id, title: conversation.title, created };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** The person's conversations, newest first. */
export async function listConversations(user, limit = MAX_CONVERSATIONS_PER_USER) {
  const { rows } = await db.query(
    `SELECT c.id, c.title, c.updated_at, c.created_at,
            (SELECT COUNT(*)::int FROM ai_conversation_messages m WHERE m.conversation_id = c.id) AS message_count
       FROM ai_conversations c WHERE c.user_id = $1 ORDER BY c.updated_at DESC, c.created_at DESC LIMIT $2::bigint`,
    [user.id, limit]
  );
  return rows;
}

/** One conversation with its messages (oldest first), or null if it is not this person's. */
export async function getConversation(user, conversationId) {
  const conversation = await ownedConversation(db, user.id, conversationId);
  if (!conversation) return null;
  const { rows } = await db.query(
    `SELECT id, role, body, actions, follow_ups, attachments, created_at
       FROM ai_conversation_messages WHERE conversation_id = $1 ORDER BY id ASC`,
    [conversation.id]
  );
  return { id: conversation.id, title: conversation.title, messages: rows };
}

/** @returns {Promise<boolean>} true when one of this person's conversations was deleted */
export async function deleteConversation(user, conversationId) {
  if (typeof conversationId !== "string" || !conversationId) return false;
  const result = await db.query("DELETE FROM ai_conversations WHERE id = $1 AND user_id = $2", [conversationId, user.id]);
  return (result.rowCount ?? 0) > 0;
}

/** @returns {Promise<number>} how many conversations were deleted */
export async function deleteAllConversations(user) {
  const result = await db.query("DELETE FROM ai_conversations WHERE user_id = $1", [user.id]);
  return result.rowCount ?? 0;
}
