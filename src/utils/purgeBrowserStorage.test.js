import test from "node:test";
import assert from "node:assert/strict";
import { purgeBrowserStorage } from "./purgeBrowserStorage.js";

function fakeStore(entries) {
  const map = new Map(Object.entries(entries));
  return {
    get length() { return map.size; },
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => map.delete(k),
    keys: () => Array.from(map.keys()),
  };
}

test("logout wipes the AI chat history and every other app-owned key", () => {
  const session = fakeStore({
    "owf_ai_session::admin@x.ph::Admin Office": "[...payroll answers...]",
    "owf_other": "1",
    "unrelated_site_key": "keep",
  });
  const local = fakeStore({ "owf_starred_emails_Admin Office": "[1,2]", "theme": "dark" });
  const removed = purgeBrowserStorage([session, local]);
  assert.equal(removed, 3);
  assert.deepEqual(session.keys(), ["unrelated_site_key"]);
  assert.deepEqual(local.keys(), ["theme"]);
});

test("unavailable storage never breaks logout", () => {
  const broken = { get length() { throw new Error("denied"); }, key() {}, removeItem() {} };
  assert.equal(purgeBrowserStorage([broken]), 0);
});
