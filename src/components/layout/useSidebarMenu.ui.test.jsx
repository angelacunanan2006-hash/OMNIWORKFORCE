import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useSidebarMenu from "./useSidebarMenu";

// A stand-in for window.matchMedia whose answer the test can change.
function fakeScreen(initialPhone) {
  let phone = initialPhone;
  const listeners = new Set();
  window.matchMedia = vi.fn(() => ({
    get matches() {
      return phone;
    },
    addEventListener: (_type, fn) => listeners.add(fn),
    removeEventListener: (_type, fn) => listeners.delete(fn),
  }));
  return (next) => {
    phone = next;
    listeners.forEach((fn) => fn({ matches: next }));
  };
}

describe("useSidebarMenu", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = original;
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  it("starts wide on a computer and folds when the button is pressed", () => {
    fakeScreen(false);
    const { result } = renderHook(() => useSidebarMenu());
    expect(result.current.isPhone).toBe(false);
    expect(result.current.expanded).toBe(true);
    act(() => result.current.toggle());
    expect(result.current.expanded).toBe(false);
    // closeDrawer only acts on a phone
    act(() => result.current.toggle());
    act(() => result.current.closeDrawer());
    expect(result.current.expanded).toBe(true);
  });

  it("starts folded on a phone, opens as a drawer, and Escape closes it", () => {
    fakeScreen(true);
    const { result } = renderHook(() => useSidebarMenu());
    expect(result.current.isPhone).toBe(true);
    expect(result.current.expanded).toBe(false);
    act(() => result.current.toggle());
    expect(result.current.expanded).toBe(true);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(result.current.expanded).toBe(false);
  });

  it("goes back to the normal menu for the new screen size when the window is resized", () => {
    const resize = fakeScreen(false);
    const { result } = renderHook(() => useSidebarMenu());
    act(() => resize(true));
    expect(result.current.isPhone).toBe(true);
    expect(result.current.expanded).toBe(false);
    act(() => resize(false));
    expect(result.current.expanded).toBe(true);
  });

  it("still works where the browser cannot measure the screen", () => {
    delete window.matchMedia;
    const { result } = renderHook(() => useSidebarMenu());
    expect(result.current.isPhone).toBe(false);
    expect(result.current.expanded).toBe(true);
  });
});
