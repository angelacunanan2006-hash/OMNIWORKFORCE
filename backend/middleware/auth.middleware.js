import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { isTokenRevoked } from "../services/token-revocation.js";

// Reads "Authorization: Bearer <token>", verifies its HS256 signature, and confirms
// the account still exists with its current database role. Deleted or demoted users
// lose access immediately instead of retaining stale JWT privileges until expiry.
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or malformed Authorization header" });
  }

  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    return res.status(401).json({ error: "Missing authentication token" });
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return res.status(401).json({ error: "Invalid or expired token", code: "SESSION_ENDED" });
  }

  // Short-lived "second step" tokens only prove the password was correct; they are not sessions.
  if (payload.purpose) {
    return res.status(401).json({ error: "Invalid or expired token", code: "SESSION_ENDED" });
  }

  // A session issued to a privileged account that has not enrolled in MFA yet can do
  // nothing except finish enrolling.
  const url = String(req.originalUrl || "");
  if (payload.mfaSetup && !url.startsWith("/api/users/me/mfa") && !url.startsWith("/api/users/logout")) {
    return res.status(403).json({
      error: "Set up multi-factor authentication to continue.",
      code: "MFA_SETUP_REQUIRED",
    });
  }

  try {
    // A token the person signed out of is dead from then on, even though its signature is still valid.
    if (await isTokenRevoked(payload.jti)) {
      return res.status(401).json({
        error: "Your sign-in has ended. Please sign in again.",
        code: "SESSION_ENDED",
      });
    }
    const activeUser = await User.getById(payload.id);
    if (!activeUser) {
      return res.status(401).json({ error: "Account is no longer active. Please sign in again.", code: "SESSION_ENDED" });
    }
    // A token issued before the last password change / Admin MFA reset carries an older number.
    if ((Number(payload.sv) || 0) !== (Number(activeUser.session_version) || 0)) {
      return res.status(401).json({
        error: "Your sign-in has ended. Please sign in again.",
        code: "SESSION_ENDED",
      });
    }
    req.user = {
      id: activeUser.id,
      email: activeUser.email,
      role: activeUser.role,
    };
    req.auth = { jti: payload.jti, exp: payload.exp };
    return next();
  } catch (err) {
    return next(err);
  }
}
