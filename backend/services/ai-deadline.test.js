/**
 * The time limits around Gemini calls (see ai-deadline.js).
 * Run: node --test backend/services/ai-deadline.test.js
 */
import test from "node:test";
import assert from "node:assert/strict";
import { AiAttemptTimeout, AiTimeoutError, aiTimeLimits, isAiTimeout, startDeadline, withTimeLimit } from "./ai-deadline.js";

test("on Vercel the whole-request budget stays well under the 60-second kill", () => {
  const { totalMs, firstResponseMs } = aiTimeLimits({ VERCEL: "1" });
  assert.ok(totalMs <= 50000, `budget ${totalMs} ms must leave room before Vercel's 60 s limit`);
  assert.ok(firstResponseMs < totalMs / 2, "a stuck first model must leave time for the next one");
});

test("the limits can be changed, and nonsense values are ignored", () => {
  assert.equal(aiTimeLimits({ AI_REQUEST_BUDGET_MS: "9000", AI_FIRST_RESPONSE_MS: "3000" }).totalMs, 9000);
  assert.equal(aiTimeLimits({ AI_REQUEST_BUDGET_MS: "9000", AI_FIRST_RESPONSE_MS: "3000" }).firstResponseMs, 3000);
  assert.equal(aiTimeLimits({ VERCEL: "1", AI_REQUEST_BUDGET_MS: "banana" }).totalMs, 45000);
  assert.equal(aiTimeLimits({ VERCEL: "1", AI_REQUEST_BUDGET_MS: "99999999" }).totalMs, 45000);
  assert.equal(aiTimeLimits({ VERCEL: "1", AI_REQUEST_BUDGET_MS: "5" }).totalMs, 45000);
});

test("withTimeLimit passes a fast answer through and cuts off a slow one", async () => {
  assert.equal(await withTimeLimit(Promise.resolve("ok"), 1000), "ok");
  await assert.rejects(withTimeLimit(new Promise(() => {}), 40), (err) => err instanceof AiTimeoutError && err.status === 504);
  await assert.rejects(withTimeLimit(new Promise(() => {}), 40, () => new AiAttemptTimeout()), (err) => err instanceof AiAttemptTimeout);
});

test("withTimeLimit does not hide a real error from the model", async () => {
  await assert.rejects(withTimeLimit(Promise.reject(new Error("RESOURCE_EXHAUSTED")), 1000), /RESOURCE_EXHAUSTED/);
});

test("a deadline counts down and reports when it has passed", async () => {
  const deadline = startDeadline(60);
  assert.equal(deadline.expired(), false);
  assert.ok(deadline.remainingMs() > 0);
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(deadline.expired(), true);
  assert.equal(deadline.remainingMs(), 0);
});

test("both timeout kinds are recognised, other errors are not", () => {
  assert.equal(isAiTimeout(new AiTimeoutError()), true);
  assert.equal(isAiTimeout(new AiAttemptTimeout()), true);
  assert.equal(isAiTimeout(new Error("boom")), false);
});
