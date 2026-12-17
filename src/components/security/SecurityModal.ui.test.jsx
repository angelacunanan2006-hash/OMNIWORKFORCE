import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SecurityModal from "./SecurityModal";
import { mockFetch } from "../../test/helpers";

const STATUS = { enabled: true, required: true, available: true, recoveryCodesRemaining: 8 };
const AUTH = { Authorization: "Bearer t" };

const SESSIONS = {
  sessions: [
    { id: "me-1", device: "Chrome on Android", ip: "203.0.113.5", signedInAt: "2026-12-17T08:00:00.000Z", expiresAt: "2026-12-17T16:00:00.000Z", current: true },
    { id: "other-2", device: "Edge on Windows", ip: "198.51.100.7", signedInAt: "2026-12-16T08:00:00.000Z", expiresAt: "2026-12-17T10:00:00.000Z", current: false },
  ],
};

afterEach(() => vi.unstubAllGlobals());

async function open(props = {}) {
  const onSignedOutEverywhere = vi.fn();
  const showToast = vi.fn();
  render(
    <SecurityModal authHeader={AUTH} account="maria@omniworkforce.ph" onClose={() => {}} showToast={showToast} onSignedOutEverywhere={onSignedOutEverywhere} {...props} />
  );
  await screen.findByText("Two-step sign-in: ON");
  return { onSignedOutEverywhere, showToast };
}

describe("My security: sign out of all devices", () => {
  it("asks first, then ends every sign-in and signs this screen out", async () => {
    const calls = [];
    mockFetch((url, options) => {
      calls.push({ url, method: options.method || "GET" });
      if (url.endsWith("/me/sessions")) return SESSIONS;
      return url.endsWith("/sign-out-everywhere") ? { ok: true } : STATUS;
    });
    const { onSignedOutEverywhere, showToast } = await open();

    await userEvent.click(screen.getByRole("button", { name: "Sign out of all devices" }));
    // Nothing has been sent yet: the person must confirm.
    expect(calls.some((c) => c.url.endsWith("/sign-out-everywhere"))).toBe(false);
    expect(onSignedOutEverywhere).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Yes, sign out everywhere" }));
    await waitFor(() => expect(onSignedOutEverywhere).toHaveBeenCalledTimes(1));
    expect(calls.filter((c) => c.url.endsWith("/sign-out-everywhere"))).toEqual([{ url: "/api/users/me/sign-out-everywhere", method: "POST" }]);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("signed out on every device"));
  });

  it("Cancel goes back without sending anything", async () => {
    const fake = mockFetch((url) => (url.endsWith("/me/sessions") ? SESSIONS : STATUS));
    const { onSignedOutEverywhere } = await open();
    await userEvent.click(screen.getByRole("button", { name: "Sign out of all devices" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Sign out of all devices" })).toBeTruthy();
    expect(fake.mock.calls.some(([url]) => String(url).endsWith("/sign-out-everywhere"))).toBe(false);
    expect(onSignedOutEverywhere).not.toHaveBeenCalled();
  });

  it("shows a plain message when it fails and stays signed in", async () => {
    mockFetch((url) => {
      if (url.endsWith("/me/sessions")) return SESSIONS;
      return url.endsWith("/sign-out-everywhere") ? { status: 500, body: { error: "Something went wrong on our side. Please try again in a moment." } } : STATUS;
    });
    const { onSignedOutEverywhere } = await open();
    await userEvent.click(screen.getByRole("button", { name: "Sign out of all devices" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, sign out everywhere" }));
    const alert = await screen.findByText(/Something went wrong on our side/);
    expect(alert.textContent).not.toMatch(/TypeError|undefined|fetch/i);
    expect(onSignedOutEverywhere).not.toHaveBeenCalled();
    // The person can try again.
    expect(screen.getByRole("button", { name: "Yes, sign out everywhere" }).disabled).toBe(false);
  });
});

describe("My security: where you are signed in", () => {
  it("lists each sign-in, marks this device, and offers Sign out only for the others", async () => {
    mockFetch((url) => (url.endsWith("/me/sessions") ? SESSIONS : STATUS));
    await open();
    expect(await screen.findByText("Chrome on Android")).toBeTruthy();
    expect(screen.getByText("Edge on Windows")).toBeTruthy();
    expect(screen.getByText("This device")).toBeTruthy();
    expect(screen.getByText(/address 198\.51\.100\.7/)).toBeTruthy();
    // Only the other device has a button: ending this one is done with Log out or "Sign out of all devices".
    expect(screen.getAllByRole("button", { name: "Sign out this device" })).toHaveLength(1);
  });

  it("signs one other device out, then shows the refreshed list", async () => {
    const calls = [];
    let ended = false;
    mockFetch((url, options) => {
      calls.push({ url, method: options.method || "GET" });
      if (url.endsWith("/me/sessions/other-2")) {
        ended = true;
        return { ok: true };
      }
      if (url.endsWith("/me/sessions")) return ended ? { sessions: [SESSIONS.sessions[0]] } : SESSIONS;
      return STATUS;
    });
    const { showToast, onSignedOutEverywhere } = await open();
    await screen.findByText("Edge on Windows");
    await userEvent.click(screen.getByRole("button", { name: "Sign out this device" }));
    await waitFor(() => expect(screen.queryByText("Edge on Windows")).toBeNull());
    expect(calls).toContainEqual({ url: "/api/users/me/sessions/other-2", method: "DELETE" });
    expect(showToast).toHaveBeenCalledWith("That device is signed out.");
    expect(screen.getByText("Chrome on Android")).toBeTruthy();
    expect(onSignedOutEverywhere).not.toHaveBeenCalled();
  });

  it("shows a plain message when the list or a sign-out fails, and the person can try again", async () => {
    let failEnd = true;
    mockFetch((url, options) => {
      if (url.endsWith("/me/sessions/other-2")) {
        if (failEnd) return { status: 500, body: { error: "Something went wrong on our side. Please try again in a moment." } };
        return { ok: true };
      }
      if (url.endsWith("/me/sessions")) return SESSIONS;
      return STATUS;
    });
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "Sign out this device" }));
    const alert = await screen.findByText(/Something went wrong on our side/);
    expect(alert.textContent).not.toMatch(/TypeError|undefined|fetch/i);
    expect(screen.getByText("Edge on Windows")).toBeTruthy();
    failEnd = false;
    expect(screen.getByRole("button", { name: "Sign out this device" }).disabled).toBe(false);
  });

  it("explains that an older sign-in is not listed instead of showing an empty box", async () => {
    mockFetch((url) => (url.endsWith("/me/sessions") ? { sessions: [] } : STATUS));
    await open();
    expect(await screen.findByText(/started before this list existed/)).toBeTruthy();
  });

  it("a failed list load shows a plain message, not a crash", async () => {
    mockFetch((url) => (url.endsWith("/me/sessions") ? { status: 500, body: { error: "Something went wrong on our side. Please try again in a moment." } } : STATUS));
    await open();
    expect(await screen.findByText(/Something went wrong on our side/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out of all devices" })).toBeTruthy();
  });
});
