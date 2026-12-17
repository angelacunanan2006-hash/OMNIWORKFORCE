import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useFallbackRefresh, { FALLBACK_REFRESH_MS, sameItems } from "./useFallbackRefresh";

// A stand-in for the live connection: remembers its listeners so a test can say "connected" or "dropped".
function fakeSocket(connected = false) {
  const handlers = {};
  return {
    connected,
    on: (name, fn) => ((handlers[name] ||= new Set()).add(fn), undefined),
    off: (name, fn) => handlers[name]?.delete(fn),
    emit: (name) => handlers[name]?.forEach((fn) => fn()),
  };
}

let visibility;
let online;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  visibility = "visible";
  online = true;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
});
afterEach(() => vi.useRealTimers());

const tick = (ms = FALLBACK_REFRESH_MS) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
    await new Promise((resolve) => setTimeout(resolve, 5));
  });

describe("refresh once a minute when there is no live connection", () => {
  it("asks again every minute while the tab is showing", async () => {
    const refresh = vi.fn(async () => {});
    renderHook(() => useFallbackRefresh(fakeSocket(false), refresh));
    expect(refresh).not.toHaveBeenCalled();
    await tick();
    expect(refresh).toHaveBeenCalledTimes(1);
    await tick();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("does nothing while a live connection is up, and starts again when it drops", async () => {
    const refresh = vi.fn(async () => {});
    const socket = fakeSocket(true);
    renderHook(() => useFallbackRefresh(socket, refresh));
    await tick(FALLBACK_REFRESH_MS * 3);
    expect(refresh).not.toHaveBeenCalled();
    act(() => socket.emit("disconnect"));
    await tick();
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => socket.emit("connect"));
    await tick(FALLBACK_REFRESH_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("skips a minute while the tab is hidden or the device is offline, and catches up when it is back", async () => {
    const refresh = vi.fn(async () => {});
    renderHook(() => useFallbackRefresh(fakeSocket(false), refresh));
    visibility = "hidden";
    await tick();
    expect(refresh).not.toHaveBeenCalled();
    visibility = "visible";
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(refresh).toHaveBeenCalledTimes(1);
    online = false;
    await tick();
    expect(refresh).toHaveBeenCalledTimes(1);
    online = true;
    act(() => window.dispatchEvent(new Event("online")));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("stays quiet when a refresh fails and tries again the next minute", async () => {
    const refresh = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    renderHook(() => useFallbackRefresh(fakeSocket(false), refresh));
    await tick();
    await tick();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("stops when switched off and when the screen goes away", async () => {
    const refresh = vi.fn(async () => {});
    const socket = fakeSocket(false);
    const view = renderHook(({ enabled }) => useFallbackRefresh(socket, refresh, { enabled }), { initialProps: { enabled: false } });
    await tick(FALLBACK_REFRESH_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
    view.rerender({ enabled: true });
    await tick();
    expect(refresh).toHaveBeenCalledTimes(1);
    view.unmount();
    await tick(FALLBACK_REFRESH_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("always uses the newest refresh function", async () => {
    const first = vi.fn(async () => {});
    const second = vi.fn(async () => {});
    const socket = fakeSocket(false);
    const view = renderHook(({ fn }) => useFallbackRefresh(socket, fn), { initialProps: { fn: first } });
    view.rerender({ fn: second });
    await tick();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("sameItems", () => {
  it("is true only when ids, order and the changing field match", () => {
    expect(sameItems([{ id: 1, status: "a" }], [{ id: 1, status: "a" }])).toBe(true);
    expect(sameItems([{ id: 1, status: "a" }], [{ id: 1, status: "b" }])).toBe(false);
    expect(sameItems([{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 1 }])).toBe(false);
    expect(sameItems([{ id: 1 }], [{ id: 1 }, { id: 2 }])).toBe(false);
    expect(sameItems(null, [])).toBe(false);
  });
});
