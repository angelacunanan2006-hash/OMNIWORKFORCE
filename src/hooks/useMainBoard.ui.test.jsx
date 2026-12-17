import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import useMainBoard from "./useMainBoard";
import { FALLBACK_REFRESH_MS } from "./useFallbackRefresh";

const AUTH = { Authorization: "Bearer t" };
const post = (id, body) => ({ id, author_email: "hr@omniworkforce.ph", author_role: "Recruiters / HR", body, created_at: "2026-12-10T01:00:00Z", reactions: {}, attachments: [] });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function stubPosts(pages) {
  const urls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      urls.push(String(url));
      const offset = Number(new URL(String(url), "http://x").searchParams.get("offset") || 0);
      const list = pages.rows.slice(offset, offset + pages.size);
      return { ok: true, status: 200, headers: { get: (name) => (name === "X-Total-Count" ? String(pages.rows.length) : null) }, json: async () => list };
    })
  );
  return urls;
}

describe("Main Board: older posts", () => {
  it("knows how many posts exist and adds the next page under the ones on screen", async () => {
    const pages = { size: 2, rows: [post(5, "five"), post(4, "four"), post(3, "three"), post(2, "two"), post(1, "one")] };
    const urls = stubPosts(pages);
    const { result } = renderHook(() => useMainBoard("t", AUTH, null, () => {}));
    await waitFor(() => expect(result.current.posts.map((p) => p.id)).toEqual(["5", "4"]));
    expect(result.current.postsTotal).toBe(5);

    await act(async () => {
      await result.current.loadOlderPosts();
    });
    expect(urls.at(-1)).toContain("/posts?offset=2");
    expect(result.current.posts.map((p) => p.id)).toEqual(["5", "4", "3", "2"]);
    expect(result.current.postsTotal).toBe(5);
  });

  it("keeps the older posts already loaded when the feed refreshes with a new post", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const pages = { size: 2, rows: [post(5, "five"), post(4, "four"), post(3, "three"), post(2, "two")] };
    stubPosts(pages);
    const offline = { connected: false, on: () => {}, off: () => {} };
    const { result } = renderHook(() => useMainBoard("t", AUTH, offline, () => {}));
    // (waitFor polls with setInterval, which this test has faked, so let the first load finish by hand.)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.posts).toHaveLength(2);
    await act(async () => {
      await result.current.loadOlderPosts();
    });
    expect(result.current.posts.map((p) => p.id)).toEqual(["5", "4", "3", "2"]);

    pages.rows = [post(6, "six"), ...pages.rows];
    await act(async () => {
      vi.advanceTimersByTime(FALLBACK_REFRESH_MS);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.posts.map((p) => p.id)).toEqual(["6", "5", "4", "3", "2"]);
    expect(result.current.postsTotal).toBe(5);
  });
});
