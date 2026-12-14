import { describe, expect, it } from "vitest";
import { ALL_ROLES, ROLES } from "../../constants/roles";
import { getQuickActionsForRole, getStarterActionsForRole, getWelcomeTopics } from "./aiAgentCatalog";

describe("welcome screen starters", () => {
  it("gives every role four cards, and only actions that role may use", () => {
    for (const role of ALL_ROLES) {
      const starters = getStarterActionsForRole(role);
      const allowed = new Set(getQuickActionsForRole(role).map((a) => a.id));
      expect(starters).toHaveLength(4);
      expect(new Set(starters.map((a) => a.id)).size).toBe(4);
      for (const action of starters) expect(allowed.has(action.id)).toBe(true);
    }
  });

  it("an employee sees payslip, board, mail and support, not hiring items", () => {
    const titles = getStarterActionsForRole(ROLES.EMPLOYEE).map((a) => a.title);
    expect(titles[0]).toBe("My Latest Payslip");
    expect(titles).not.toContain("Active Job Postings");
    expect(titles).not.toContain("ATS Candidate Pipeline");
  });

  it("the welcome sentence only mentions hiring for the roles that do hiring", () => {
    expect(getWelcomeTopics(ROLES.EMPLOYEE)).not.toMatch(/hiring|pipeline/);
    expect(getWelcomeTopics(ROLES.PAYROLL)).not.toMatch(/hiring|pipeline/);
    expect(getWelcomeTopics(ROLES.RECRUITERS_HR)).toMatch(/hiring/);
  });
});
