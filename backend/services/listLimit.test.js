import test from "node:test";
import assert from "node:assert/strict";
import { LIST_LIMITS, parsePaging, setPageHeaders } from "./listLimit.js";

const cfg = { defaultLimit: 100, maxLimit: 300 };

test("no query gives the default page", () => {
  assert.deepEqual(parsePaging({}, cfg), { limit: 100, offset: 0 });
  assert.deepEqual(parsePaging(undefined, cfg), { limit: 100, offset: 0 });
});

test("a request can ask for less or more, but never more than the maximum", () => {
  assert.equal(parsePaging({ limit: "25" }, cfg).limit, 25);
  assert.equal(parsePaging({ limit: "99999" }, cfg).limit, 300);
  assert.equal(parsePaging({ limit: "0" }, cfg).limit, 1);
  assert.equal(parsePaging({ limit: "-7" }, cfg).limit, 1);
  assert.equal(parsePaging({ limit: "12.9" }, cfg).limit, 12);
});

test("nonsense falls back to safe values", () => {
  assert.deepEqual(parsePaging({ limit: "abc", offset: "xyz" }, cfg), { limit: 100, offset: 0 });
  assert.deepEqual(parsePaging({ limit: ["5", "50"], offset: ["3"] }, cfg), { limit: 5, offset: 3 });
  assert.equal(parsePaging({ offset: "-4" }, cfg).offset, 0);
  assert.equal(parsePaging({ offset: "99999999999" }, cfg).offset, 1_000_000);
  assert.equal(parsePaging({ limit: "Infinity" }, cfg).limit, 100);
});

test("every long list has a finite default no bigger than its maximum", () => {
  for (const [name, { defaultLimit, maxLimit }] of Object.entries(LIST_LIMITS)) {
    assert.ok(Number.isInteger(defaultLimit) && defaultLimit > 0, name);
    assert.ok(maxLimit >= defaultLimit && maxLimit <= 5000, name);
  }
});

test("headers say how many exist and whether there are more", () => {
  const sent = {};
  const res = { set: (h) => Object.assign(sent, h) };
  setPageHeaders(res, { total: 250, limit: 100, offset: 100, returned: 100 });
  assert.deepEqual(sent, { "X-Total-Count": "250", "X-Page-Limit": "100", "X-Has-More": "true" });
  setPageHeaders(res, { total: 250, limit: 100, offset: 200, returned: 50 });
  assert.equal(sent["X-Has-More"], "false");
});
