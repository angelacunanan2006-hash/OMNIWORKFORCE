/**
 * What happens when Google's Gemini service is slow or stuck.
 *
 * On the live site one AI question once hung until Vercel killed the function after 60 seconds
 * ("Task timed out"). The assistant now gives up on a stuck model after a short time, tries the
 * next model, and when the whole budget is used it answers with a plain message instead of hanging.
 *
 * The Gemini service is replaced by a stand-in that can hang on purpose. The time limits are
 * shortened with environment variables so the test runs in about a second.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/ai-timeouts.test.js
 */
import test, { after, before, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
process.env.GEMINI_API_KEY = "stand-in-key-not-real";
process.env.AI_REQUEST_BUDGET_MS = "1500";
process.env.AI_FIRST_RESPONSE_MS = "300";
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.ADMIN_INITIAL_PASSWORD;
delete process.env.STAFF_INITIAL_PASSWORD;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

const anyKey = new Proxy({}, { get: (_, key) => String(key) });
const stand = { behaviour: {}, calls: [] };
const never = () => new Promise(() => {});
const textChunk = (text) => ({ text, functionCalls: [], candidates: [{ content: { role: "model", parts: [{ text }] } }] });

mock.module("@google/genai", {
  namedExports: {
    Type: anyKey,
    ThinkingLevel: anyKey,
    GoogleGenAI: class {
      models = {
        generateContent: async (params) => {
          stand.calls.push(params.model);
          const how = stand.behaviour[params.model] || "answer";
          if (how === "hang") return never();
          return textChunk(`Answer from ${params.model}`);
        },
        generateContentStream: async (params) => {
          stand.calls.push(params.model);
          const how = stand.behaviour[params.model] || "answer";
          if (how === "hang") return never();
          return (async function* () {
            yield textChunk(`Answer from ${params.model}`);
            if (how === "stall-after-first-chunk") await never();
          })();
        },
      };
    },
  },
});

const app = (await import("../../api/index.js")).default;
const db = (await import("../config/db.js")).default;
const { runWorkforceAgent, runWorkforceAgentStream } = await import("../services/aiAgent.service.js");
const { ROLES } = await import("../constants/roles.js");

let server;
let base;
let admin;
let adminToken;
let ipCounter = 10;
const freshIp = () => `10.5.0.${ipCounter++}`;

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`); // forces database bootstrap
  const { rows } = await db.query("SELECT id, email, role, session_version FROM users WHERE email = $1", ["admin@omniworkforce.ph"]);
  admin = rows[0];
  adminToken = jwt.sign({ id: admin.id, email: admin.email, role: admin.role, sv: Number(admin.session_version) || 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "10m" });
});

after(() => {
  server?.close();
});

const reset = (behaviour) => {
  stand.behaviour = behaviour;
  stand.calls = [];
};
const ask = (stream = true) => ({ user: { ...admin, role: ROLES.ADMIN }, message: "Summarize the latest emails", history: [], dashboardContext: "", attachments: [] });

test("a model that never starts answering is dropped and the next model answers", async () => {
  reset({ "gemini-4-hydrogen": "hang" });
  const started = Date.now();
  let text = "";
  const result = await runWorkforceAgentStream({ ...ask(), onEvent: (e) => e.type === "delta" && (text += e.text) });
  assert.match(result.reply, /Answer from gemini-3\.1-flash-lite/);
  assert.equal(text, "Answer from gemini-3.1-flash-lite");
  assert.deepEqual(stand.calls, ["gemini-4-hydrogen", "gemini-3.1-flash-lite"], "the stuck model was tried once, not retried");
  assert.ok(Date.now() - started < 1400, "it did not wait for the whole budget");
});

test("when every model hangs, the assistant stops at its budget with a timeout, not a hang", async () => {
  reset({ "gemini-4-hydrogen": "hang", "gemini-3.1-flash-lite": "hang" });
  const started = Date.now();
  await assert.rejects(runWorkforceAgentStream(ask()), (err) => err.code === "AI_TIMEOUT" && err.status === 504);
  assert.ok(Date.now() - started < 1500, `gave up after ${Date.now() - started} ms`);
});

test("an answer that stalls part-way is cut off at the budget and the words already sent are kept", async () => {
  reset({ "gemini-4-hydrogen": "stall-after-first-chunk" });
  const started = Date.now();
  let text = "";
  await assert.rejects(
    runWorkforceAgentStream({ ...ask(), onEvent: (e) => e.type === "delta" && (text += e.text) }),
    (err) => err.code === "AI_TIMEOUT"
  );
  assert.equal(text, "Answer from gemini-4-hydrogen");
  assert.ok(Date.now() - started < 1900);
});

test("the one-shot (non-streaming) assistant call also falls back and also stops", async () => {
  reset({ "gemini-4-hydrogen": "hang" });
  const ok = await runWorkforceAgent(ask(false));
  assert.match(ok.reply, /Answer from gemini-3\.1-flash-lite/);

  reset({ "gemini-4-hydrogen": "hang", "gemini-3.1-flash-lite": "hang" });
  await assert.rejects(runWorkforceAgent(ask(false)), (err) => err.code === "AI_TIMEOUT");
});

test("over HTTP the streaming route sends a plain error event and then closes", async () => {
  reset({ "gemini-4-hydrogen": "hang", "gemini-3.1-flash-lite": "hang" });
  const started = Date.now();
  const res = await fetch(`${base}/api/ai-agent/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}`, "X-Forwarded-For": freshIp() },
    body: JSON.stringify({ message: "Summarize the latest emails" }),
  });
  const body = await res.text(); // resolves only if the server closes the stream
  assert.ok(Date.now() - started < 3000, "the stream was closed, not left open");
  assert.match(body, /event: error/);
  assert.match(body, /took too long to answer/);
  assert.match(body, /"retryable":true/);
});

test("over HTTP the one-shot route answers 504 with the same plain message", async () => {
  reset({ "gemini-4-hydrogen": "hang", "gemini-3.1-flash-lite": "hang" });
  const res = await fetch(`${base}/api/ai-agent/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}`, "X-Forwarded-For": freshIp() },
    body: JSON.stringify({ message: "Summarize the latest emails" }),
  });
  assert.equal(res.status, 504);
  assert.match((await res.json()).error, /took too long to answer/);
});

test("a healthy model still answers normally and is called once", async () => {
  reset({});
  const result = await runWorkforceAgentStream(ask());
  assert.match(result.reply, /Answer from gemini-4-hydrogen/);
  assert.deepEqual(stand.calls, ["gemini-4-hydrogen"]);
});
