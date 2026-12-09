/**
 * Seed-account password policy.
 *
 * Local development and AI Studio keep the convenient demo behaviour (seed accounts
 * use the plain demo password from seed-users.example.json).
 *
 * A PUBLIC hosted deployment (Vercel) must never ship accounts with a well-known
 * password such as "test". On Vercel:
 *   - the demo password is NOT used unless ALLOW_DEMO_ACCOUNTS=true is set on purpose;
 *   - ADMIN_INITIAL_PASSWORD / STAFF_INITIAL_PASSWORD are honoured even with the
 *     embedded demo database, so the owner chooses the real passwords;
 *   - the public "first visitor claims the workspace" endpoint is disabled, so a
 *     stranger can never take over an unclaimed admin account.
 */

export const MIN_SEED_PASSWORD_LENGTH = 8;

const PLACEHOLDER_ENV_RE = /^(?:(?:MY|YOUR)_|CHANGE_?ME|PLACEHOLDER|<.*>)/i;

/** True when running on a public hosted platform (Vercel sets VERCEL=1). */
export function isHostedDeployment(env = process.env) {
  return Boolean(String(env.VERCEL || "").trim());
}

/** Demo passwords are allowed locally, or on a hosted site only when explicitly opted in. */
export function allowDemoPasswords(env = process.env) {
  if (!isHostedDeployment(env)) return true;
  return String(env.ALLOW_DEMO_ACCOUNTS || "").trim().toLowerCase() === "true";
}

/** Returns the trimmed password if it is real (long enough, not a placeholder), else "". */
export function usableEnvPassword(value) {
  const trimmed = String(value || "").trim();
  if (trimmed.length < MIN_SEED_PASSWORD_LENGTH || PLACEHOLDER_ENV_RE.test(trimmed)) return "";
  return trimmed;
}

/**
 * Chooses the password a seed account starts with.
 * Returns "" when the account must stay UNCLAIMED (no usable password at all).
 */
export function pickSeedPassword({ envPassword = "", explicitSeedPassword = "", env = process.env } = {}) {
  if (envPassword && envPassword.length >= MIN_SEED_PASSWORD_LENGTH) return envPassword;
  const demo = String(explicitSeedPassword || "").trim();
  return demo && allowDemoPasswords(env) ? demo : "";
}

/** The public first-run "claim workspace" endpoint is closed on hosted deployments. */
export function isPublicSetupClaimAllowed(env = process.env) {
  return !isHostedDeployment(env);
}
