// Says whether the server can send email, and what is missing, without ever returning a setting's
// value. Used so "Forgot password" does not claim to send a link that cannot be sent, and so the
// Admin Office can see the gap on the security panel.

const present = (value) => String(value ?? "").trim().length > 0;

/**
 * @param {Record<string,string|undefined>} [env]
 * @returns {{configured:boolean, missing:Array<"mail server"|"reset link address">}}
 */
export function mailStatus(env = process.env) {
  const port = Number(env.SMTP_PORT || 587);
  const serverOk =
    present(env.SMTP_HOST) &&
    present(env.SMTP_USER) &&
    present(env.SMTP_PASS) &&
    present(env.SMTP_FROM) &&
    Number.isInteger(port) &&
    port >= 1 &&
    port <= 65535;
  const missing = [];
  if (!serverOk) missing.push("mail server");
  if (!present(env.PASSWORD_RESET_URL)) missing.push("reset link address");
  return { configured: missing.length === 0, missing };
}

export function assessMail(env = process.env) {
  const { configured, missing } = mailStatus(env);
  if (configured) {
    return {
      level: "ok",
      status: "Set up",
      detail: "The server can send password-reset emails, so people who forget their password can recover it themselves.",
    };
  }
  return {
    level: "warn",
    status: "Not set up",
    detail: `Password-reset emails cannot be sent yet (missing: ${missing.join(" and ")}). "Forgot password" tells people to ask an Admin Office account to set a new password for them. See docs/security.md to turn it on.`,
  };
}
