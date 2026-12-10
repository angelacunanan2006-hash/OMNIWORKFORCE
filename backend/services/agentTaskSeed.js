// Sample work for the demo Agent/Employee account, drawn from what a BPO contact-centre agent
// really does in a shift: take the customer queue, follow up on callbacks, act on QA coaching,
// finish compliance training, keep CRM notes clean, and confirm the schedule.
//
// Safe to call on every start: it only fills an EMPTY task table, and only for the seeded demo
// employee account, so it never touches a real company's data.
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

// Catches a typo in the list above at test time, before the database would reject it.
export function demoTasksAreValid() {
  return DEMO_AGENT_TASKS.every(
    ([title, details, category, priority, status, hours]) =>
      title && details && TASK_CATEGORIES.includes(category) && TASK_PRIORITIES.includes(priority) &&
      TASK_STATUSES.includes(status) && Number.isInteger(hours)
  );
}

/**
 * @param queryable anything with .query(sql, params): the shared pool, or a client inside a transaction
 * @param demoEmployeeEmails emails of the seeded Agent/Employee demo accounts
 * @returns how many tasks were added (0 when there was nothing to do)
 */
export async function seedDemoAgentTasks(queryable, demoEmployeeEmails = []) {
  const emails = demoEmployeeEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  if (!emails.length) return 0;

  const { rows: already } = await queryable.query("SELECT COUNT(*)::int AS n FROM agent_tasks");
  if ((already[0]?.n ?? 0) > 0) return 0;

  const { rows: employees } = await queryable.query(
    "SELECT id FROM users WHERE role = $1 AND email = ANY($2::text[]) ORDER BY id LIMIT 1",
    [ROLES.EMPLOYEE, emails]
  );
  if (!employees.length) return 0;

  // Assigned by HR when there is an HR account, otherwise by the admin.
  const { rows: managers } = await queryable.query(
    `SELECT id FROM users WHERE role IN ($1, $2)
     ORDER BY CASE role WHEN $1 THEN 0 ELSE 1 END, id LIMIT 1`,
    [ROLES.RECRUITERS_HR, ROLES.ADMIN]
  );
  const assignedBy = managers[0]?.id ?? null;

  for (const [title, details, category, priority, status, hours] of DEMO_AGENT_TASKS) {
    await queryable.query(
      `INSERT INTO agent_tasks
         (assigned_to, assigned_by, title, description, category, priority, status, due_at, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7,
               NOW() + ($8::int * INTERVAL '1 hour'),
               CASE WHEN $7 = 'Done' THEN NOW() - INTERVAL '5 hours' ELSE NULL END)`,
      [employees[0].id, assignedBy, title, details, category, priority, status, hours]
    );
  }
  return DEMO_AGENT_TASKS.length;
}
