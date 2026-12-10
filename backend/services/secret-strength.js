// Looks at how the server's signing secrets are set up and says so plainly. The result is shown
// to the Admin Office only. It never returns the secrets themselves, and no variable names.

const PLACEHOLDER = /^(?:(?:MY|YOUR)_|CHANGE_?ME|PLACEHOLDER|SECRET$|PASSWORD$|<.*>)/i;

/**
 * @param {Record<string,string|undefined>} [env]
 * @returns {{level:"ok"|"warn", status:string, detail:string}}
 */
export function assessServerSecrets(env = process.env) {
  const signing = String(env.JWT_SECRET || "").trim();
  const separateKey = String(env.MFA_ENCRYPTION_KEY || "").trim().length >= 32;

  if (!signing || env.JWT_SECRET_EPHEMERAL === "1") {
    return {
      level: "warn",
      status: "Missing",
      detail: "The secret that signs logins is not configured, so a temporary one is made on every start and everyone is signed out each time the server restarts.",
    };
  }
  if (signing.length < 32 || PLACEHOLDER.test(signing) || new Set(signing).size < 8) {
    return {
      level: "warn",
      status: "Too weak",
      detail: "The secret that signs logins is short or predictable. Anyone who guesses it can forge an Admin sign-in. Replace it with at least 32 random characters.",
    };
  }
  return {
    level: "ok",
    status: "Strong",
    detail: separateKey
      ? "The login-signing secret is long and random, and authenticator data is protected by its own separate key."
      : "The login-signing secret is long and random. Authenticator data is protected by the same secret; setting a separate key lets the two be changed independently.",
  };
}

/**
 * Authenticator (two-step) secrets are encrypted at rest. With no separate key they share the
 * login-signing secret, which then cannot be changed without locking every authenticator out.
 * @returns {{level:"ok"|"warn", status:string, detail:string}}
 */
export function assessMfaKey(env = process.env) {
  const separate = String(env.MFA_ENCRYPTION_KEY || "").trim();
  if (separate.length >= 32 && !PLACEHOLDER.test(separate) && new Set(separate).size >= 8) {
    return {
      level: "ok",
      status: "Separate key",
      detail: "Authenticator-app secrets are encrypted with their own key, so the login secret can be changed without breaking two-step sign-in.",
    };
  }
  return {
    level: "warn",
    status: "Shared with login secret",
    detail:
      "Authenticator-app secrets are encrypted with the same secret that signs logins. If that secret is ever replaced, every Admin and Payroll authenticator stops working and each person must enrol again. Set a separate key to avoid that. See docs/security.md.",
  };
}
