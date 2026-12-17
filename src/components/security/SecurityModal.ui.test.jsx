import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SecurityModal from "./SecurityModal";
import { mockFetch } from "../../test/helpers";

const STATUS = { enabled: true, required: true, available: true, recoveryCodesRemaining: 8 };
const AUTH = { Authorization: "Bearer t" };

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
    const fake = mockFetch(() => STATUS);
    const { onSignedOutEverywhere } = await open();
    await userEvent.click(screen.getByRole("button", { name: "Sign out of all devices" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Sign out of all devices" })).toBeTruthy();
    expect(fake.mock.calls.some(([url]) => String(url).endsWith("/sign-out-everywhere"))).toBe(false);
    expect(onSignedOutEverywhere).not.toHaveBeenCalled();
  });

  it("shows a plain message when it fails and stays signed in", async () => {
    mockFetch((url) => (url.endsWith("/sign-out-everywhere") ? { status: 500, body: { error: "Something went wrong on our side. Please try again in a moment." } } : STATUS));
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
