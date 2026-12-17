import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import db from "../config/db.js";
import User from "../models/User.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validatePassword } from "../services/password-policy.js";
import { TurnstileVerificationError, verifyTurnstile } from "../services/turnstile.js";
import {
  consumeVerifiedCaptchaToken,
  createCaptchaChallenge,
  verifyCaptchaChallenge,
} from "../services/local-captcha.js";
import {
  createPasswordResetToken,
  createPasswordResetUrl,
  hashPasswordResetToken,
  MIN_PASSWORD_LENGTH,
} from "../services/password-reset.js";
import { sendPasswordResetEmail } from "../services/password-reset-email.js";
import { mailStatus } from "../services/mail-config.js";
import { ALL_ROLES, ROLES } from "../constants/roles.js";
import { isPublicSetupClaimAllowed } from "../config/seed-policy.js";
import { recordAudit } from "../services/audit.js";
import { endSignIn, listSignIns, recordSignIn } from "../services/user-sessions.js";
import { revokeToken } from "../services/token-revocation.js";
import { decryptSecret, decryptSecretWithAny, deriveBoxKey, deriveBoxKeys, encryptSecret } from "../services/secret-box.js";
import { generateTotpSecret, otpauthUrl, verifyTotp } from "../services/totp.js";
import {
  MFA_ISSUER,
  MFA_SETUP_TOKEN_TTL,
  MFA_TOKEN_TTL,
  generateRecoveryCodes,
  hashRecoveryCode,
  mfaEncryptionKeyAvailable,
  mfaRequiredForRole,
} from "../services/mfa.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PRIVILEGED_ROLES = new Set([ROLES.ADMIN, ROLES.PAYROLL]);
const TURNSTILE_KEY_PATTERN = /^[0-3]x[A-Za-z0-9_-]{20,}$/;
const PLACEHOLDER_ENV_RE = /^(?:(?:MY|YOUR)_|CHANGE_?ME|PLACEHOLDER|<.*>)/i;

function validatePasswordStrength(password, context) {
  return validatePassword(password, context);
}

function sessionExpiresIn() {
  const raw = (process.env.JWT_EXPIRES_IN || "").trim();
  return /^\d+(ms|s|m|h|d|w|y)?$/i.test(raw) ? raw : "8h";
}

function signSession(user, extraClaims = {}, expiresIn = sessionExpiresIn()) {
  return jwt.sign(
    // sv = the account's session version when this token was issued. A password change or an
    // Admin MFA reset raises the stored number, which ends every older token straight away.
    { id: user.id, email: user.email, role: user.role, sv: Number(user.session_version) || 0, ...extraClaims },
    process.env.JWT_SECRET,
    // jwtid = a random id for this one token, so signing out can cancel exactly this token.
    { algorithm: "HS256", expiresIn, jwtid: crypto.randomUUID() }
  );
}

// A full sign-in: a token plus a line in the signed-in devices list (a short device label and address). The list is
// for the person's own information; if writing it fails the sign-in still works.
async function signFullSession(req, user) {
  const token = signSession(user);
  const claims = jwt.decode(token) || {};
  await recordSignIn({
    userId: user.id,
    jti: claims.jti,
    expiresAtSeconds: claims.exp,
    sessionVersion: user.session_version,
    userAgent: req.headers?.["user-agent"],
    ip: req.ip,
  });
  return token;
}

// Everything the browser may learn about an account. Password hash, lockout counters and all
// MFA material (encrypted seed, recovery hashes, replay marker) stay on the server.
function publicUser(user) {
  const {
    password: _password,
    password_claimed: _claimed,
    failed_login_attempts: _failed,
    locked_until: _locked,
    mfa_secret: _mfaSecret,
    mfa_last_step: _mfaStep,
    mfa_recovery: _mfaRecovery,
    mfa_enabled_at: _mfaAt,
    database_now: _now,
    session_version: _sessionVersion,
    ...safe
  } = user;
  return safe;
}

