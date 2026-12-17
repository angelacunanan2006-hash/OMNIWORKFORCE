import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useNotifications, { NOTIFICATION_POLL_MS } from "./useNotifications";

const note = (id, title, extra = {}) => ({ id, title, description: `${title} text`, is_read: false, ...extra });

const AUTH = { Authorization: "Bearer t" }; // one object, as the real app keeps it
let server; // what the stand-in server answers
let calls;
let visibility;

beforeEach(() => {
  // Only the repeating timer is faked; everything else (promises, React) keeps running normally.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  server = [note(1, "Old one", { is_read: true })];
  calls = 0;
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      calls += 1;
      if (server === "down") throw new TypeError("Failed to fetch");
      return { ok: true, json: async () => server };
    })
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function start(options = {}) {
  const showToast = vi.fn();
  const onFresh = vi.fn();
  const view = renderHook(() => useNotifications("token", AUTH, null, showToast, { onFresh, ...options }));
  await settle();
  return { view, showToast, onFresh };
}
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
const tick = (ms = NOTIFICATION_POLL_MS) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

describe("new notifications without a live connection", () => {
  it("announces nothing for what was already there, then shows a new one once, a minute later", async () => {
    const { view, showToast, onFresh } = await start();
    expect(view.result.current.notifications.map((n) => n.title)).toEqual(["Old one"]);
    expect(showToast).not.toHaveBeenCalled();

    server = [note(2, "New email"), ...server];
    await tick();
    expect(view.result.current.notifications.map((n) => n.title)).toEqual(["New email", "Old one"]);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("New email");
    expect(onFresh).toHaveBeenCalledTimes(1);
    expect(onFresh.mock.calls[0][0].title).toBe("New email");

    await tick(); // nothing new: no repeat
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(onFresh).toHaveBeenCalledTimes(1);
  });

  it("says how many when several arrive between two checks", async () => {
    const { showToast } = await start();
    server = [note(4, "Task completed"), note(3, "New email"), ...server];
    await tick();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("2 new notifications");
  });

  it("does not check while a live connection works, nor while the tab is hidden, and checks at once on return", async () => {
    const live = await start({ socketConnected: true });
    const before = calls;
    server = [note(2, "New email"), ...server];
    await tick(NOTIFICATION_POLL_MS * 3);
    expect(calls).toBe(before);
    live.view.unmount();

    const { showToast } = await start();
    visibility = "hidden";
    server = [note(5, "New email"), ...server];
    await tick(NOTIFICATION_POLL_MS * 2);
    expect(showToast).not.toHaveBeenCalled();
    visibility = "visible";
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(showToast).toHaveBeenCalledWith("New email");
  });

  it("a failed check is silent and the next one still works", async () => {
    const { showToast } = await start();
    server = "down";
    await tick();
    expect(showToast).not.toHaveBeenCalled();
    server = [note(6, "New email")];
    await tick();
    expect(showToast).toHaveBeenCalledWith("New email");
  });

  it("stops checking after sign-out", async () => {
    const { view } = await start();
    const before = calls;
    view.unmount();
    await tick(NOTIFICATION_POLL_MS * 3);
    expect(calls).toBe(before);
  });
});
