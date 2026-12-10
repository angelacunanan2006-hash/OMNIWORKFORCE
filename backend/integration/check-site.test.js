/**
 * The uptime check script (scripts/check-site.mjs) against the real app on a local port, and against
 * made-up unhealthy answers. Nothing leaves this computer.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/check-site.test.js
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
delete process.env.GEMINI_API_KEY;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

const app = (await import("../../api/index.js")).default;
const { runChecks } = await import("../../scripts/check-site.mjs");

let server;
let base;
before(async () => {
  // Serve a stand-in home page next to the real API, the way the live site serves its built page.
  const wrapper = http.createServer((req, res) => {
    if (req.url === "/") {
      res.setHeader("Content-Type", "text/html");
      return res.end('<!doctype html><html><body><div id="root"></div></body></html>');
    }
    return app(req, res);
  });
  server = wrapper.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
});
after(() => server?.close());

const quiet = () => {};

test("a healthy site passes all three checks", async () => {
  const lines = [];
  const result = await runChecks({ baseUrl: base, attempts: 1, delayMs: 0, log: (l) => lines.push(l) });
  assert.equal(result.healthy, true, lines.join("\n"));
  assert.equal(lines.filter((l) => l.includes("OK")).length, 3);
});

test("a server that cannot be reached fails, after retrying", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  };
  const result = await runChecks({ baseUrl: "http://127.0.0.1:9", fetchImpl, attempts: 3, delayMs: 0, log: quiet });
  assert.equal(result.healthy, false);
  assert.equal(result.failures.length, 3);
  assert.match(result.failures[0].reason, /could not be reached \(ECONNREFUSED\)/);
  assert.equal(calls, 9, "each of the three checks was tried three times");
});

test("a database that cannot answer is reported even though the server itself is up", async () => {
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname;
    const json = (status, body) => ({ status, text: async () => JSON.stringify(body) });
    if (path === "/") return { status: 200, text: async () => "<html></html>" };
    if (path === "/api/health") return json(200, { status: "ok" });
    return json(503, { error: "The database is temporarily unavailable." });
  };
  const result = await runChecks({ baseUrl: "https://example.test", fetchImpl, attempts: 1, delayMs: 0, log: quiet });
  assert.equal(result.healthy, false);
  assert.deepEqual(result.failures.map((f) => f.name), ["database"]);
  assert.match(result.failures[0].reason, /status 503/);
});

test("a check that is slow once but fine on retry passes", async () => {
  let n = 0;
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname;
    if (path === "/api/health" && (n += 1) === 1) return { status: 502, text: async () => "bad gateway" };
    const bodies = { "/": "<html></html>", "/api/health": '{"status":"ok"}', "/api/ready": '{"status":"ready","database":"ok"}' };
    return { status: 200, text: async () => bodies[path] };
  };
  const result = await runChecks({ baseUrl: "https://example.test/", fetchImpl, attempts: 2, delayMs: 0, log: quiet });
  assert.equal(result.healthy, true);
});

test("a wrong address is refused up front", async () => {
  await assert.rejects(() => runChecks({ baseUrl: "omniworkforce.vercel.app", log: quiet }), /must start with http/);
});