export const getSetupStatus = asyncHandler(async (_req, res) => {
  const setupRequired = await User.isSetupRequired();
  res.json({ setupRequired });
});

export const claimInitialPassword = asyncHandler(async (req, res) => {
  // On a public hosted deployment nobody may claim the admin account through the
  // open internet; the owner sets ADMIN_INITIAL_PASSWORD in the hosting dashboard.
  if (!isPublicSetupClaimAllowed()) {
    return res.status(403).json({
      error:
        "First-run setup is disabled on this deployment. The administrator must set ADMIN_INITIAL_PASSWORD in the hosting environment.",
    });
  }
  const rawEnvPass = (process.env.ADMIN_INITIAL_PASSWORD || "").trim();
  const hasRealEnvPass =
    !db.isEmbedded &&
    rawEnvPass.length >= MIN_PASSWORD_LENGTH &&
    !PLACEHOLDER_ENV_RE.test(rawEnvPass);
  if (hasRealEnvPass) {
    return res.status(409).json({
      error: "Workspace security is already configured via environment secrets.",
    });
  }
  const { password, confirmPassword } = req.body || {};
  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    return res.status(400).json({ error: strengthError });
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return res.status(400).json({ error: "Passwords do not match." });
  }

  const claimed = await User.claimInitialPassword(password);
  if (!claimed) {
    return res.status(409).json({
      error: "Initial workspace password has already been claimed. Please sign in normally.",
    });
  }

  res.status(200).json({
    claimed: true,
    message: "Workspace password configured. You can now sign in securely.",
  });
});

export const getCaptcha = asyncHandler(async (_req, res) => {
  res.json(createCaptchaChallenge());
});

export const verifyCaptcha = asyncHandler(async (req, res) => {
  const { challengeId, nonce, answer } = req.body || {};
  const result = verifyCaptchaChallenge(challengeId, nonce, answer);
  if (!result.valid) {
    return res.status(400).json({ error: result.error, expired: Boolean(result.expired) });
  }
  res.json({ verified: true, token: result.token });
});

export const getAll = asyncHandler(async (_req, res) => {
  res.json(await User.getAll());
});

