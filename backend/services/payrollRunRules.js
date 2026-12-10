/**
 * Who may move a payroll run to its next step. One rule file, used by the normal API and by the
 * AI assistant, so the two can never disagree again.
 *
 *   Draft    -> Reviewed : Payroll Officers or Admin Office
 *   Reviewed -> Approved : Admin Office only, and NOT the account that reviewed the run
 *   Approved -> Paid     : Admin Office only
 *
 * The second rule is the "four eyes" rule: one person cannot review and then approve their own
 * work. The run keeps the id of who did each step (reviewed_by, approved_by, paid_by).
 */
import { ROLES } from "../constants/roles.js";

export const NEXT_STATUS = {
  Draft: "Reviewed",
  Reviewed: "Approved",
  Approved: "Paid",
};

const ROLES_FOR_STEP = {
  Reviewed: [ROLES.ADMIN, ROLES.PAYROLL],
  Approved: [ROLES.ADMIN],
  Paid: [ROLES.ADMIN],
};

const ROLE_MESSAGE = {
  Reviewed: "Only Admin Office and Payroll Officers can review a payroll run.",
  Approved: "Only Admin Office can approve a payroll run.",
  Paid: "Only Admin Office can mark a payroll run as paid.",
};

export const SAME_PERSON_MESSAGE =
  "The account that reviewed this run cannot also approve it. Ask a different Admin Office account to approve it.";

/**
 * run:        { status, reviewed_by }
 * nextStatus: the step being asked for
 * user:       { id, role }
 * Returns { allowed: true } or { allowed: false, code: "role" | "same-person", message }.
 */
export function checkPayrollStep({ run, nextStatus, user }) {
  const roles = ROLES_FOR_STEP[nextStatus];
  if (!roles || !user || !roles.includes(user.role)) {
    return { allowed: false, code: "role", message: ROLE_MESSAGE[nextStatus] || "You cannot make this change." };
  }
  if (
    nextStatus === "Approved" &&
    run?.reviewed_by != null &&
    String(run.reviewed_by) === String(user.id)
  ) {
    return { allowed: false, code: "same-person", message: SAME_PERSON_MESSAGE };
  }
  return { allowed: true };
}

/** What the screen shows for the signed-in person: the next step and whether they may do it. */
export function describeNextStep(run, user) {
  const nextStatus = NEXT_STATUS[run?.status];
  if (!nextStatus) return null;
  const verdict = checkPayrollStep({ run, nextStatus, user });
  return verdict.allowed
    ? { status: nextStatus, allowed: true }
    : { status: nextStatus, allowed: false, reason: verdict.message };
}
