import test from "node:test";
import assert from "node:assert/strict";
import {
  friendlyMessage,
  isChunkLoadError,
  isNetworkError,
  NETWORK_MESSAGE,
  reloadOnceForNewVersion,
  SCREEN_MESSAGE,
  UNEXPECTED_MESSAGE,
} from "./loadFailure.js";

test("a screen that could not be downloaded is told apart in every browser's wording", () => {
  assert.equal(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://x.test/assets/AgentTasksView-Bx3.js")), true);
  assert.equal(isChunkLoadError(new TypeError("error loading dynamically imported module: https://x.test/a.js")), true); // Firefox
  assert.equal(isChunkLoadError(new TypeError("Importing a module script failed.")), true); // Safari
  assert.equal(isChunkLoadError(new Error("Unable to preload CSS for /assets/OwnPayslips-Dk3x.css")), true); // the build tool's own wording
  assert.equal(isChunkLoadError(Object.assign(new Error("x"), { name: "ChunkLoadError" })), true);
  assert.equal(isChunkLoadError(new Error("Could not save the task.")), false);
});

test("a lost connection is told apart in every browser's wording", () => {
  for (const text of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed", "Network request failed"]) {
    assert.equal(isNetworkError(new TypeError(text)), true, text);
  }
  assert.equal(isNetworkError(new Error("Wrong password.")), false);
});

test("technical wording never reaches the screen, but the app's own sentences do", () => {
  assert.equal(friendlyMessage(new TypeError("Failed to fetch dynamically imported module: https://x.test/a.js"), "fallback"), SCREEN_MESSAGE);
  assert.equal(friendlyMessage(new TypeError("Failed to fetch"), "fallback"), NETWORK_MESSAGE);
  assert.equal(friendlyMessage(new SyntaxError("Unexpected token '<', \"<html><body>\"... is not valid JSON"), "Could not load the tasks."), "Could not load the tasks.");
  assert.equal(friendlyMessage(new TypeError("Cannot read properties of undefined (reading 'map')"), "Could not load the tasks."), "Could not load the tasks.");
  assert.equal(friendlyMessage(new Error("[object Object]"), "Could not save."), "Could not save.");
  assert.equal(friendlyMessage(new Error("That email address is already in use."), "Could not create account."), "That email address is already in use.");
  assert.equal(friendlyMessage(new Error("Too many requests. Please slow down."), "x"), "Too many requests. Please slow down.");
  assert.equal(friendlyMessage(undefined), UNEXPECTED_MESSAGE);
  assert.equal(friendlyMessage(new Error(""), "Could not do it."), "Could not do it.");
  assert.equal(friendlyMessage(new Error("a".repeat(400)), "Could not do it."), "Could not do it.");
  assert.equal(friendlyMessage("Plain text", "fallback"), "Plain text");
});

test("a crash while drawing never shows its own wording when ownMessage is off", () => {
  assert.equal(friendlyMessage(new Error("Something broke in the table"), "Something unexpected happened.", { ownMessage: false }), "Something unexpected happened.");
  assert.equal(friendlyMessage(new TypeError("Failed to fetch dynamically imported module: x"), "fallback", { ownMessage: false }), SCREEN_MESSAGE);
});

test("the automatic reload after an update happens once a minute, never in a loop", () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  let reloads = 0;
  const reload = () => (reloads += 1);
  assert.equal(reloadOnceForNewVersion({ storage, now: 1_000_000, reload }), true);
  assert.equal(reloads, 1);
  assert.equal(reloadOnceForNewVersion({ storage, now: 1_030_000, reload }), false, "30 s later: no second reload");
  assert.equal(reloads, 1);
  assert.equal(reloadOnceForNewVersion({ storage, now: 1_061_000, reload }), true, "after a minute it may try again");
  assert.equal(reloads, 2);
  const noStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => {} };
  assert.equal(reloadOnceForNewVersion({ storage: noStorage, now: 5, reload }), false, "no storage: no reload, so no loop");
  assert.equal(reloads, 2);
});