export const getOne = asyncHandler(async (req, res) => {
  const user = await User.getById(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json(user);
});

// Doubles as "login" for this project: email + password, no role picker.
export const login = asyncHandler(async (req, res) => {
  const { email, password, captchaToken } = req.body || {};
  const rawSecretKey = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  const secretKey = TURNSTILE_KEY_PATTERN.test(rawSecretKey) ? rawSecretKey : "";
  const allowedHostnames = (process.env.TURNSTILE_ALLOWED_HOSTNAMES || "")
    .split(",")
    .map((hostname) => hostname.trim().toLowerCase())
    .filter(Boolean);

  if (secretKey && allowedHostnames.length > 0) {
    if (typeof captchaToken !== "string" || !captchaToken) {
      return res.status(400).json({ error: "Wait for Bot Protection verification to complete before signing in." });
    }

    let captchaValid;
    try {
      captchaValid = await verifyTurnstile({
        token: captchaToken,
        secretKey,
        allowedHostnames,
      });
    } catch (error) {
      if (!(error instanceof TurnstileVerificationError)) throw error;
      console.error("Turnstile verification failed:", error.message);
      return res.status(503).json({ error: "Bot protection verification is temporarily unavailable. Please try again." });
    }
    if (!captchaValid) {
      return res.status(401).json({ error: "Bot protection verification failed. Please try again." });
    }
  } else {
    if (typeof captchaToken !== "string" || !consumeVerifiedCaptchaToken(captchaToken)) {
      return res.status(400).json({ error: "Wait for Bot Protection verification to complete before logging in." });
    }
  }

  const normalizedEmail = typeof email === "string" ? email.trim() : "";
  const user = normalizedEmail ? await User.findByEmail(normalizedEmail) : null;
  const currentlyLocked = user?.locked_until && new Date(user.locked_until) > new Date();

  // Unknown, not-yet-activated and locked accounts get the same slow password check as a real one,
  // so the time the answer takes does not tell an attacker which emails have accounts.
  if (!user || user.password_claimed === false || currentlyLocked) User.spendPasswordCheckTime(password);

  if (
    !user ||
    user.password_claimed === false ||
    currentlyLocked ||
    typeof password !== "string" ||
    !User.verifyPassword(password, user.password)
  ) {
    let nowLocked = false;
    if (user && user.password_claimed !== false && !currentlyLocked && typeof password === "string" && password.length > 0) {
      nowLocked = Boolean((await User.recordFailedLogin(normalizedEmail)).locked);
    }
    await recordAudit(req, {
      action: nowLocked ? "auth.account_locked" : "auth.login.failure",
      actor: { id: user?.id ?? null, email: normalizedEmail.slice(0, 254) || null, role: user?.role ?? null },
      outcome: "failure",
      details: {
        reason: !user
          ? "unknown_account"
          : user.password_claimed === false
            ? "not_activated"
            : currentlyLocked
              ? "account_locked"
              : "bad_password",
      },
    });
    return res.status(401).json({
      error: "Invalid email or password. If you have made several attempts, wait 15 minutes before trying again.",
    });
  }

  // Step 2 of 2: the password is right, but this account protects itself with an authenticator
  // app. The failure counter is deliberately NOT reset yet, otherwise someone who knows the
  // password could keep guessing codes forever.
  if (user.mfa_enabled) {
    await recordAudit(req, { action: "auth.login.password_ok", actor: user, details: { next: "mfa_challenge" } });
    return res.json({
      mfaRequired: true,
      mfaToken: signSession(user, { purpose: "mfa" }, MFA_TOKEN_TTL),
    });
  }

  const mfaMandatory = mfaRequiredForRole(user.role, { isEmbedded: db.isEmbedded });
  if (mfaMandatory && !mfaEncryptionKeyAvailable()) {
    // Fail closed: a privileged account must not get in without MFA, and MFA cannot be
    // enrolled safely until a stable secret exists.
    await recordAudit(req, { action: "auth.login.failure", actor: user, outcome: "failure", details: { reason: "mfa_unavailable" } });
    return res.status(503).json({
      error: "Multi-factor authentication is required but the server is missing JWT_SECRET. Ask the administrator to configure it.",
    });
  }

  await User.clearFailedLogins(user.id);
  await recordAudit(req, {
    action: "auth.login.success",
    actor: user,
    details: { mfa: mfaMandatory ? "enrolment_required" : "not_enabled" },
  });
  const token = mfaMandatory
    ? signSession(user, { mfaSetup: true }, MFA_SETUP_TOKEN_TTL)
    : await signFullSession(req, user);
  res.json({ token, user: publicUser(user), ...(mfaMandatory ? { mfaSetupRequired: true } : {}) });
});

const MFA_EXPIRED = "Your sign-in session expired. Please enter your password again.";

// Second login step: verifies an authenticator code (or a single-use recovery code).
/**
 * A seed saved under an older key (JWT_SECRET, from before MFA_ENCRYPTION_KEY was added) is
 * re-saved under the current key after a correct code, so each person moves over by signing in
 * once. Never blocks the sign-in: if it fails, the older key still reads the seed next time.
 */
async function moveSeedToCurrentKey(row, secret) {
  try {
    const [current] = deriveBoxKeys();
    if (decryptSecret(row.mfa_secret, current) !== null) return;
    await User.replaceMfaSecret(row.id, row.mfa_secret, encryptSecret(secret, current));
  } catch (error) {
    console.error("Could not move an authenticator seed to the current key:", error?.message || error);
  }
}

export const loginMfa = asyncHandler(async (req, res) => {
  const { mfaToken, code, recoveryCode } = req.body || {};
  let payload;
  try {
    payload = jwt.verify(String(mfaToken || ""), process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return res.status(401).json({ error: MFA_EXPIRED });
  }
  if (payload.purpose !== "mfa") return res.status(401).json({ error: MFA_EXPIRED });

  const row = await User.getMfaRow(payload.id);
  const locked = row?.locked_until && new Date(row.locked_until) > new Date(row.database_now);
  if (!row || !row.mfa_enabled || locked) {
    return res.status(401).json({ error: MFA_EXPIRED });
  }

  let ok = false;
  let method = "totp";
  let recoveryLeft;
  if (typeof code === "string" && code) {
    const secret = decryptSecretWithAny(row.mfa_secret, deriveBoxKeys());
    const step = secret ? verifyTotp(secret, code, { lastStep: Number(row.mfa_last_step) || 0 }) : null;
    ok = step !== null && (await User.consumeMfaStep(row.id, step));
    if (ok) await moveSeedToCurrentKey(row, secret);
  } else if (typeof recoveryCode === "string" && recoveryCode) {
    method = "recovery_code";
    const result = await User.consumeRecoveryCode(row.id, recoveryCode);
    ok = result.used;
    recoveryLeft = result.remaining;
  }

  if (!ok) {
    const { locked: nowLocked } = await User.recordFailedLogin(row.email);
    await recordAudit(req, {
      action: nowLocked ? "auth.account_locked" : "auth.mfa.failure",
      actor: row,
      outcome: "failure",
      details: { method },
    });
    return res.status(401).json({ error: "That verification code is not valid. Try again." });
  }

  await User.clearFailedLogins(row.id);
  await recordAudit(req, {
    action: "auth.login.success",
    actor: row,
    details: { mfa: method, ...(recoveryLeft !== undefined ? { recoveryCodesLeft: recoveryLeft } : {}) },
  });
  const full = await User.getById(row.id);
  res.json({ token: await signFullSession(req, full), user: { ...publicUser(full), mfa_enabled: true } });
});

// Signing out cancels this one sign-in token on the server (other sign-ins of the same person are untouched).
export const logout = asyncHandler(async (req, res) => {
  const cancelled = await revokeToken(req.auth?.jti, req.auth?.exp);
  await recordAudit(req, { action: "auth.logout", details: { tokenCancelled: cancelled } });
  res.json({ ok: true });
});

// Ends every sign-in of the person who asks, on all their devices (this one included).
export const signOutEverywhere = asyncHandler(async (req, res) => {
  await User.endAllSessions(req.user.id);
  await revokeToken(req.auth?.jti, req.auth?.exp);
  await recordAudit(req, { action: "auth.sessions.end_all", details: {} });
  res.json({ ok: true });
});

// Where the person's account is signed in right now (their own sign-ins only), newest first.
export const listMySessions = asyncHandler(async (req, res) => {
  const rows = await listSignIns(req.user.id);
  res.json({
    sessions: rows.map((row) => ({
      id: row.jti,
      device: row.device,
      ip: row.ip,
      signedInAt: row.created_at,
      expiresAt: row.expires_at,
      current: row.jti === req.auth?.jti,
    })),
  });
});

// Signs out one of the person's own sign-ins (another device, or this one). Another person's id is "not found".
export const endMySession = asyncHandler(async (req, res) => {
  const ended = await endSignIn(req.user.id, req.params.jti);
  if (!ended) return res.status(404).json({ error: "That sign-in was not found. It may already have ended." });
  await recordAudit(req, { action: "auth.session.end_one", details: { thisDevice: req.params.jti === req.auth?.jti } });
  res.json({ ok: true });
});

export const getMe = asyncHandler(async (req, res) => {
  const account = await User.getById(req.user.id);
  if (!account) return res.status(401).json({ error: "Account is no longer active. Please sign in again." });
  res.json({ user: publicUser(account) });
});

export const getMfaStatus = asyncHandler(async (req, res) => {
  const row = await User.getMfaRow(req.user.id);
  res.json({
    enabled: Boolean(row?.mfa_enabled),
    required: mfaRequiredForRole(req.user.role, { isEmbedded: db.isEmbedded }),
    available: mfaEncryptionKeyAvailable(),
    recoveryCodesRemaining: Array.isArray(row?.mfa_recovery) ? row.mfa_recovery.length : 0,
  });
});

export const startMfaSetup = asyncHandler(async (req, res) => {
  if (!mfaEncryptionKeyAvailable()) {
    return res.status(503).json({
      error: "Multi-factor authentication needs a stable JWT_SECRET (or MFA_ENCRYPTION_KEY) on the server.",
    });
  }
  const row = await User.getMfaRow(req.user.id);
  if (row?.mfa_enabled) {
    return res.status(409).json({ error: "Multi-factor authentication is already enabled." });
  }
  const secret = generateTotpSecret();
  await User.beginMfaEnrollment(req.user.id, encryptSecret(secret, deriveBoxKey()));
  await recordAudit(req, { action: "auth.mfa.setup_started" });
  res.json({ secret, otpauthUrl: otpauthUrl({ issuer: MFA_ISSUER, account: req.user.email, secret }) });
});

export const enableMfa = asyncHandler(async (req, res) => {
  const row = await User.getMfaRow(req.user.id);
  if (!row?.mfa_secret || row.mfa_enabled) {
    return res.status(409).json({ error: "Start the setup first, or MFA is already enabled." });
  }
  const secret = decryptSecretWithAny(row.mfa_secret, deriveBoxKeys());
  const step = secret ? verifyTotp(secret, req.body?.code) : null;
  if (step === null) {
    await recordAudit(req, { action: "auth.mfa.enable_failed", outcome: "failure" });
    return res.status(400).json({ error: "That code is not valid. Check the code in your authenticator app and try again." });
  }
  const codes = generateRecoveryCodes();
  const enabled = await User.enableMfa(req.user.id, step, codes.map((c) => hashRecoveryCode(c)));
  if (!enabled) return res.status(409).json({ error: "Multi-factor authentication is already enabled." });
  await recordAudit(req, { action: "auth.mfa.enabled" });
  // The recovery codes are shown exactly once; only their salted hashes are stored.
  // A full session replaces the enrolment-only one the browser may have been holding.
  const full = await User.getById(req.user.id);
  res.json({ enabled: true, recoveryCodes: codes, token: await signFullSession(req, full), user: { ...publicUser(full), mfa_enabled: true } });
});

export const disableMfa = asyncHandler(async (req, res) => {
  if (mfaRequiredForRole(req.user.role, { isEmbedded: db.isEmbedded })) {
    return res.status(403).json({ error: "Multi-factor authentication is mandatory for your role." });
  }
  const { password, code } = req.body || {};
  const account = await User.findByEmail(req.user.email);
  const row = await User.getMfaRow(req.user.id);
  const secret = row?.mfa_enabled ? decryptSecretWithAny(row.mfa_secret, deriveBoxKeys()) : null;
  const step = secret ? verifyTotp(secret, code, { lastStep: Number(row.mfa_last_step) || 0 }) : null;
  if (!account || typeof password !== "string" || !User.verifyPassword(password, account.password) || step === null) {
    await recordAudit(req, { action: "auth.mfa.disable_failed", outcome: "failure" });
    return res.status(401).json({ error: "Your password or verification code is not correct." });
  }
  await User.disableMfa(req.user.id);
  await recordAudit(req, { action: "auth.mfa.disabled" });
  res.json({ enabled: false });
});

// Lost phone and lost recovery codes: the Admin Office can clear another account's MFA so the
// person can enrol again. Audited, and the person is forced to re-enrol if their role requires it.
export const adminResetMfa = asyncHandler(async (req, res) => {
  const target = await User.getById(req.params.id);
  if (!target) return res.status(404).json({ error: "User not found" });
  await User.disableMfa(target.id, { revokeSessions: true });
  await recordAudit(req, { action: "user.mfa.reset", entityType: "user", entityId: target.id });
  res.json({ reset: true });
});

export const requestPasswordReset = asyncHandler(async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
  const genericResponse = {
    message: "If an account exists for that email, a password reset link will be sent shortly.",
  };
  if (!email) return res.json(genericResponse);

  // If the server cannot send email at all, say so (the same answer for every address, so it does
  // not reveal which accounts exist) instead of promising a link that will never arrive.
  if (!mailStatus().configured) {
    await recordAudit(req, {
      action: "auth.password_reset.unavailable",
      outcome: "failure",
      actor: { id: null, email: email.slice(0, 254), role: null },
    });
    return res.status(503).json({
      code: "mail-not-configured",
      error:
        "Password reset by email is not available on this system yet. Please ask an Admin Office account to set a new password for you.",
    });
  }

  const reset = createPasswordResetToken();
  const user = await User.createPasswordResetToken(email, reset.tokenHash, reset.expiresAt);
  await recordAudit(req, {
    action: "auth.password_reset.requested",
    actor: { id: user?.id ?? null, email: email.slice(0, 254), role: null },
    details: { accountFound: Boolean(user) },
  });
  if (!user) return res.json(genericResponse);

  // Wait for the mail server before answering: on serverless hosting the function can be frozen the
  // moment the reply is sent, which would cut an unawaited send off. A failure is logged and audited
  // but the person still gets the same neutral answer, so nothing reveals whether the account exists.
  try {
    const resetUrl = createPasswordResetUrl(process.env.PASSWORD_RESET_URL, reset.token);
    await sendPasswordResetEmail({ recipient: user.email, resetUrl });
  } catch (error) {
    console.error("Password reset email delivery failed:", error?.message || error);
    await recordAudit(req, {
      action: "auth.password_reset.email_failed",
      outcome: "failure",
      actor: { id: user.id, email: user.email, role: null },
    });
  }

  res.json(genericResponse);
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body || {};
  const strengthError = validatePasswordStrength(password);
  if (typeof token !== "string" || !token || strengthError) {
    return res.status(400).json({
      error: strengthError || `A valid reset token and a password of at least ${MIN_PASSWORD_LENGTH} characters are required.`,
    });
  }

  const reset = await User.resetPasswordWithToken(hashPasswordResetToken(token), password);
  if (!reset) {
    await recordAudit(req, { action: "auth.password_reset.failed", outcome: "failure" });
    return res.status(400).json({ error: "This password reset link is invalid or expired. Request a new one." });
  }
  await recordAudit(req, { action: "auth.password_reset.completed" });
  res.json({ message: "Password reset successfully. You can now sign in." });
});

// Self-service password change for any authenticated user (requires current password)
export const changeOwnPassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const strengthError = validatePasswordStrength(newPassword, { email: req.user.email });
  if (typeof currentPassword !== "string" || !currentPassword) {
    return res.status(400).json({ error: "Current password is required." });
  }
  if (strengthError) {
    return res.status(400).json({ error: strengthError });
  }

  const existing = await User.findByEmail(req.user.email);
  if (!existing || !User.verifyPassword(currentPassword, existing.password)) {
    return res.status(401).json({ error: "Current password is incorrect." });
  }

  const updated = await User.updatePassword(req.user.id, newPassword);
  // Every older sign-in just ended; hand this browser a fresh token so it is not logged out.
  res.json({ message: "Your password has been updated.", token: await signFullSession(req, updated) });
});

