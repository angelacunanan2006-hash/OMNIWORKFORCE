import { ROLES, ALL_ROLES } from "../../constants/roles";

const ALL_ACTIONS = [
  {
    id: "overview",
    command: "/overview",
    title: "Workforce Overview",
    description: "Live counts across roles, pipeline, payroll, and inbox.",
    category: "Overview",
    mode: "run",
    prompt:
      "Give me a live organization overview across open job postings, candidate pipeline stages, payroll totals, and unread items.",
    roles: [ROLES.ADMIN],
  },
  {
    id: "analytics-exec",
    command: "/analytics",
    title: "Bottlenecks & Anomalies",
    description: "Hiring funnel conversion rates and payroll Z-score flags.",
    category: "Overview",
    mode: "run",
    prompt:
      "Analyze our hiring funnel conversion rates, primary pipeline bottleneck, and any payroll variance anomalies.",
    roles: [ROLES.ADMIN, ROLES.PAYROLL],
  },
  {
    id: "analytics-hr",
    command: "/analytics",
    title: "Hiring Funnel Analytics",
    description: "Conversion rates, candidate readiness, and bottlenecks.",
    category: "Overview",
    mode: "run",
    prompt:
      "Summarize our hiring funnel conversion rates, average candidate readiness score, and current pipeline bottleneck.",
    roles: [ROLES.RECRUITERS_HR, ROLES.RECRUITMENT],
  },
  {
    id: "payroll-summary",
    command: "/payroll",
    title: "Exact Payroll Totals",
    description: "Semi-monthly gross, statutory deductions, and net payout.",
    category: "Payroll",
    mode: "run",
    prompt:
      "Give me exact semi-monthly payroll gross, statutory deductions, and net payout broken down by department.",
    roles: [ROLES.ADMIN, ROLES.PAYROLL],
  },
  {
    id: "payroll-flagged",
    command: "/flagged",
    title: "Pending & Flagged Payroll",
    description: "Records needing review or missing auto-sync.",
    category: "Payroll",
    mode: "run",
    prompt:
      "Which payroll records are still pending review, flagged, or not auto-synced, and what payroll runs exist?",
    roles: [ROLES.ADMIN, ROLES.PAYROLL],
  },
  {
    id: "my-payslip",
    command: "/payslip",
    title: "My Latest Payslip",
    description: "Break down earnings, statutory deductions, and net pay.",
    category: "Payroll",
    mode: "run",
    prompt:
      "Break down my latest paid payslip including basic pay, night diff, allowances, statutory deductions, and net take-home pay.",
    roles: [ROLES.RECRUITERS_HR, ROLES.RECRUITMENT, ROLES.EMPLOYEE],
  },
  {
    id: "pipeline-list",
    command: "/pipeline",
    title: "ATS Candidate Pipeline",
    description: "All candidates grouped by role and current hiring stage.",
    category: "HR & Hiring",
    mode: "run",
    prompt:
      "List all candidates currently in the ATS pipeline with their assigned role and current stage.",
    roles: [ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.RECRUITMENT, ROLES.PAYROLL],
  },
  {
    id: "admin-approvals",
    command: "/approvals",
    title: "Pending Hiring Approvals",
    description: "Candidates awaiting final Admin Office sign-off.",
    category: "HR & Hiring",
    mode: "run",
    prompt:
      "List all candidates currently waiting for Admin hiring approval with their role and readiness status.",
    roles: [ROLES.ADMIN],
  },
  {
    id: "open-roles",
    command: "/roles",
    title: "Active Job Postings",
    description: "Open positions and applicant counts by department.",
    category: "HR & Hiring",
    mode: "run",
    prompt: "List all currently active job postings and applicant counts across departments.",
    roles: ALL_ROLES,
  },
  {
    id: "create-job",
    command: "/new-job",
    title: "Create Job Posting",
    description: "Prefill a new job posting command to review and send.",
    category: "HR & Hiring",
    mode: "prefill",
    prompt:
      "Create an Active job posting titled [Job Title] in the [Department] department.",
    roles: [ROLES.ADMIN, ROLES.RECRUITERS_HR],
  },
  {
    id: "add-candidate",
    command: "/add-candidate",
    title: "Add ATS Candidate",
    description: "Prefill candidate details to add directly into ATS.",
    category: "HR & Hiring",
    mode: "prefill",
    prompt:
      "Add a new candidate named [Full Name] with email [email@example.com] for [Role Title] at Pending Application stage.",
    roles: [ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.RECRUITMENT],
  },
  {
    id: "board-summary",
    command: "/board",
    title: "Main Board Updates",
    description: "Latest company announcements and top reactions.",
    category: "Comms",
    mode: "run",
    prompt:
      "Summarize the latest company announcements and engagement trends on the Main Board.",
    roles: ALL_ROLES,
  },
  {
    id: "publish-board",
    command: "/post",
    title: "Publish Announcement",
    description: "Prefill a Company Main Board announcement before posting.",
    category: "Comms",
    mode: "prefill",
    prompt:
      "Publish a concise Main Board announcement about: [Write your announcement topic and deadline here]",
    roles: [ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.PAYROLL],
  },
  {
    id: "inbox-check",
    command: "/inbox",
    title: "Department Inbox",
    description: "Summarize recent messages in your department mail.",
    category: "Comms",
    mode: "run",
    prompt: "Summarize the latest emails in my department inbox and highlight anything unread.",
    roles: ALL_ROLES,
  },
  {
    id: "send-email",
    command: "/email",
    title: "Send Department Email",
    description: "Prefill a department email to customize before sending.",
    category: "Comms",
    mode: "prefill",
    prompt:
      "Send an email to [Payroll Officers / Recruiters & HR / Admin Office] with subject \"[Subject]\" saying: [Message body]",
    roles: ALL_ROLES,
  },
  {
    id: "support-tickets",
    command: "/tickets",
    title: "Active Support Tickets",
    description: "Check live support requests and open desk status.",
    category: "Comms",
    mode: "run",
    prompt: "List all active support tickets and their current status.",
    roles: ALL_ROLES,
  },
  {
    id: "open-ticket",
    command: "/new-ticket",
    title: "Open Support Ticket",
    description: "Prefill a new support request for a specialist.",
    category: "Comms",
    mode: "prefill",
    prompt:
      "Open a support ticket for [Payroll & Benefits / HR & People Ops / Recruitment / Admin & IT Support] about: [Describe your request]",
    roles: ALL_ROLES,
  },
  {
    id: "staff-directory",
    command: "/users",
    title: "Staff Directory",
    description: "List active OmniWorkforce accounts by role.",
    category: "Overview",
    mode: "run",
    prompt: "List all staff user accounts across OmniWorkforce grouped by role.",
    roles: [ROLES.ADMIN],
  },
  {
    id: "clear-notifs",
    command: "/clear-notifs",
    title: "Mark Notifications Read",
    description: "Clear unread workspace notifications.",
    category: "Comms",
    mode: "run",
    prompt: "Mark all my unread notifications as read.",
    roles: ALL_ROLES,
  },
];

