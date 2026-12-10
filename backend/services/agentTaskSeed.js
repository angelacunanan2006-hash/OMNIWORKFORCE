// Sample work for each of the five demo accounts, drawn from what each department of a BPO company
// really does:
//   Agent/Employee   take the customer queue, call back members, act on QA coaching, finish
//                    compliance training, keep CRM notes clean, confirm the schedule
//   Recruitment      screen applicants, schedule interviews, run assessments, send offers,
//                    collect pre-employment requirements, run the Day-1 orientation batch
//   Payroll Officers validate time records and night differential, approve overtime, compute SSS /
//                    PhilHealth / Pag-IBIG / tax, release payslips, file remittances
//   Recruiters & HR  attrition and absenteeism, leave requests, onboarding, training follow-up,
//                    overdue-task chasing, benefits enrolment
//   Admin Office     security audit log, headcount plan, client service-level review, access review,
//                    backup check, payroll sign-off
//
// Safe to call on every start: it adds only the tasks a demo account does not already have (matched
// by title), and only for the seeded demo accounts, so it never touches a real company's data.
import { ROLES } from "../constants/roles.js";
import { TASK_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES } from "./agentTaskRules.js";

// [title, details, category, priority, status, due in hours from now (negative = already late)]
export const DEMO_AGENT_TASKS = [
  [
    "Start-of-shift huddle and account bulletin",
    "Attend the team huddle and read today's account bulletin: promo changes, known system issues and call-handling reminders.",
    "Training & Compliance", "Low", "Done", -6,
  ],
  [
    "Clear the inbound HMO benefits queue",
    "Take inbound calls for the US healthcare account. Verify the caller (member ID, date of birth) before sharing any benefit details and keep average handle time under 6 minutes.",
    "Customer Queue", "High", "In Progress", 4,
  ],
  [
    "Call back 5 members with open escalated claims",
    "Call each member on your callback list, explain the claim status in plain words and log the outcome (resolved, pending, escalated) in the CRM before your shift ends.",
    "Customer Queue", "Urgent", "To Do", 2,
  ],
  [
    "Fix CRM notes on yesterday's unresolved tickets",
    "Open each ticket from yesterday that is still unresolved. Add a clear note and the correct disposition code so the next agent can pick it up without calling the customer again.",
    "Back-office", "Normal", "To Do", -3,
  ],
  [
    "Review your 3 QA-scored calls and sign the coaching form",
    "Listen to the three calls your QA analyst scored this week. Note one thing you did well and one thing to improve, then acknowledge the coaching feedback.",
    "Quality & Coaching", "Normal", "To Do", 24,
  ],
  [
    "Finish the HIPAA and PCI-DSS data-privacy refresher",
    "Complete the online refresher and pass the quiz (80% or higher). Required every quarter for anyone who handles health or payment information.",
    "Training & Compliance", "High", "To Do", 48,
  ],
  [
    "Confirm next week's shift schedule and rest days",
    "Check your schedule for next week, confirm your shift start times and rest days, and report any conflict to your team lead.",
    "Scheduling", "Normal", "To Do", 30,
  ],
  [
    "Submit your weekly self-assessment",
    "Compare your CSAT, average handle time and schedule adherence with your targets and add a short note on how you will improve next week.",
    "Quality & Coaching", "Low", "To Do", 72,
  ],
];


const RECRUITMENT_TASKS = [
  [
    "Screen 25 new applicants for the US healthcare voice account",
    "Check each application against the account requirements (English level, night-shift availability, 6 months of customer-service experience) and move the good ones to the phone-screen stage.",
    "Recruitment & Hiring", "High", "In Progress", 5,
  ],
  [
    "Schedule final interviews for the 6 shortlisted candidates",
    "Agree times with the account manager and each candidate, send the interview invites, and confirm everyone has the link and the ID they need to bring.",
    "Recruitment & Hiring", "Normal", "To Do", 20,
  ],
  [
    "Run the typing and English assessment for Monday's batch",
    "Book the assessment room, prepare the test links, and score the results the same day so HR can decide who moves forward.",
    "Recruitment & Hiring", "High", "To Do", 30,
  ],
  [
    "Send job offers and collect pre-employment requirements",
    "Send offers to this week's passed candidates and collect their NBI clearance, SSS, TIN, PhilHealth and Pag-IBIG numbers before the contract signing.",
    "Recruitment & Hiring", "Urgent", "To Do", 3,
  ],
  [
    "Post the 3 open agent roles on the job boards",
    "Refresh the job posts for the voice and chat accounts, check the salary range and shift details are correct, and close any post that is already filled.",
    "Recruitment & Hiring", "Low", "To Do", 48,
  ],
  [
    "Coordinate the Day-1 orientation batch with the training team",
    "Confirm the head count for next Monday's batch, the trainer, the room and the equipment, and send the hires their start-day instructions.",
    "Scheduling", "Normal", "To Do", 60,
  ],
  [
    "Update the hiring tracker and report head count against target",
    "Update every candidate's stage in the tracker and send HR the weekly numbers: applicants, interviews, offers, hires and how far each account is from its target.",
    "Back-office", "Normal", "Done", -8,
  ],
];

