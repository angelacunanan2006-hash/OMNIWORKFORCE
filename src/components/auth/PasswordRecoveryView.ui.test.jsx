import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PasswordRecoveryView from "./PasswordRecoveryView";
import { mockFetch } from "../../test/helpers";

afterEach(() => vi.unstubAllGlobals());

async function submitEmail() {
  render(<PasswordRecoveryView onBack={() => {}} />);
  await userEvent.type(screen.getByLabelText("Email"), "someone@omniworkforce.ph");
  await userEvent.click(screen.getByRole("button", { name: "Send Reset Link" }));
}

describe("password recovery", () => {
  it("when the server cannot send email, it says so and does not claim a link is on its way", async () => {
    mockFetch(() => ({
      status: 503,
      body: { code: "mail-not-configured", error: "Password reset by email is not available on this system yet. Please ask an Admin Office account to set a new password for you." },
    }));
    await submitEmail();
    expect((await screen.findByRole("alert")).textContent).toContain("ask an Admin Office account");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("when email works, it shows the neutral message", async () => {
    mockFetch(() => ({ message: "If an account exists for that email, a password reset link will be sent shortly." }));
    await submitEmail();
    expect((await screen.findByRole("status")).textContent).toContain("If an account exists");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