export const ROLE_CAPABILITY_LIST = {
  [ROLES.ADMIN]: [
    "Manage users, roles, job postings & ATS candidates",
    "Exact payroll totals, record updates & payroll runs",
    "Live hiring funnel, readiness & anomaly analytics",
    "Main Board posts/reactions, emails, Team DMs & support tickets",
    "Navigate any screen in OmniWorkforce on command",
  ],
  [ROLES.RECRUITERS_HR]: [
    "Add & advance candidates, review open roles & analytics",
    "Publish & react on Main Board, send emails & Team DMs",
    "Check paid payslips, notifications & support tickets",
    "Navigate any authorized workspace view on command",
  ],
  [ROLES.RECRUITMENT]: [
    "Add candidates, track open roles & funnel analytics",
    "Check paid payslips, react on Main Board & message teammates",
    "Send department emails, manage tickets & navigate screens",
  ],
  [ROLES.PAYROLL]: [
    "Exact payroll totals, update records & create/review runs",
    "Publish payroll notices, react on Main Board & message staff",
    "Check ATS sync, manage support tickets & navigate screens",
  ],
  [ROLES.EMPLOYEE]: [
    "Break down paid payslips & statutory deductions",
    "Browse open roles, react on Main Board & clear notifications",
    "Send department emails, Team DMs & open support tickets",
  ],
};

export function getQuickActionsForRole(role) {
  const effectiveRole = role || ROLES.EMPLOYEE;
  return ALL_ACTIONS.filter((action) => action.roles.includes(effectiveRole));
}

// The four cards on the welcome screen. Each role sees the things it does most often, in this order;
// a role with no list here falls back to the first four actions it is allowed to use.
const STARTER_IDS = {
  [ROLES.EMPLOYEE]: ["my-payslip", "board-summary", "inbox-check", "open-ticket"],
  [ROLES.PAYROLL]: ["payroll-summary", "payroll-flagged", "inbox-check", "board-summary"],
  [ROLES.RECRUITERS_HR]: ["pipeline-list", "open-roles", "analytics-hr", "inbox-check"],
  [ROLES.RECRUITMENT]: ["pipeline-list", "open-roles", "add-candidate", "inbox-check"],
  [ROLES.ADMIN]: ["overview", "admin-approvals", "payroll-summary", "support-tickets"],
};

export function getStarterActionsForRole(role) {
  const allowed = getQuickActionsForRole(role);
  const wanted = STARTER_IDS[role || ROLES.EMPLOYEE] || [];
  const picked = wanted.map((id) => allowed.find((action) => action.id === id)).filter(Boolean);
  for (const action of allowed) {
    if (picked.length >= 4) break;
    if (!picked.includes(action)) picked.push(action);
  }
  return picked.slice(0, 4);
}

