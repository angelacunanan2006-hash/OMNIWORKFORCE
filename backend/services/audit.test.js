import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeDetails } from "./audit.js";

test("secrets and credentials are dropped from audit details", () => {
  const out = sanitizeDetails({
    method: "PATCH",
    password: "hunter2",
    newPassword: "x",
    token: "abc",
    mfaToken: "abc",
    recoveryCode: "AAAAA-BBBBB",
    code: "123456",
    authorization: "Bearer x",
    apiSecret: "s",
    employeeCode: "EMP-1001",
    status: 200,
  });
  assert.deepEqual(out, { method: "PATCH", employeeCode: "EMP-1001", status: 200 });
});

test("control characters cannot forge extra log lines, and long values are cut", () => {
  const out = sanitizeDetails({ note: "ok\nFAKE ENTRY\r\u0000" + "x".repeat(500) });
  assert.doesNotMatch(out.note, /[\n\r\u0000]/);
  assert.ok(out.note.length <= 200);
});

test("nesting and size are bounded", () => {
  const deep = { a: { b: { c: { d: 1 } } } };
  assert.deepEqual(sanitizeDetails(deep), { a: { b: null } });
  const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, i]));
  assert.equal(Object.keys(sanitizeDetails(many)).length, 20);
});

test("non-serialisable values become null instead of throwing", () => {
  assert.equal(sanitizeDetails(() => 1), null);
  assert.equal(sanitizeDetails(NaN), null);
  assert.equal(sanitizeDetails(undefined), null);
});