// Enforces strict privilege boundaries:
// Only Admin Office can create Admin Office or Payroll Officers accounts.
export const create = asyncHandler(async (req, res) => {
  const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const role = typeof req.body?.role === "string" ? req.body.role.trim() : "";
  const password = req.body?.password;

  if (!rawEmail || !EMAIL_RE.test(rawEmail) || rawEmail.length > 254) {
    return res.status(400).json({ error: "A valid email address is required." });
  }
  if (!ALL_ROLES.includes(role)) {
    return res.status(400).json({ error: "Please select a valid organization role." });
  }
  const strengthError = validatePasswordStrength(password, { email: rawEmail });
  if (strengthError) {
    return res.status(400).json({ error: strengthError });
  }
  if (req.user.role !== ROLES.ADMIN && PRIVILEGED_ROLES.has(role)) {
    return res.status(403).json({
      error: "Only Admin Office can create Admin Office or Payroll Officers accounts.",
    });
  }

  res.status(201).json(await User.create({ email: rawEmail, role, password }));
});

// Enforces strict anti-escalation & self-modification boundaries:
// - Nobody can change their own role.
// - Non-Admins cannot assign Admin/Payroll roles or modify existing Admin/Payroll accounts.
// - The last remaining Admin Office account cannot be demoted.
export const update = asyncHandler(async (req, res) => {
  const nextRole = typeof req.body?.role === "string" ? req.body.role.trim() : "";
  if (!ALL_ROLES.includes(nextRole)) {
    return res.status(400).json({ error: "Please provide a valid organization role." });
  }

  const target = await User.getById(req.params.id);
  if (!target) return res.status(404).json({ error: "User not found" });

  if (String(target.id) === String(req.user.id)) {
    return res.status(403).json({ error: "You cannot change your own role." });
  }

  if (req.user.role !== ROLES.ADMIN) {
    if (PRIVILEGED_ROLES.has(target.role) || PRIVILEGED_ROLES.has(nextRole)) {
      return res.status(403).json({
        error: "Only Admin Office can assign or modify Admin Office or Payroll Officers roles.",
      });
    }
  }

  if (target.role === ROLES.ADMIN && nextRole !== ROLES.ADMIN) {
    const adminCount = await User.countByRole(ROLES.ADMIN);
    if (adminCount <= 1) {
      return res.status(409).json({
        error: "Cannot demote the last remaining Admin Office account.",
      });
    }
  }

  const updated = await User.update(target.id, { role: nextRole });
  if (!updated) return res.status(404).json({ error: "User not found" });
  res.json(updated);
});