// One plain sentence about what the assistant can do for this role (it only covers what the role may do).
const WELCOME_TOPICS = {
  [ROLES.EMPLOYEE]: "your payslips, Main Board, department mail, and support tickets",
  [ROLES.PAYROLL]: "payroll runs and records, Main Board, department mail, and support tickets",
  [ROLES.RECRUITERS_HR]: "the hiring pipeline, job postings, payslips, Main Board, mail, and support tickets",
  [ROLES.RECRUITMENT]: "the hiring pipeline, job postings, payslips, Main Board, mail, and support tickets",
  [ROLES.ADMIN]: "staff, hiring, payroll, Main Board, mail, and support tickets",
};

export function getWelcomeTopics(role) {
  return WELCOME_TOPICS[role] || WELCOME_TOPICS[ROLES.EMPLOYEE];
}

export function getQuickActionCategories(role) {
  const actions = getQuickActionsForRole(role);
  const ordered = ["All", "Overview", "HR & Hiring", "Payroll", "Comms"];
  return ordered.filter(
    (cat) => cat === "All" || actions.some((action) => action.category === cat)
  );
}

export function getDashboardMeta(activeNav, role) {
  const actions = getQuickActionsForRole(role);
  const byIds = (ids) =>
    ids
      .map((id) => actions.find((action) => action.id === id))
      .filter(Boolean);

  switch (activeNav) {
    case "admin-payroll":
      return {
        label: "Payroll Officers",
        quickActions: byIds(["payroll-summary", "payroll-flagged", "analytics-exec", "publish-board"]),
      };
    case "admin-hr":
    case "hr-candidates":
      return {
        label: "HR & Recruitment",
        quickActions: byIds(
          role === ROLES.ADMIN
            ? ["admin-approvals", "pipeline-list", "analytics-exec", "create-job"]
            : ["pipeline-list", "open-roles", "analytics-hr", "add-candidate"]
        ),
      };
    case "admin-users":
    case "hr-users":
      return {
        label: "Users & Profiles",
        quickActions: byIds(
          role === ROLES.ADMIN
            ? ["staff-directory", "overview", "admin-approvals", "board-summary"]
            : ["pipeline-list", "open-roles", "board-summary", "inbox-check"]
        ),
      };
    case "admin-ats":
    case "ats-pipeline":
      return {
        label: "ATS & Payroll Sync",
        quickActions: byIds(["pipeline-list", "payroll-flagged", "payroll-summary", "open-roles"]),
      };
    case "main-board":
      return {
        label: "Main Board",
        quickActions: byIds(["board-summary", "publish-board", "open-roles", "inbox-check"]),
      };
    case "analytics":
      return {
        label: "Data & AI Analytics",
        quickActions: byIds(
          role === ROLES.ADMIN || role === ROLES.PAYROLL
            ? ["analytics-exec", "payroll-summary", "pipeline-list", "board-summary"]
            : ["analytics-hr", "open-roles", "board-summary", "my-payslip"]
        ),
      };
    case "messages":
      return {
        label: "Department Mail",
        quickActions: byIds(["inbox-check", "send-email", "clear-notifs", "board-summary"]),
      };
    case "human-agent":
      return {
        label: "Support Desk",
        quickActions: byIds(["support-tickets", "open-ticket", "inbox-check", "board-summary"]),
      };
    case "employee-tasks":
    case "recruitment-tasks":
    case "payroll-tasks":
    case "admin-tasks":
    case "hr-tasks":
      return {
        label: "Work Queue",
        quickActions: byIds(["open-ticket", "inbox-check", "board-summary", "my-payslip"]),
      };
    case "hr-payslips":
    case "recruitment-payslips":
    case "employee-payslips":
      return {
        label: "Own Payslip",
        quickActions: byIds(["my-payslip", "open-ticket", "open-roles", "board-summary"]),
      };
    default:
      if (role === ROLES.ADMIN) {
        return {
          label: "Dashboard",
          quickActions: byIds(["overview", "payroll-summary", "admin-approvals", "analytics-exec"]),
        };
      }
      if (role === ROLES.PAYROLL) {
        return {
          label: "Payroll Dashboard",
          quickActions: byIds(["payroll-summary", "payroll-flagged", "pipeline-list", "publish-board"]),
        };
      }
      if (role === ROLES.RECRUITERS_HR || role === ROLES.RECRUITMENT) {
        return {
          label: "Recruitment Dashboard",
          quickActions: byIds(["pipeline-list", "open-roles", "analytics-hr", "my-payslip"]),
        };
      }
      return {
        label: "Employee Dashboard",
        quickActions: byIds(["my-payslip", "open-roles", "board-summary", "open-ticket"]),
      };
  }
}
