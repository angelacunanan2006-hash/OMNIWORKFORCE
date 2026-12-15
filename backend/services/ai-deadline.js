/**
 * Time limits for calls to Google's Gemini service.
 *
 * Why this exists: on Vercel a function is killed after 60 seconds ("Task timed out"), and the
 * person sees nothing useful. A Gemini call that hangs used to run until that happened. Now:
 *  - one model that does not start answering within `firstResponseMs` is given up on, and the
 *    next model is tried;
 *  - the whole request has a budget (`totalMs`), kept safely under Vercel's 60 seconds, and when it
 *    runs out the person gets a plain message instead of a dead request.
 *
 * Both limits can be changed with AI_REQUEST_BUDGET_MS and AI_FIRST_RESPONSE_MS (milliseconds).
 */

/** The whole AI request ran out of time. Shown to the person as a plain message. */
export class AiTimeoutError extends Error {
  constructor(message = "The AI took too long to answer.") {
    super(message);
    this.name = "AiTimeoutError";
    this.code = "AI_TIMEOUT";
    this.status = 504;
  }
}

/** One model did not start answering in time. The caller moves on to the next model. */
export class AiAttemptTimeout extends Error {
  constructor(message = "The model did not start answering in time.") {
    super(message);
    this.name = "AiAttemptTimeout";
    this.code = "AI_ATTEMPT_TIMEOUT";
    this.status = 504;
  }
}

function pickNumber(raw, fallback, min, max) {
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback;
}

export function aiTimeLimits(env = process.env) {
  const onVercel = Boolean(env.VERCEL);
  const totalMs = pickNumber(env.AI_REQUEST_BUDGET_MS, onVercel ? 45000 : 120000, 200, 300000);
  const firstResponseMs = pickNumber(env.AI_FIRST_RESPONSE_MS, onVercel ? 18000 : 40000, 100, 120000);
  // Do not start another attempt when almost nothing is left of the budget.
  const minAttemptMs = Math.min(3000, Math.floor(totalMs / 5));
  return { totalMs, firstResponseMs, minAttemptMs };
}

export function startDeadline(totalMs) {
  const endsAt = Date.now() + totalMs;
  return {
    endsAt,
    remainingMs: () => Math.max(0, endsAt - Date.now()),
    expired: () => Date.now() >= endsAt,
  };
}

/**
 * Resolves like `promise`, but rejects with `makeError()` if it takes longer than `ms`.
 * The slow promise is left alone (it cannot be cancelled from here); nothing waits for it.
 */
export function withTimeLimit(promise, ms, makeError = () => new AiTimeoutError()) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(makeError()), Math.max(0, ms));
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function isAiTimeout(err) {
  return err instanceof AiTimeoutError || err instanceof AiAttemptTimeout;
}
