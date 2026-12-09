/**
 * Strict CORS origin allowlist helper for Express HTTP routes and Socket.IO.
 * Blocks arbitrary third-party websites from making authenticated cross-origin requests
 * while preserving same-origin, localhost dev, AI Studio preview, and Vercel deployments.
 */

function normalizeOrigin(raw) {
  if (!raw || typeof raw !== "string") return "";
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.origin.toLowerCase();
  } catch {
    return "";
  }
}

function getConfiguredOrigins() {
  const allowed = new Set();
  const list = [
    ...(process.env.ALLOWED_ORIGINS || "").split(","),
    process.env.APP_URL || "",
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "",
    process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : "",
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "",
  ];
  for (const item of list) {
    const norm = normalizeOrigin(item);
    if (!norm) continue;
    allowed.add(norm);
    // AI Studio serves each applet on a paired ais-dev-<id>.run.app and ais-pre-<id>.run.app host.
    // Permit only this exact applet's sibling origin, never arbitrary *.run.app domains.
    try {
      const parsed = new URL(norm);
      if (parsed.hostname.endsWith(".run.app")) {
        if (parsed.hostname.startsWith("ais-dev-")) {
          allowed.add(`${parsed.protocol}//ais-pre-${parsed.host.slice("ais-dev-".length)}`);
        } else if (parsed.hostname.startsWith("ais-pre-")) {
          allowed.add(`${parsed.protocol}//ais-dev-${parsed.host.slice("ais-pre-".length)}`);
        }
      }
    } catch {
      // ignore malformed URL
    }
  }
  return allowed;
}

export function isAllowedOrigin(origin, reqHost = "") {
  // Same-origin non-CORS requests (no Origin header) are allowed by browsers only for non-cross-origin calls
  if (!origin) return true;

  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;

  const configured = getConfiguredOrigins();
  if (configured.has(normalized)) return true;

  try {
    const parsed = new URL(normalized);
    const originHost = parsed.host.toLowerCase();
    const originHostname = parsed.hostname.toLowerCase();

    // Always allow exact same-host requests (handles reverse proxies like Cloud Run / Vercel / AI Studio)
    if (reqHost) {
      const cleanReqHost = String(reqHost).split(",")[0].trim().toLowerCase();
      if (cleanReqHost && originHost === cleanReqHost) return true;
    }

    // Allow local development loopback origins
    if (originHostname === "localhost" || originHostname === "127.0.0.1") {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function createCorsOptionsDelegate() {
  return (req, callback) => {
    const origin = req.headers.origin;
    const reqHost =
      req.headers["x-forwarded-host"] ||
      req.headers["x-original-host"] ||
      req.headers.host ||
      "";
    const allowed = isAllowedOrigin(origin, reqHost);

    if (!allowed) {
      const err = new Error("Cross-origin request blocked by CORS policy.");
      err.status = 403;
      return callback(err, { origin: false });
    }

    return callback(null, {
      origin: Boolean(origin),
      credentials: false,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      maxAge: 600,
    });
  };
}

export function socketAllowRequest(req, callback) {
  const origin = req.headers?.origin;
  const reqHost =
    req.headers?.["x-forwarded-host"] ||
    req.headers?.["x-original-host"] ||
    req.headers?.host ||
    "";
  if (isAllowedOrigin(origin, reqHost)) {
    return callback(null, true);
  }
  return callback("WebSocket origin not allowed by CORS policy.", false);
}

export function socketCorsOrigin(origin, callback) {
  if (!origin) return callback(null, true);
  if (isAllowedOrigin(origin, "")) return callback(null, true);
  return callback(new Error("WebSocket origin not allowed by CORS policy."));
}
