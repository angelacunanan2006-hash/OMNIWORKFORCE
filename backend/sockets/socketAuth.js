import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { isTokenRevoked } from "../services/token-revocation.js";

// Verifies Socket.IO connection JWT with pinned HS256 algorithm and confirms
// the user account is still active in the database with its current role.
export async function socketAuth(socket, next) {
  const token = socket.handshake.auth?.token;

  if (!token || typeof token !== "string") {
    return next(new Error("Missing authentication token"));
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return next(new Error("Invalid or expired token"));
  }

  if (payload.purpose || payload.mfaSetup) {
    return next(new Error("Invalid or expired token"));
  }

  try {
    if (await isTokenRevoked(payload.jti)) {
      return next(new Error("Your sign-in has ended"));
    }
    const activeUser = await User.getById(payload.id);
    if (!activeUser) {
      return next(new Error("Account is no longer active"));
    }
    if ((Number(payload.sv) || 0) !== (Number(activeUser.session_version) || 0)) {
      return next(new Error("Your sign-in has ended"));
    }
    socket.user = {
      id: activeUser.id,
      email: activeUser.email,
      role: activeUser.role,
    };
    return next();
  } catch {
    return next(new Error("Authentication verification failed"));
  }
}
