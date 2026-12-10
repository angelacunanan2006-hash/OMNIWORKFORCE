import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Sidebar from "./Sidebar";
import { ROLES } from "../../constants/roles";

const EVERYONE = ["Main Board Feed", "Department Email", "Data & AI Analytics", "AI Agent", "Human Agent"];

// What each role must (and must not) see in the menu. This mirrors the role table in the README.
const MENU = [
  {
    role: ROLES.ADMIN,
    sees: ["Recruitment Dashboard", "Users & Profiles Directory", "Payroll Officers Dashboard", "Team Tasks", "Security Audit Log", "Team Messenger"],
    hidden: ["My Tasks", "Own Payslip", "Own Payslip Details"],
  },
  {
    role: ROLES.RECRUITERS_HR,
    sees: ["Recruitment Dashboard", "Users & Profiles Directory", "Team Tasks", "Own Payslip", "Team Messenger"],
    hidden: ["Security Audit Log", "My Tasks", "Payroll Officers Dashboard", "ATS & Payroll Sync"],
  },
  {
    role: ROLES.RECRUITMENT,
    sees: ["Recruitment Dashboard", "Own Payslip", "Team Messenger"],
    hidden: ["Team Tasks", "My Tasks", "Security Audit Log", "Users & Profiles Directory"],
  },
  {
    role: ROLES.PAYROLL,
    sees: ["Payroll Officers Dashboard", "ATS & Payroll Sync", "Team Messenger"],
    hidden: ["Team Tasks", "My Tasks", "Own Payslip", "Security Audit Log", "Users & Profiles Directory"],
  },
  {
    role: ROLES.EMPLOYEE,
    sees: ["Agent/Employee Dashboard", "My Tasks", "Own Payslip Details", "Team Messenger"],
    hidden: ["Team Tasks", "Security Audit Log", "Users & Profiles Directory", "ATS & Payroll Sync"],
  },
];

describe("Sidebar menu by role", () => {
  for (const { role, sees, hidden } of MENU) {
    it(`${role} sees only its own menu`, () => {
      render(<Sidebar role={role} activeNav="main-dash" switchNavTab={() => {}} />);
      for (const label of [...EVERYONE, ...sees]) {
        expect(screen.getByRole("button", { name: label }), `${role} should see ${label}`).toBeTruthy();
      }
      for (const label of hidden) {
        expect(screen.queryByRole("button", { name: label }), `${role} must not see ${label}`).toBeNull();
      }
    });
  }

  it("marks the open page for screen readers and reports clicks", async () => {
    const switchNavTab = vi.fn();
    render(<Sidebar role={ROLES.EMPLOYEE} activeNav="employee-tasks" switchNavTab={switchNavTab} />);
    expect(screen.getByRole("button", { name: "My Tasks" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("button", { name: "Main Board Feed" }).getAttribute("aria-current")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Department Email" }));
    expect(switchNavTab).toHaveBeenCalledWith("messages");
  });
});
