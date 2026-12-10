import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PersonalDataPanel from "./PersonalDataPanel";
import { mockFetch } from "../../test/helpers";

const PREVIEW = {
  status: "preview",
  counts: { accounts: 1, applications: 1, payroll_records: 1, payslips: 2, messenger_messages: 0, support_tickets: 0, support_messages: 0, notifications: 0 },
  kept: ["Payroll amounts, payslip totals and employee codes (financial records kept for the legal retention period)", "Audit log entries (append-only by design; they keep the account's old email and IP address)"],
};

afterEach(() => vi.unstubAllGlobals());

async function open(initialEmail = "maria@omniworkforce.ph") {
  const onErased = vi.fn();
  render(<PersonalDataPanel authHeader={{ Authorization: "Bearer t" }} showToast={() => {}} initialEmail={initialEmail} onErased={onErased} />);
  await userEvent.click(screen.getByText("Personal data requests"));
  return onErased;
}

describe("personal data requests", () => {
  it("erase shows what changes and what is kept, and needs the email typed again", async () => {
    const calls = [];
    mockFetch((url, options) => {
      const body = JSON.parse(options.body);
      calls.push({ url, body });
      return body.confirm ? { status: "erased", counts: PREVIEW.counts, kept: PREVIEW.kept } : PREVIEW;
    });
    const onErased = await open();
    await userEvent.click(screen.getByRole("button", { name: "Check what an erase would do" }));
    const region = await screen.findByRole("region", { name: "What erasing would change" });
    expect(region.textContent).toContain("2 payslips (name only)");
    expect(region.textContent).toContain("Audit log entries");
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ email: "maria@omniworkforce.ph" });

    const eraseButton = screen.getByRole("button", { name: "Erase now" });
    expect(eraseButton.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText("Type their email again to confirm"), "wrong@omniworkforce.ph");
    expect(eraseButton.disabled).toBe(true);
    await userEvent.clear(screen.getByLabelText("Type their email again to confirm"));
    await userEvent.type(screen.getByLabelText("Type their email again to confirm"), "MARIA@omniworkforce.ph");
    expect(eraseButton.disabled).toBe(false);
    await userEvent.click(eraseButton);

    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Erased."));
    expect(calls[1].body).toEqual({ email: "maria@omniworkforce.ph", confirm: true, confirmEmail: "MARIA@omniworkforce.ph" });
    expect(onErased).toHaveBeenCalled();
  });

  it("shows the server's reason when an erase is refused", async () => {
    mockFetch(() => ({ status: 409, body: { error: "You cannot erase your own account. Ask another Admin Office account." } }));
    await open("admin@omniworkforce.ph");
    await userEvent.click(screen.getByRole("button", { name: "Check what an erase would do" }));
    expect((await screen.findByRole("alert")).textContent).toContain("cannot erase your own account");
    expect(screen.queryByRole("button", { name: "Erase now" })).toBeNull();
  });

  it("downloading asks the server by email in the request body, not in the address", async () => {
    const urls = [];
    mockFetch((url, options) => {
      urls.push({ url, body: options.body });
      return { format: "omniworkforce-personal-data", accounts: [] };
    });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test", revokeObjectURL: () => {} }));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Download their data" }));
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0].url).toBe("/api/privacy/export");
    expect(urls[0].url.includes("maria")).toBe(false);
    expect(JSON.parse(urls[0].body)).toEqual({ email: "maria@omniworkforce.ph" });
  });
});
