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
    sees: ["Recruitment Dashboard", "My Tasks", "Own Payslip", "Team Messenger"],
    hidden: ["Team Tasks", "Security Audit Log", "Users & Profiles Directory"],
  },
  {
    role: ROLES.PAYROLL,
    sees: ["Payroll Officers Dashboard", "ATS & Payroll Sync", "My Tasks", "Team Messenger"],
    hidden: ["Team Tasks", "Own Payslip", "Security Audit Log", "Users & Profiles Directory"],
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

describe("Sidebar account box and the three-lines menu button", () => {
  it("shows the workspace, the signed-in email and a log-out button", async () => {
    const onLogout = vi.fn();
    render(
      <Sidebar role={ROLES.ADMIN} activeNav="main-dash" switchNavTab={() => {}} email="admin@omniworkforce.ph" onLogout={onLogout} />
    );
    expect(screen.getByText("Workspace")).toBeTruthy();
    expect(screen.getByText("admin@omniworkforce.ph")).toBeTruthy();
    // The workspace is a plain label: nobody can switch to another role from here.
    expect(screen.queryByRole("combobox")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Log out of this account" }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("is a narrow icon strip when folded, and a drawer that closes after a pick on a phone", async () => {
    const onCloseDrawer = vi.fn();
    const switchNavTab = vi.fn();
    const { container, rerender } = render(
      <Sidebar role={ROLES.EMPLOYEE} activeNav="main-dash" switchNavTab={switchNavTab} expanded={false} />
    );
    expect(container.querySelector(".sidebar").classList.contains("is-rail")).toBe(true);
    expect(container.querySelector(".sidebar-backdrop")).toBeNull();
    // folded, every item still has its name for screen readers
    expect(screen.getByRole("button", { name: "My Tasks" })).toBeTruthy();

    rerender(
      <Sidebar role={ROLES.EMPLOYEE} activeNav="main-dash" switchNavTab={switchNavTab} expanded isPhone onCloseDrawer={onCloseDrawer} />
    );
    expect(container.querySelector(".sidebar").classList.contains("is-drawer")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "My Tasks" }));
    expect(switchNavTab).toHaveBeenCalledWith("employee-tasks");
    expect(onCloseDrawer).toHaveBeenCalled();

    onCloseDrawer.mockClear();
    await userEvent.click(container.querySelector(".sidebar-backdrop"));
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
  });
});
