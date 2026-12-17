// Small, pure helpers for the sign-in security screens. No React, no network, so they can be
// unit-tested with `node --test`.

/** "JBSWY3DPEHPK3PXP" -> "JBSW Y3DP EHPK 3PXP" (easier to type into an authenticator app). */
export function formatSecret(secret) {
  return String(secret || "")
    .replace(/\s+/g, "")
    .toUpperCase()
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

/** Keep digits only and cap at 6, so "123 456" or a pasted "123-456" still works. */
export function normalizeTotpInput(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 6);
}

export function isCompleteTotp(value) {
  return /^\d{6}$/.test(String(value || ""));
}

/**
 * Recovery codes look like XXXXX-XXXXX. Accept lowercase, spaces and a missing dash, and put the
 * dash back so the server sees a consistent shape. The server still does the real check.
 */
export function normalizeRecoveryInput(value) {
  const clean = String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  return clean.length > 5 ? `${clean.slice(0, 5)}-${clean.slice(5)}` : clean;
}

export function isCompleteRecoveryCode(value) {
  return /^[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(String(value || ""));
}

/** One text file the person can keep somewhere safe (a password manager, a printout). */
export function recoveryCodesFileText(codes, { account, issuer = "OmniWorkforce" } = {}) {
  return [
    `${issuer} recovery codes`,
    account ? `Account: ${account}` : null,
    "",
    "Each code works once. Use one if you lose your phone.",
    "Keep this file somewhere safe and private. Anyone with a code and your password can sign in.",
    "",
    ...codes,
    "",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

const ACTION_LABELS = {
  "auth.login.success": "Signed in",
  "auth.login.failure": "Sign-in failed",
  "auth.login.password_ok": "Password accepted, waiting for code",
  "auth.account_locked": "Account locked after failed sign-ins",
  "auth.mfa.failure": "Wrong verification code",
  "auth.mfa.setup_started": "Started setting up two-step sign-in",
  "auth.mfa.enabled": "Turned on two-step sign-in",
  "auth.mfa.enable_failed": "Wrong code while turning on two-step sign-in",
  "auth.mfa.disabled": "Turned off two-step sign-in",
  "auth.mfa.disable_failed": "Failed to turn off two-step sign-in",
  "auth.password.change_own": "Changed own password",
  "auth.sessions.end_all": "Signed out of all devices",
  "auth.session.end_one": "Signed out one device",
  "audit.export": "Downloaded the audit log (CSV)",
  "auth.password_reset.requested": "Asked for a password reset",
  "auth.password_reset.completed": "Password reset completed",
  "auth.password_reset.failed": "Password reset failed",
  "user.mfa.reset": "Admin reset someone's two-step sign-in",
  "user.password.reset_by_admin": "Admin reset someone's password",
  "analytics.ai_brief": "Generated an AI analytics briefing",
};

const VERBS = { create: "Created", update: "Changed", delete: "Deleted", list: "Viewed list of", view: "Viewed" };
const NOUNS = {
  applicant: "applicant",
  payroll: "payroll record",
  payroll_run: "payroll run",
  payslip: "payslip",
  user: "user account",
};

/** Turn a machine action such as "payroll.update" into words a manager can read. */
export function describeAuditAction(action) {
  const key = String(action || "");
  if (ACTION_LABELS[key]) return ACTION_LABELS[key];
  const [noun, verb] = key.split(".");
  if (NOUNS[noun] && VERBS[verb]) return `${VERBS[verb]} ${NOUNS[noun]}${verb === "list" ? "s" : ""}`;
  if (noun === "payslip" && verb === "view_own") return "Viewed own payslip";
  if (noun === "payroll_run" && verb === "status_change") return "Changed payroll run status";
  return key || "Unknown action";
}

const OUTCOME_LABELS = { success: "OK", failure: "Failed", denied: "Blocked" };
export function describeOutcome(outcome) {
  return OUTCOME_LABELS[outcome] || String(outcome || "");
}

const MFA_METHODS = {
  totp: "with an authenticator code",
  recovery_code: "with a recovery code",
  not_enabled: "no two-step sign-in on this account",
  enrolment_required: "had to set up two-step sign-in",
};

const REASONS = {
  bad_password: "wrong password",
  unknown_user: "no such account",
  locked: "account locked",
  mfa_unavailable: "two-step sign-in is required but the server is not ready for it",
};

/** Short, readable notes for the small grey line under an audit entry. Never throws. */
export function describeAuditDetails(details, outcome) {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "";
  const notes = [];
  for (const [key, raw] of Object.entries(details)) {
    const value = typeof raw === "object" && raw !== null ? JSON.stringify(raw) : String(raw);
    if (key === "method") {
      // HTTP verbs mean nothing to a manager; the MFA kind ("totp", "recovery_code") does.
      if (!/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(value)) notes.push(MFA_METHODS[value] || value.replace(/_/g, " "));
      continue;
    }
    if (key === "status") {
      if (outcome && outcome !== "success") notes.push(`HTTP ${value}`);
      continue;
    }
    if (key === "mfa") notes.push(MFA_METHODS[value] || value.replace(/_/g, " "));
    else if (key === "recoveryCodesLeft") notes.push(`${value} recovery code${value === "1" ? "" : "s"} left`);
    else if (key === "reason") notes.push(REASONS[value] || value.replace(/_/g, " "));
    else if (key === "next" && value === "mfa_challenge") notes.push("waiting for the code");
    else if (key === "accountFound") notes.push(value === "true" ? "account exists" : "no such account");
    else notes.push(`${key.replace(/_/g, " ")}: ${value}`);
  }
  return notes.join(" · ").slice(0, 160);
}
