// Things worth shouting about once when a production server starts. Returns plain sentences (never
// a secret or a setting's value) so they can be logged and tested.
import { assessMfaKey, assessServerSecrets } from "./secret-strength.js";
import { assessMail } from "./mail-config.js";

export function startupWarnings(env = process.env) {
  const warnings = [];
  const secrets = assessServerSecrets(env);
  if (secrets.level === "warn") warnings.push(`Login signing secret: ${secrets.status}. ${secrets.detail}`);
  const mfaKey = assessMfaKey(env);
  if (mfaKey.level === "warn") warnings.push(`Authenticator key: ${mfaKey.status}. ${mfaKey.detail}`);
  const mail = assessMail(env);
  if (mail.level === "warn") warnings.push(`Password-reset email: ${mail.status}. ${mail.detail}`);
  return warnings;
}

export const isProduction = (env = process.env) => Boolean(env.VERCEL) || env.NODE_ENV === "production";
