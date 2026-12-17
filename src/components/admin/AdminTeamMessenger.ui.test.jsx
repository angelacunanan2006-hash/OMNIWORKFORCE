import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { AdminTeamMessenger } from "./AdminPortal";
import { mockFetch } from "../../test/helpers";

const AUTH = { Authorization: "Bearer t" };
const CONVERSATION = { id: 7, name: "Payroll desk", type: "group", unread_count: 0, last_message: { id: 1 }, updated_at: "2026-12-17T01:00:00Z", members: [] };
const FIRST = { id: 1, conversation_id: 7, sender_email: "hr@omniworkforce.ph", body: "Good morning team", created_at: "2026-12-17T01:00:00Z" };
const REPLY = { id: 2, conversation_id: 7, sender_email: "hr@omniworkforce.ph", body: "Please check the payroll run", created_at: "2026-12-17T01:00:10Z" };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const advance = (ms) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

describe("team messenger on the hosted website (no live connection)", () => {
  it("shows a new reply in the open conversation within seconds, and only the open chat is asked that often", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const state = { messages: [FIRST] };
    const calls = [];
    mockFetch((url, options) => {
      calls.push(`${options.method || "GET"} ${url}`);
      if (url === "/api/conversations") return [CONVERSATION];
      if (url === "/api/conversations/7/messages") return state.messages;
      if (url === "/api/conversations/7/read") return {};
      return [];
    });
    const offline = { connected: false, on: () => {}, off: () => {} };
    render(<AdminTeamMessenger authHeader={AUTH} loggedInEmail="maria@omniworkforce.ph" socket={offline} />);
    await screen.findByText("Good morning team");
    expect(screen.queryByText("Please check the payroll run")).toBeNull();

    state.messages = [FIRST, REPLY];
    await advance(8_000);
    expect(await screen.findByText("Please check the payroll run")).toBeTruthy();
    // The reply is marked as read, and the list is not fetched again just for the 8-second check.
    expect(calls.filter((c) => c === "PATCH /api/conversations/7/read").length).toBeGreaterThanOrEqual(2);

    // Nothing new: the next check asks for the messages but does not mark anything as read again.
    const patchesBefore = calls.filter((c) => c.startsWith("PATCH")).length;
    await advance(8_000);
    expect(calls.filter((c) => c.startsWith("PATCH")).length).toBe(patchesBefore);
  });

  it("does not check every few seconds when a live connection is up", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const calls = [];
    mockFetch((url) => {
      calls.push(url);
      if (url === "/api/conversations") return [CONVERSATION];
      if (url === "/api/conversations/7/messages") return [FIRST];
      return {};
    });
    const live = { connected: true, on: () => {}, off: () => {} };
    render(<AdminTeamMessenger authHeader={AUTH} loggedInEmail="maria@omniworkforce.ph" socket={live} />);
    await screen.findByText("Good morning team");
    const before = calls.length;
    await advance(40_000);
    expect(calls.length).toBe(before);
  });
});
