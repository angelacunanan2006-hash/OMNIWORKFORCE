import jwt from "jsonwebtoken";
import db from "../config/db.js";
import User from "../models/User.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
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
import { ALL_ROLES, ROLES } from "../constants/roles.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PRIVILEGED_ROLES = new Set([ROLES.ADMIN, ROLES.PAYROLL]);
const TURNSTILE_KEY_PATTERN = /^[0-3]x[A-Za-z0-9_-]{20,}$/;
const PLACEHOLDER_ENV_RE = /^(?:(?:MY|YOUR)_|CHANGE_?ME|PLACEHOLDER|<.*>)/i;

function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password.length > 128) {
    return "Password must be 128 characters or fewer.";
  }
  return null;
}

export const getSetupStatus = asyncHandler(async (_req, res) => {
  const setupRequired = await User.isSetupRequired();
  res.json({ setupRequired });
});

export const claimInitialPassword = asyncHandler(async (req, res) => {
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

  if (
    !user ||
    user.password_claimed === false ||
    currentlyLocked ||
    typeof password !== "string" ||
    !User.verifyPassword(password, user.password)
  ) {
    if (user && user.password_claimed !== false && !currentlyLocked && typeof password === "string" && password.length > 0) {
      await User.recordFailedLogin(normalizedEmail);
    }
    return res.status(401).json({
      error: "Invalid email or password. If you have made several attempts, wait 15 minutes before trying again.",
    });
  }

  const rawExpiresIn = (process.env.JWT_EXPIRES_IN || "").trim();
  const expiresIn = /^\d+(ms|s|m|h|d|w|y)?$/i.test(rawExpiresIn) ? rawExpiresIn : "8h";

  await User.clearFailedLogins(user.id);
  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn }
  );

  const {
    password: _omit,
    password_claimed: _omitClaimed,
    failed_login_attempts: _omitFailedAttempts,
    locked_until: _omitLockedUntil,
    ...safeUser
  } = user;
  res.json({ token, user: safeUser });
});

export const requestPasswordReset = asyncHandler(async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
  const genericResponse = {
    message: "If an account exists for that email, a password reset link will be sent shortly.",
  };
  if (!email) return res.json(genericResponse);

  const reset = createPasswordResetToken();
  const user = await User.createPasswordResetToken(email, reset.tokenHash, reset.expiresAt);
  if (!user) return res.json(genericResponse);

  const baseUrl = process.env.PASSWORD_RESET_URL;
  if (!baseUrl) {
    console.error("Password reset email failed: PASSWORD_RESET_URL is not configured.");
    return res.json(genericResponse);
  }

  try {
    const resetUrl = createPasswordResetUrl(baseUrl, reset.token);
    sendPasswordResetEmail({ recipient: user.email, resetUrl })
      .catch((error) => console.error("Password reset email delivery failed:", error));
  } catch (error) {
    console.error("Password reset email setup failed:", error);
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
    return res.status(400).json({ error: "This password reset link is invalid or expired. Request a new one." });
  }
  res.json({ message: "Password reset successfully. You can now sign in." });
});

// Self-service password change for any authenticated user (requires current password)
export const changeOwnPassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const strengthError = validatePasswordStrength(newPassword);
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

  await User.updatePassword(req.user.id, newPassword);
  res.json({ message: "Your password has been updated." });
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
  const strengthError = validatePasswordStrength(password);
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
  const strengthError = validatePasswordStrength(password);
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

  await User.remove(target.id);
  res.status(204).end();
});
