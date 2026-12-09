/**
 * Multi-factor authentication policy and recovery-code helpers (pure, no database).
 */
import crypto from "node:crypto";
import { ROLES } from "../constants/roles.js";
import { isHostedDeployment } from "../config/seed-policy.js";

export const MFA_ISSUER = "OmniWorkforce";
export const MFA_TOKEN_TTL = "5m";
export const MFA_SETUP_TOKEN_TTL = "30m";
export const RECOVERY_CODE_COUNT = 8;

/** Roles that can move money or change who has access. */
export const MFA_PRIVILEGED_ROLES = new Set([ROLES.ADMIN, ROLES.PAYROLL]);

/**
 * Is MFA mandatory for this role?
 *   REQUIRE_MFA=false -> never        REQUIRE_MFA=true -> privileged roles
 *   REQUIRE_MFA=all   -> everyone     unset -> privileged roles on a hosted deployment that
 *                                     uses a persistent database (the in-memory demo database
 *                                     forgets enrolments on every restart, so it cannot enforce).
 */
export function mfaRequiredForRole(role, { env = process.env, isEmbedded = false } = {}) {
  const flag = String(env.REQUIRE_MFA || "").trim().toLowerCase();
  if (flag === "false") return false;
  if (flag === "all") return true;
  if (!MFA_PRIVILEGED_ROLES.has(role)) return false;
  if (flag === "true") return true;
  return isHostedDeployment(env) && !isEmbedded;
}

/**
 * Seeds are encrypted with a key derived from MFA_ENCRYPTION_KEY or JWT_SECRET. If the key
 * changes on every restart (JWT_SECRET missing, so a random one was generated) every stored
 * seed would become unreadable, so enrolment is refused in that situation.
 */
export function mfaEncryptionKeyAvailable(env = process.env) {
  if (String(env.MFA_ENCRYPTION_KEY || "").trim().length >= 16) return true;
  return Boolean(String(env.JWT_SECRET || "").trim()) && env.JWT_SECRET_EPHEMERAL !== "1";
}

// No 0/O/1/I/L so codes are easy to copy by hand.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function randomCodePart(length) {
  let out = "";
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  return Array.from({ length: count }, () => `${randomCodePart(5)}-${randomCodePart(5)}`);
}

export function normalizeRecoveryCode(code) {
  return String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashRecoveryCode(code, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(normalizeRecoveryCode(code), salt, 32).toString("hex");
  return { salt, hash };
}

/** Index of the stored entry matching `code`, or -1. Codes are single-use; the caller removes the match. */
export function findRecoveryCodeIndex(entries, code) {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== 10 || !Array.isArray(entries)) return -1;
  let found = -1;
  entries.forEach((entry, index) => {
    if (!entry?.salt || !entry?.hash) return;
    const candidate = crypto.scryptSync(normalized, entry.salt, 32);
    const stored = Buffer.from(entry.hash, "hex");
    if (stored.length === candidate.length && crypto.timingSafeEqual(candidate, stored)) found = index;
  });
  return found;
}