const PAYROLL_TASKS = [
  [
    "Validate time records and night differential for the 15th cut-off",
    "Compare the attendance export with approved schedules. Check late, absent and night-shift hours so the 10% night differential is computed on the right hours.",
    "Payroll & Benefits", "Urgent", "In Progress", 6,
  ],
  [
    "Process overtime and holiday-pay approvals from the team leads",
    "Collect the approved overtime and holiday-work forms, reject any without a team lead signature, and add the valid ones to this cut-off.",
    "Payroll & Benefits", "High", "To Do", 10,
  ],
  [
    "Compute SSS, PhilHealth, Pag-IBIG and withholding tax",
    "Apply the current contribution tables to every employee's pay, check the totals against last cut-off for unusual jumps, and fix anything that looks wrong.",
    "Payroll & Benefits", "High", "To Do", 14,
  ],
  [
    "Release payslips and send the bank file before payout day",
    "Finish the payroll run, get it approved, upload the bank file, and release the payslips so everyone can download theirs on payout day.",
    "Payroll & Benefits", "Urgent", "To Do", 28,
  ],
  [
    "Resolve payroll disputes from agents",
    "Answer the open pay questions (missing overtime, wrong deductions, late flags). Correct what is wrong in the next run and explain clearly what cannot be changed.",
    "Back-office", "Normal", "To Do", 12,
  ],
  [
    "File this month's SSS, PhilHealth and Pag-IBIG remittances",
    "Prepare the remittance files and pay them before the deadline so no employee loses benefits and the company avoids penalties.",
    "Training & Compliance", "High", "To Do", 72,
  ],
  [
    "Start the 13th-month pay computation",
    "Prepare each employee's year-to-date basic pay so the 13th-month pay can be checked early and released on time in December.",
    "Payroll & Benefits", "Low", "To Do", 120,
  ],
  [
    "Archive last cut-off's payroll register",
    "Save the signed payroll register and the bank confirmation in the payroll folder, as required for audits.",
    "Back-office", "Low", "Done", -10,
  ],
];

const HR_TASKS = [
  [
    "Review this week's attrition and absenteeism report",
    "Look at which accounts lost the most agents or had the most no-shows, and agree with the team leads on one action for each.",
    "HR & People Ops", "High", "In Progress", 5,
  ],
  [
    "Approve leave requests and update the schedules",
    "Check each request against the account's staffing level, approve or decline it with a reason, and tell the team lead so the schedule is updated.",
    "HR & People Ops", "Normal", "To Do", 8,
  ],
  [
    "Run the onboarding checklist for the new-hire batch",
    "Confirm every new hire has a signed contract, company ID, system access, equipment and a buddy before Day 1.",
    "HR & People Ops", "High", "To Do", 22,
  ],
  [
    "Follow up agents with overdue compliance training",
    "Send a reminder to every agent who has not finished the data-privacy refresher, and tell their team lead if it is still open after two days.",
    "Training & Compliance", "High", "To Do", 26,
  ],
  [
    "Chase the overdue tasks in the team queue",
    "Open Team Tasks, find the tasks that are past their due time, and ask the owners what is blocking them or reassign the work.",
    "Operations & Admin", "Normal", "To Do", 4,
  ],
  [
    "Process the HMO dependent enrolment requests",
    "Check the documents for each dependent request and send them to the insurer before the renewal cut-off.",
    "HR & People Ops", "Normal", "To Do", 50,
  ],
  [
    "Review the QA coaching escalations with the team leads",
    "Go through the agents whose QA scores stayed low for two weeks and agree on a coaching or performance plan.",
    "Quality & Coaching", "Normal", "Done", -12,
  ],
];

