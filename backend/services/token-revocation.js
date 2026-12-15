/**
 * Signing out cancels that one sign-in token on the server. Without this a copied token would
 * keep working until it expires (8 hours) even after the person logged out.
 *
 * Only the token's random id (`jti`) is stored, together with the moment the token would have
 * expired anyway, so the table stays small: expired rows are removed whenever someone signs out
 * Tokens issued before this feature existed have no id; they cannot
 * be cancelled one by one, but they still end at their normal expiry or at a password change.
 */
import db from "../config/db.js";

export async function revokeToken(jti, expiresAtSeconds) {
  if (typeof jti !== "string" || !jti) return false;
  const expires = Number(expiresAtSeconds);
  if (!Number.isFinite(expires)) return false;
  await db.query(
    "INSERT INTO revoked_sessions (jti, expires_at) VALUES ($1, to_timestamp($2)) ON CONFLICT (jti) DO NOTHING",
    [jti, expires]
  );
  await db.query("DELETE FROM revoked_sessions WHERE expires_at < NOW()");
  return true;
}

export async function isTokenRevoked(jti) {
  if (typeof jti !== "string" || !jti) return false;
  const { rows } = await db.query("SELECT 1 FROM revoked_sessions WHERE jti = $1", [jti]);
  return rows.length > 0;
}
