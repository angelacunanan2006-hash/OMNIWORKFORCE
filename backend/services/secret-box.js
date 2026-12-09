/**
 * Authenticated encryption (AES-256-GCM) for secrets that must be recoverable, such as
 * authenticator-app (TOTP) seeds. Passwords are hashed instead; a TOTP seed cannot be,
 * because the server must recompute codes from it. The seed is therefore encrypted at rest,
 * so a leaked database dump alone does not let anyone generate valid codes.
 *
 * Token format: v1.<iv>.<authTag>.<ciphertext> (all base64url).
 */
import crypto from "node:crypto";

export function deriveBoxKey(env = process.env) {
  const material = String(env.MFA_ENCRYPTION_KEY || env.JWT_SECRET || "").trim();
  if (!material) throw new Error("No encryption key material configured.");
  return crypto.createHash("sha256").update(`owf-secret-box-v1:${material}`).digest();
}

export function encryptSecret(plaintext, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv, tag, ciphertext].map((part, i) => (i === 0 ? part : part.toString("base64url"))).join(".");
}

/** Returns the plaintext, or null if the token is malformed, tampered with, or the key is wrong. */
export function decryptSecret(token, key) {
  try {
    const [version, iv, tag, ciphertext] = String(token || "").split(".");
    if (version !== "v1" || !iv || !tag || !ciphertext) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
