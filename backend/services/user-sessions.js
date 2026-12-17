/**
 * Where each account is signed in (the "signed-in devices" list in My security).
 *
 * One row per full sign-in token: its random id (jti), the account's session number when it was issued, a short
 * device label, the internet address and when it ends. A row is listed only while it can still be used: the
 * session number still matches the account's, it has not expired and it has not been signed out. So a password
 * change, a role change, a two-step reset or "sign out of all devices" removes every older entry from the list
 * without touching the rows. Writing a row never blocks a sign-in: a failure is logged and the sign-in goes on.
 */
import db from "../config/db.js";
import { deviceLabel } from "./device-label.js";
import { revokeToken } from "./token-revocation.js";

const MAX_LISTED = 20;

export async function recordSignIn({ userId, jti, expiresAtSeconds, sessionVersion, userAgent, ip }) {
  try {
    if (!jti || !Number.isFinite(Number(expiresAtSeconds))) return false;
    await db.query(
      `INSERT INTO user_sessions (jti, user_id, session_version, device, ip, expires_at)
       VALUES ($1, $2, $3, $4, $5, to_timestamp($6))
       ON CONFLICT (jti) DO NOTHING`,
      [jti, userId, Number(sessionVersion) || 0, deviceLabel(userAgent), ip ? String(ip).slice(0, 64) : null, Number(expiresAtSeconds)]
    );
    // Housekeeping: this person's expired rows are not needed any more.
    await db.query("DELETE FROM user_sessions WHERE user_id = $1 AND expires_at < NOW()", [userId]);
    return true;
  } catch (err) {
    console.error("recording the sign-in failed:", err?.message || err);
    return false;
  }
}

export async function listSignIns(userId) {
  const { rows } = await db.query(
    `SELECT s.jti, s.device, s.ip, s.created_at, s.expires_at
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.user_id = $1
        AND s.expires_at > NOW()
        AND s.session_version = u.session_version
        AND NOT EXISTS (SELECT 1 FROM revoked_sessions r WHERE r.jti = s.jti)
      ORDER BY s.created_at DESC, s.jti
      LIMIT ${MAX_LISTED}`,
    [userId]
  );
  return rows;
}

/** Signs out one device of this person. Returns false when that sign-in is not theirs (or is already gone). */
export async function endSignIn(userId, jti) {
  const { rows } = await db.query(
    "SELECT jti, EXTRACT(EPOCH FROM expires_at)::bigint AS exp FROM user_sessions WHERE user_id = $1 AND jti = $2",
    [userId, String(jti || "")]
  );
  if (!rows.length) return false;
  await revokeToken(rows[0].jti, Number(rows[0].exp));
  return true;
}
