import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PayrollWorkspace from "./PayrollWorkspace";
import { mockFetch } from "../../test/helpers";

const AUTH = { Authorization: "Bearer test-token" };

const RUN_LIST = [
  {
    id: 7,
    period_start: "2027-01-01",
    period_end: "2027-01-15",
    payout_date: "2027-01-20",
    status: "Reviewed",
    employee_count: 1,
    total_net_pay: "15000.00",
  },
];

function runDetail(nextStep) {
  return {
    ...RUN_LIST[0],
    reviewed_by: 3,
    next_step: nextStep,
    payslips: [
      {
        id: 70,
        employee_name: "Maria Santos",
        employee_code: "E-001",
        basic_pay: "15000.00",
        earnings: [],
        deductions: [],
        gross_pay: "15000.00",
        total_deductions: "0.00",
        net_pay: "15000.00",
      },
    ],
  };
}

function setup(nextStep) {
  mockFetch((url) => (url.endsWith("/payroll-runs/7") ? runDetail(nextStep) : RUN_LIST));
  render(<PayrollWorkspace authHeader={AUTH} showToast={vi.fn()} />);
}

describe("payroll run next step", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("tells a Payroll Officer why they cannot approve, and offers no button", async () => {
    setup({ status: "Approved", allowed: false, reason: "Only Admin Office can approve a payroll run." });
    await userEvent.click(await screen.findByRole("button", { name: /Payout/i }));
    expect((await screen.findByRole("note")).textContent).toMatch(/Next step: Approved\. Only Admin Office can approve a payroll run\./);
    expect(screen.queryByRole("button", { name: /Mark Approved/i })).toBeNull();
  });

  it("shows the reviewer why a different account must approve", async () => {
    setup({
      status: "Approved",
      allowed: false,
      reason: "The account that reviewed this run cannot also approve it. Ask a different Admin Office account to approve it.",
    });
    await userEvent.click(await screen.findByRole("button", { name: /Payout/i }));
    expect((await screen.findByRole("note")).textContent).toMatch(/cannot also approve it/);
    expect(screen.queryByRole("button", { name: /Mark Approved/i })).toBeNull();
  });

  it("shows the Mark Approved button when this account may approve", async () => {
    setup({ status: "Approved", allowed: true });
    await userEvent.click(await screen.findByRole("button", { name: /Payout/i }));
    expect((await screen.findByRole("button", { name: /Mark Approved/i })).disabled).toBe(false);
    expect(screen.queryByRole("note")).toBeNull();
  });
});
