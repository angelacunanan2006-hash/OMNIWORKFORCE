/**
 * Rate-limit store shared by every server instance.
 *
 * express-rate-limit keeps its counters in each process's memory by default. On Vercel every
 * request can land on a different serverless instance, so an attacker would get a fresh
 * allowance on each one. This store keeps the counters in the shared Postgres database
 * (table rate_limit_hits), so the limit holds across all instances.
 *
 * It switches itself off in the throw-away in-memory demo database (one process, so the normal
 * in-memory counters are already correct) and if the database ever errors it lets the request
 * through (`passOnStoreError`) instead of locking everyone out.
 */
import { MemoryStore } from "express-rate-limit";
import db from "../config/db.js";

export class AdaptiveRateLimitStore {
  localKeys = false;

  constructor(prefix) {
    this.prefix = `${prefix}:`;
    this.memory = new MemoryStore();
    this.windowMs = 60_000;
  }

  init(options) {
    this.windowMs = options.windowMs;
    this.memory.init(options);
  }

  get shared() {
    return !db.isEmbedded;
  }

  key(raw) {
    return `${this.prefix}${raw}`;
  }

  async increment(rawKey) {
    if (!this.shared) return this.memory.increment(rawKey);
    const { rows } = await db.query(
      `INSERT INTO rate_limit_hits (key, hits, reset_at)
       VALUES ($1, 1, now() + ($2::bigint * interval '1 millisecond'))
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN rate_limit_hits.reset_at <= now() THEN 1 ELSE rate_limit_hits.hits + 1 END,
         reset_at = CASE WHEN rate_limit_hits.reset_at <= now()
                         THEN now() + ($2::bigint * interval '1 millisecond')
                         ELSE rate_limit_hits.reset_at END
       RETURNING hits, reset_at`,
      [this.key(rawKey), this.windowMs]
    );
    // Housekeeping on roughly 1% of calls keeps the table small without a scheduled job.
    if (Math.random() < 0.01) {
      db.query("DELETE FROM rate_limit_hits WHERE reset_at < now() - interval '1 hour'").catch(() => {});
    }
    return { totalHits: Number(rows[0].hits), resetTime: new Date(rows[0].reset_at) };
  }

  async decrement(rawKey) {
    if (!this.shared) return this.memory.decrement(rawKey);
    await db.query("UPDATE rate_limit_hits SET hits = GREATEST(hits - 1, 0) WHERE key = $1", [this.key(rawKey)]);
  }

  async resetKey(rawKey) {
    if (!this.shared) return this.memory.resetKey(rawKey);
    await db.query("DELETE FROM rate_limit_hits WHERE key = $1", [this.key(rawKey)]);
  }

  async resetAll() {
    if (!this.shared) return this.memory.resetAll();
    await db.query("DELETE FROM rate_limit_hits WHERE key LIKE $1", [`${this.prefix}%`]);
  }
}