export const changePassword = asyncHandler(async (req, res) => {
  const { password } = req.body || {};
  const target = await User.getById(req.params.id);
  const strengthError = validatePasswordStrength(password, { email: target?.email });
  if (strengthError) {
    return res.status(400).json({ error: strengthError });
  }
  const updated = await User.updatePassword(req.params.id, password);
  if (!updated) return res.status(404).json({ error: "User not found" });
  res.json({ message: "Password updated." });
});

export const remove = asyncHandler(async (req, res) => {
  const target = await User.getById(req.params.id);
  if (!target) return res.status(404).json({ error: "User not found" });

  if (String(target.id) === String(req.user.id)) {
    return res.status(403).json({ error: "You cannot delete your own account." });
  }

  if (req.user.role !== ROLES.ADMIN && PRIVILEGED_ROLES.has(target.role)) {
    return res.status(403).json({
      error: "Only Admin Office can delete Admin Office or Payroll Officers accounts.",
    });
  }

  if (target.role === ROLES.ADMIN) {
    const adminCount = await User.countByRole(ROLES.ADMIN);
    if (adminCount <= 1) {
      return res.status(409).json({
        error: "Cannot delete the last remaining Admin Office account.",
      });
    }
  }

  try {
    await User.remove(target.id);
  } catch (err) {
    // The account already has history (notifications, messages, posts, payroll steps...), which is kept.
    if (err?.code === "23503") {
      return res.status(409).json({
        error: "This account already has records (such as messages, notifications or posts), so it cannot be deleted. Admin Office can use Personal data > Erase instead: it removes the person's details and locks the login, and keeps the records.",
      });
    }
    throw err;
  }
  res.status(204).end();
});