const ADMIN_TASKS = [
  [
    "Review the weekly security audit log",
    "Open the Security Audit Log and look for unusual sign-ins, repeated failed attempts, password resets and changes to accounts. Follow up on anything that does not look right.",
    "Operations & Admin", "High", "To Do", 12,
  ],
  [
    "Approve the open roles and head count plan for next quarter",
    "Review the requests from HR and Recruitment, compare them with the client volume forecast, and approve or adjust the head count for each account.",
    "Recruitment & Hiring", "Normal", "To Do", 36,
  ],
  [
    "Check the client service levels for each account",
    "Review service level, call abandonment and average handle time for each client account, and ask the team leads to explain any account below target.",
    "Customer Queue", "High", "In Progress", 6,
  ],
  [
    "Sign off the payroll run before release",
    "Review the payroll summary from the Payroll Officers (totals, overtime, deductions) and approve it so payslips can be released on payout day.",
    "Payroll & Benefits", "Urgent", "To Do", 24,
  ],
  [
    "Review who has access to which screens",
    "Check the user list: remove accounts of people who have left, and make sure each person has only the role they need.",
    "Operations & Admin", "Normal", "To Do", 72,
  ],
  [
    "Confirm this week's database backup finished",
    "Open the weekly backup run on GitHub, check it shows the copy was restored successfully, and store the passphrase safely.",
    "Back-office", "Normal", "To Do", 48,
  ],
  [
    "Send the monthly company announcement",
    "Post the monthly update on the Main Board: client wins, new accounts and upcoming events.",
    "Operations & Admin", "Low", "Done", -20,
  ],
];

// The tasks each role's demo account starts with.
export const DEMO_TASKS_BY_ROLE = {
  [ROLES.EMPLOYEE]: DEMO_AGENT_TASKS,
  [ROLES.RECRUITMENT]: RECRUITMENT_TASKS,
  [ROLES.PAYROLL]: PAYROLL_TASKS,
  [ROLES.RECRUITERS_HR]: HR_TASKS,
  [ROLES.ADMIN]: ADMIN_TASKS,
};

export const DEMO_TASK_COUNT = Object.values(DEMO_TASKS_BY_ROLE).reduce((sum, list) => sum + list.length, 0);

// Catches a typo in the lists above at test time, before the database would reject it.
export function demoTasksAreValid() {
  return Object.values(DEMO_TASKS_BY_ROLE).every((list) =>
    list.every(
      ([title, details, category, priority, status, hours]) =>
        title && details && TASK_CATEGORIES.includes(category) && TASK_PRIORITIES.includes(priority) &&
        TASK_STATUSES.includes(status) && Number.isInteger(hours)
    )
  );
}

/**
 * @param queryable anything with .query(sql, params): the shared pool, or a client inside a transaction
 * @param demoAccountEmails emails of the seeded demo accounts (one per role)
 * @returns how many tasks were added (0 when there was nothing to do)
 */
export async function seedDemoAgentTasks(queryable, demoAccountEmails = []) {
  const emails = demoAccountEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  if (!emails.length) return 0;

  // Who hands out the work: HR (else Admin) assigns to agents, Recruitment and Payroll; Admin assigns
  // to HR; the Admin's own tasks have no assigner.
  const findOne = async (role) =>
    (await queryable.query("SELECT id FROM users WHERE role = $1 ORDER BY id LIMIT 1", [role])).rows[0]?.id ?? null;
  const hrId = await findOne(ROLES.RECRUITERS_HR);
  const adminId = await findOne(ROLES.ADMIN);
  const assignerFor = (role) => {
    if (role === ROLES.ADMIN) return null;
    if (role === ROLES.RECRUITERS_HR) return adminId;
    return hrId ?? adminId;
  };

  let added = 0;
  for (const [role, tasks] of Object.entries(DEMO_TASKS_BY_ROLE)) {
    const { rows: accounts } = await queryable.query(
      "SELECT id FROM users WHERE role = $1 AND lower(email) = ANY($2::text[]) ORDER BY id LIMIT 1",
      [role, emails]
    );
    if (!accounts.length) continue;
    const userId = accounts[0].id;

    const { rows: existing } = await queryable.query("SELECT title FROM agent_tasks WHERE assigned_to = $1", [userId]);
    const have = new Set(existing.map((row) => row.title));

    for (const [title, details, category, priority, status, hours] of tasks) {
      if (have.has(title)) continue;
      await queryable.query(
        `INSERT INTO agent_tasks
           (assigned_to, assigned_by, title, description, category, priority, status, due_at, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7,
                 NOW() + ($8::int * INTERVAL '1 hour'),
                 CASE WHEN $7 = 'Done' THEN NOW() - INTERVAL '5 hours' ELSE NULL END)`,
        [userId, assignerFor(role), title, details, category, priority, status, hours]
      );
      added += 1;
    }
  }
  return added;
}
