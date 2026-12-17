import jwt from "jsonwebtoken";
import { ipKeyGenerator } from "express-rate-limit";

// Who the general API limit counts. A signed-in person is counted on their own (person + internet address), so a
// whole office or a classroom that shares one address is not locked out together when each screen refreshes itself
// once a minute. A request with no valid sign-in token (or a forged one) is counted by internet address like
// before, so the limit still protects the public endpoints. The token is only used to pick the counter;
// requireAuth still decides access.
export function apiRateKey(req) {
  const address = ipKeyGenerator(req.ip || "");
  const header = String(req.headers?.authorization || "");
  if (header.startsWith("Bearer ")) {
    const token = header.slice("Bearer ".length).trim();
    if (token && process.env.JWT_SECRET) {
      try {
        const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
        if (!payload.purpose && payload.id !== undefined && payload.id !== null) return `user:${payload.id}|${address}`;
      } catch {
        // Not a valid token: fall through to the address.
      }
    }
  }
  return `ip:${address}`;
}
