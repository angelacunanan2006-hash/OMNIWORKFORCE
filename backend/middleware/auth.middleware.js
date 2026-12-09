import jwt from "jsonwebtoken";
import User from "../models/User.js";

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
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  try {
    const activeUser = await User.getById(payload.id);
    if (!activeUser) {
      return res.status(401).json({ error: "Account is no longer active. Please sign in again." });
    }
    req.user = {
      id: activeUser.id,
      email: activeUser.email,
      role: activeUser.role,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}
