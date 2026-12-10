import test from "node:test";
import assert from "node:assert/strict";
import { describeRequestError, logEvent, requestId, slowRequestLog } from "./logger.js";

function fakeSink() {
  const lines = [];
  return { lines, log: (l) => lines.push(["log", l]), warn: (l) => lines.push(["warn", l]), error: (l) => lines.push(["error", l]) };
}

test("every request gets an id, a sensible caller-supplied id is kept, a hostile one is replaced", () => {
  const run = (header) => {
    const req = { headers: header === undefined ? {} : { "x-request-id": header } };
    const out = {};
    requestId(req, { setHeader: (k, v) => (out[k] = v) }, () => {});
    return { id: req.id, header: out["X-Request-Id"] };
  };
  assert.match(run().id, /^[0-9a-f-]{36}$/);
  assert.equal(run("abc-12345.def").id, "abc-12345.def");
  assert.equal(run("abc-12345.def").header, "abc-12345.def");
  for (const bad of ["short", "has space in it 123", "x".repeat(200), "evil\nHeader: injected", "<script>alert(1)</script>"]) {
    assert.match(run(bad).id, /^[0-9a-f-]{36}$/, bad);
  }
});

test("a log line is one JSON object with a level and event", () => {
  const sink = fakeSink();
  logEvent("error", "request.failed", { status: 500 }, sink);
  logEvent("warn", "request.slow", {}, sink);
  logEvent("info", "hello", {}, sink);
  assert.deepEqual(sink.lines.map(([kind]) => kind), ["error", "warn", "log"]);
  const first = JSON.parse(sink.lines[0][1]);
  assert.equal(first.event, "request.failed");
  assert.equal(first.level, "error");
  assert.equal(first.status, 500);
  assert.ok(!Number.isNaN(Date.parse(first.time)));
});

test("a failed-request record has the facts but never the query string, body, headers or database detail", () => {
  const req = {
    id: "req-12345678",
    method: "POST",
    originalUrl: "/api/users/password/forgot?email=maria@example.com&token=SECRET123",
    body: { email: "maria@example.com", password: "hunter2hunter2" },
    headers: { authorization: "Bearer SECRETTOKEN" },
    user: { id: 7, email: "maria@example.com" },
  };
  const err = Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
    code: "23505",
    detail: "Key (email)=(maria@example.com) already exists.",
  });
  const record = describeRequestError(req, err, 500);
  assert.equal(record.path, "/api/users/password/forgot");
  assert.equal(record.userId, 7);
  assert.equal(record.errorCode, "23505");
  const text = JSON.stringify(record);
  for (const secret of ["maria@example.com", "SECRET123", "SECRETTOKEN", "hunter2", "Key (email)"]) {
    assert.equal(text.includes(secret), false, `${secret} must not be logged`);
  }
});

test("control characters cannot forge an extra log line", () => {
  const record = describeRequestError({ id: "x", method: "GET", originalUrl: "/api/a\nfake" }, new Error("boom\n{\"level\":\"info\"}"), 500);
  assert.equal(/[\n\r]/.test(JSON.stringify(record)), false);
  const sink = fakeSink();
  logEvent("error", "request.failed", record, sink);
  assert.equal(sink.lines[0][1].split("\n").length, 1);
});

test("only slow requests are logged", async () => {
  const sink = fakeSink();
  const middleware = slowRequestLog(20, sink);
  const finish = [];
  const run = async (waitMs) => {
    const res = { statusCode: 200, on: (_event, fn) => finish.push(fn) };
    middleware({ id: "req-12345678", method: "GET", originalUrl: "/api/x?secret=1" }, res, () => {});
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    finish.pop()();
  };
  await run(0);
  assert.equal(sink.lines.length, 0);
  await run(40);
  assert.equal(sink.lines.length, 1);
  const logged = JSON.parse(sink.lines[0][1]);
  assert.equal(logged.event, "request.slow");
  assert.equal(logged.path, "/api/x");
  assert.ok(logged.ms >= 20);
});
