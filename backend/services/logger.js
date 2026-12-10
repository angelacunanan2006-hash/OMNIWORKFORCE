// One JSON object per line, so the host's log search (Vercel > Logs) can filter by event, status or
// request id. Only technical facts go in: never a request or response body, header, token, email
// address or other personal data. The account is identified by its numeric id only.
import crypto from "node:crypto";

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Middleware: gives every request an id (kept if the caller sent a sensible one) and echoes it back. */
export function requestId(req, res, next) {
  const sent = req.headers["x-request-id"];
  req.id = typeof sent === "string" && SAFE_REQUEST_ID.test(sent) ? sent : crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  next();
}

const clip = (value, max) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);

export function logEvent(level, event, fields = {}, sink = console) {
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...fields });
  (level === "error" ? sink.error : level === "warn" ? sink.warn : sink.log).call(sink, line);
}

/** The facts worth keeping about a failed request. Never the body, query string or database "detail". */
export function describeRequestError(req, err, status) {
  return {
    requestId: req.id,
    method: req.method,
    path: clip(String(req.originalUrl || req.url || "").split("?")[0], 200),
    status,
    userId: req.user?.id ?? null,
    errorName: clip(err?.name, 60),
    errorCode: err?.code ? clip(err.code, 30) : undefined,
    message: clip(err?.message, 300),
  };
}

const SLOW_MS = 3000;

/** Middleware: logs requests that took unusually long, so slowness shows up before anyone complains. */
export function slowRequestLog(thresholdMs = SLOW_MS, sink = console) {
  return (req, res, next) => {
    const started = Date.now();
    res.on("finish", () => {
      const ms = Date.now() - started;
      if (ms >= thresholdMs) {
        logEvent("warn", "request.slow", {
          requestId: req.id,
          method: req.method,
          path: clip(String(req.originalUrl || req.url || "").split("?")[0], 200),
          status: res.statusCode,
          ms,
          userId: req.user?.id ?? null,
        }, sink);
      }
    });
    next();
  };
}
