import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import bcrypt from "bcryptjs";
import db, { ensureDatabaseReady } from "./db.js";
import { initDb } from "./initDb.js";
import { ROLES } from "../constants/roles.js";
import { seedDemoAttachmentEmails } from "../services/emailSeed.js";
import { seedDemoAgentTasks } from "../services/agentTaskSeed.js";
import { allowDemoPasswords, isHostedDeployment, pickSeedPassword, usableEnvPassword } from "./seed-policy.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadDemoAccounts() {
  const file = [
    process.env.SEED_USERS_FILE && path.resolve(process.env.SEED_USERS_FILE),
    path.join(__dirname, "seed-users.local.json"),
    path.join(__dirname, "seed-users.example.json"),
  ]
    .filter(Boolean)
    .find((candidate) => fs.existsSync(candidate));

  if (!file) {
    throw new Error("No seed accounts file found (expected config/seed-users.example.json)");
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const UNCLAIMED_PASSWORD_SENTINEL = "!UNCLAIMED!";

// The BPO work-queue samples go only to the seeded demo Agent/Employee account, and can be
// switched off with SEED_DEMO_TASKS=false.
function demoEmployeeEmails() {
  if (String(process.env.SEED_DEMO_TASKS || "").toLowerCase() === "false") return [];
  return loadDemoAccounts()
    .filter((account) => account.role === ROLES.EMPLOYEE)
    .map((account) => account.email);
}

// The sample emails with attached files go only to the seeded demo accounts, and can be switched
// off with SEED_DEMO_EMAILS=false.
function demoAccountEmails() {
  if (String(process.env.SEED_DEMO_EMAILS || "").toLowerCase() === "false") return [];
  return loadDemoAccounts().map((account) => account.email);
}

function readEnvInitialPassword(envValue) {
  // Locally, the embedded demo database ignores env passwords (AI Studio injects
  // placeholder secrets). A public hosted deployment must honour them, otherwise the
  // owner could never replace the well-known demo password.
  if (db.isEmbedded && !isHostedDeployment()) return "";
  return usableEnvPassword(envValue);
}

export async function bootstrapDatabase() {
  await ensureDatabaseReady();
  await initDb();

  const configuredAdminPass = readEnvInitialPassword(process.env.ADMIN_INITIAL_PASSWORD);
  const configuredStaffPass =
    readEnvInitialPassword(process.env.STAFF_INITIAL_PASSWORD) || configuredAdminPass;

  const { rows: existing } = await db.query("SELECT COUNT(*)::int AS count FROM users");
  if ((existing[0]?.count ?? 0) > 0) {
    // If ADMIN_INITIAL_PASSWORD is provided via environment secrets (external DB),
    // ensure any unclaimed accounts are initialized with the configured strong secret.
    if (configuredAdminPass.length >= 8) {
      const { rows: unclaimed } = await db.query(
        "SELECT id, role FROM users WHERE password_claimed = false"
      );
      for (const row of unclaimed) {
        const chosen = row.role === ROLES.ADMIN ? configuredAdminPass : configuredStaffPass;
        await db.query(
          "UPDATE users SET password = $1, password_claimed = true WHERE id = $2",
          [bcrypt.hashSync(chosen, 12), row.id]
        );
      }
    }
    // Databases that were seeded before the work queue existed still get their sample tasks.
    try {
      const added = await seedDemoAgentTasks(db, demoEmployeeEmails());
      if (added) console.log(`Added ${added} sample BPO work-queue tasks for the demo agent account.`);
    } catch (err) {
      console.warn("Could not add sample work-queue tasks:", err?.message || err);
    }
    // Same for the sample emails that carry an attached file.
    try {
      const added = await seedDemoAttachmentEmails(db, demoAccountEmails());
      if (added) console.log(`Added ${added} sample emails with attached files for the demo accounts.`);
    } catch (err) {
      console.warn("Could not add sample emails with attachments:", err?.message || err);
    }
    return;
  }

  if (isHostedDeployment() && !configuredAdminPass) {
    console.warn(
      allowDemoPasswords()
        ? "[security] ALLOW_DEMO_ACCOUNTS=true: demo accounts with a publicly known password are ENABLED. " +
            "Use this only for a short-lived demo, then set ADMIN_INITIAL_PASSWORD and remove it."
        : "[security] ADMIN_INITIAL_PASSWORD is not set: seed accounts stay locked. " +
            "Set ADMIN_INITIAL_PASSWORD (and optionally STAFF_INITIAL_PASSWORD) in the hosting environment."
    );
  }

  const accounts = loadDemoAccounts();
  const client = await db.connect();
  try {
    await client.query("BEGIN");

    const byRole = {};
    for (const account of accounts) {
      const email = account.email.trim().toLowerCase();
      const envPass =
        account.role === ROLES.ADMIN ? configuredAdminPass : configuredStaffPass;
      const explicitSeedPass =
        typeof account.password === "string" && account.password.trim().length > 0
          ? account.password.trim()
          : "";
      // On a hosted deployment the plain demo password is ignored (see seed-policy.js);
      // the account then stays locked until ADMIN_INITIAL_PASSWORD is configured.
      const effectivePass = pickSeedPassword({
        envPassword: envPass,
        explicitSeedPassword: explicitSeedPass,
      });
      const passwordHash = effectivePass
        ? bcrypt.hashSync(effectivePass, 10)
        : UNCLAIMED_PASSWORD_SENTINEL;
      const isClaimed = Boolean(effectivePass);

      const { rows } = await client.query(
        "INSERT INTO users (email, role, password, password_claimed) VALUES ($1, $2, $3, $4) RETURNING id",
        [email, account.role, passwordHash, isClaimed]
      );
      byRole[account.role] = { id: rows[0].id, email };
    }

    const admin = byRole[ROLES.ADMIN];
    const hr = byRole[ROLES.RECRUITERS_HR];
    const recruitment = byRole[ROLES.RECRUITMENT];
    const payroll = byRole[ROLES.PAYROLL];
    const employee = byRole[ROLES.EMPLOYEE];

    const job1 = (
      await client.query(
        `INSERT INTO job_postings (title, department, description, status, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [
          "Healthcare Voice Representative",
          "Healthcare Operations",
          "Handle patient and provider inquiries for US healthcare accounts with full HMO benefits.",
          "Active",
          recruitment.id,
        ]
      )
    ).rows[0];

    const job2 = (
      await client.query(
        `INSERT INTO job_postings (title, department, description, status, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [
          "Fintech Chat Associate",
          "Digital Banking Support",
          "Assist digital banking customers via live chat with night differential and performance bonuses.",
          "Active",
          recruitment.id,
        ]
      )
    ).rows[0];

    const maria = (
      await client.query(
        `INSERT INTO applicants (name, email, phone, location, notes, job_offer, salary, bpo_status, payout_status, referred_by, job_posting_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [
          "Maria Santos",
          "maria.s@gmail.com",
          "+63 917 842 1930",
          "Makati City, Metro Manila",
          "3 years US healthcare voice support experience; cleared background & medical check.",
          "Healthcare Voice",
          "₱28,000 / mo + Benefits",
          "Verified by Admin",
          "₱5,000 (Credited)",
          hr.id,
          job1.id,
        ]
      )
    ).rows[0];

    const carlos = (
      await client.query(
        `INSERT INTO applicants (name, email, phone, location, notes, job_offer, salary, bpo_status, payout_status, referred_by, job_posting_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [
          "Carlos Reyes",
          "carlos.r@yahoo.com",
          "+63 918 529 4412",
          "Taguig (BGC), Metro Manila",
          "Strong fintech chat & billing background; scheduled for final operations interview.",
          "Fintech Chat",
          "₱32,000 / mo + Night Diff",
          "Initial Interview",
          "Pending Cutoff",
          hr.id,
          job2.id,
        ]
      )
    ).rows[0];

    await client.query(
      `INSERT INTO applicants (name, email, phone, location, notes, job_offer, salary, bpo_status, payout_status, referred_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        "Jasmine Tan",
        "jasmine.t@outlook.com",
        "+63 927 310 7784",
        "Quezon City, Metro Manila",
        "Available for immediate start; prefers morning or mid-shift voice accounts.",
        "Foundever Voice",
        "₱26,000 / mo",
        "Pending Application",
        "Pending Verification",
        hr.id,
      ]
    );

    const mariaPr = (
      await client.query(
        `INSERT INTO payroll_records (
           applicant_id, employee_code, position, department, role_group,
           account_campaign, site_location, shift_schedule, employment_type,
           base_salary, monthly_basic, night_diff, allowances, bonuses,
           sss_deduction, philhealth_deduction, pagibig_deduction, tax_withholding,
           bank_account, tin_number, sss_number, philhealth_number, pagibig_number,
           sync_source, status
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING id`,
        [
          maria.id,
          "EMP-8821",
          "Healthcare Voice Representative",
          "BPO Operations",
          "Employee",
          "US Healthcare Voice Account",
          "Makati Corporate Hub",
          "Night Shift (9PM–6AM)",
          "Regular Full-Time",
          "₱28,000",
          28000,
          1400,
          1250,
          750,
          630,
          350,
          100,
          490,
          "BDO Payroll •••• 8821",
          "312-448-901-000",
          "34-2188420-1",
          "02-054418921-4",
          "1211-4402-8821",
          "ATS Direct Sync",
          "Auto-Synced",
        ]
      )
    ).rows[0];

    const carlosPr = (
      await client.query(
        `INSERT INTO payroll_records (
           applicant_id, employee_code, position, department, role_group,
           account_campaign, site_location, shift_schedule, employment_type,
           base_salary, monthly_basic, night_diff, allowances, bonuses,
           sss_deduction, philhealth_deduction, pagibig_deduction, tax_withholding,
           bank_account, tin_number, sss_number, philhealth_number, pagibig_number,
           sync_source, status
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING id`,
        [
          carlos.id,
          "EMP-8822",
          "Fintech Chat Associate",
          "BPO Operations",
          "Employee",
          "Global Fintech Chat Account",
          "BGC Taguig Hub",
          "Night Shift (10PM–7AM)",
          "Regular Full-Time",
          "₱32,000",
          32000,
          1600,
          1200,
          1000,
          720,
          400,
          100,
          820,
          "UnionBank Payroll •••• 8822",
          "415-772-310-000",
          "34-5529104-8",
          "02-091142038-2",
          "1211-5529-8822",
          "ATS Direct Sync",
          "Auto-Synced",
        ]
      )
    ).rows[0];

    // Full BPO organizational roster across HR, Recruitment, Employees, Payroll, and Admin
    const staffRoster = [
      {
        name: "Elena Cruz",
        email: hr.email,
        phone: "+63 917 604 8801",
        location: "Ortigas Center, Pasig City",
        notes: "Internal HR Operations lead overseeing talent pipeline verification and employee compliance.",
        code: "EMP-8801",
        position: "Senior HR & People Operations Lead",
        department: "HR & People Ops",
        roleGroup: "HR",
        accountCampaign: "HR Compliance & Employee Relations",
        siteLocation: "Ortigas Center Site",
        shiftSchedule: "Day Shift (8AM–5PM)",
        employmentType: "Regular Full-Time",
        salaryLabel: "₱42,000 / mo",
        baseSalary: "₱42,000",
        monthly: 42000,
        nightDiff: 0,
        allowances: 1500,
        bonuses: 1500,
        sss: 900,
        philhealth: 525,
        pagibig: 100,
        tax: 1650,
        bankAccount: "BPI Payroll •••• 8801",
        tin: "289-114-502-000",
        sssNo: "34-1094821-3",
        philhealthNo: "02-031849201-7",
        pagibigNo: "1210-8801-4412",
        status: "Auto-Synced",
        earnings: [
          { label: "Attendance & KPI Bonus", amount: 1500 },
          { label: "De Minimis Rice & Meal Allowance", amount: 1500 },
        ],
        deductions: [
          { label: "SSS Contribution", amount: 900 },
          { label: "PhilHealth", amount: 525 },
          { label: "Pag-IBIG Fund", amount: 100 },
          { label: "BIR Withholding Tax", amount: 1650 },
        ],
      },
      {
        name: "Clarissa Gomez",
        email: "clarissa.hr@omniworkforce.ph",
        phone: "+63 917 604 8807",
        location: "Ortigas Center, Pasig City",
        notes: "Manages BPO HMO enrollment, DOLE statutory filings, and onboarding documentation.",
        code: "EMP-8807",
        position: "HR Benefits & Compliance Officer",
        department: "HR & People Ops",
        roleGroup: "HR",
        accountCampaign: "HMO & Statutory Remittances",
        siteLocation: "Ortigas Center Site",
        shiftSchedule: "Day Shift (8AM–5PM)",
        employmentType: "Regular Full-Time",
        salaryLabel: "₱34,000 / mo",
        baseSalary: "₱34,000",
        monthly: 34000,
        nightDiff: 0,
        allowances: 1250,
        bonuses: 750,
        sss: 765,
        philhealth: 425,
        pagibig: 100,
        tax: 980,
        bankAccount: "BPI Payroll •••• 8807",
        tin: "294-330-811-000",
        sssNo: "34-2248910-5",
        philhealthNo: "02-041908224-1",
        pagibigNo: "1210-8807-1190",
        status: "Auto-Synced",
        earnings: [
          { label: "Compliance Excellence Bonus", amount: 750 },
          { label: "De Minimis Rice & Meal Allowance", amount: 1250 },
        ],
        deductions: [
          { label: "SSS Contribution", amount: 765 },
          { label: "PhilHealth", amount: 425 },
          { label: "Pag-IBIG Fund", amount: 100 },
          { label: "BIR Withholding Tax", amount: 980 },
        ],
      },
      {
        name: "Marco Villanueva",
        email: recruitment.email,
        phone: "+63 917 604 8802",
        location: "Mandaluyong City, Metro Manila",
        notes: "Leads volume hiring for US Healthcare and Global Fintech BPO accounts.",
        code: "EMP-8802",
        position: "Talent Acquisition Specialist",
        department: "Recruitment",
        roleGroup: "Recruitment",
        accountCampaign: "Volume BPO Hiring Desk",
        siteLocation: "BGC Taguig Hub",
        shiftSchedule: "Day Shift (9AM–6PM)",
        employmentType: "Regular Full-Time",
        salaryLabel: "₱36,000 / mo",
        baseSalary: "₱36,000",
        monthly: 36000,
        nightDiff: 0,
        allowances: 1200,
        bonuses: 2000,
        sss: 810,
        philhealth: 450,
        pagibig: 100,
        tax: 1120,
        bankAccount: "BDO Payroll •••• 8802",
        tin: "308-921-445-000",
        sssNo: "34-3192841-9",
        philhealthNo: "02-061294810-3",
        pagibigNo: "1210-8802-6623",
        status: "Auto-Synced",
        earnings: [
          { label: "Hiring Quota & Referral Bonus", amount: 2000 },
          { label: "De Minimis Rice & Meal Allowance", amount: 1200 },
        ],
        deductions: [
          { label: "SSS Contribution", amount: 810 },
          { label: "PhilHealth", amount: 450 },
          { label: "Pag-IBIG Fund", amount: 100 },
          { label: "BIR Withholding Tax", amount: 1120 },
        ],
      },
      {
        name: "Camille Bautista",
        email: "camille.recruitment@omniworkforce.ph",
        phone: "+63 917 604 8806",
        location: "Cebu IT Park, Cebu City",
        notes: "Handles initial voice assessments, candidate sourcing, and job board coordination.",
        code: "EMP-8806",
        position: "BPO Sourcing & Screening Coordinator",
        department: "Recruitment",
        roleGroup: "Recruitment",
        accountCampaign: "Visayas Voice Sourcing Hub",
        siteLocation: "Cebu IT Park Hub",
        shiftSchedule: "Mid Shift (1PM–10PM)",
        employmentType: "Regular Full-Time",
        salaryLabel: "₱31,000 / mo",
        baseSalary: "₱31,000",
        monthly: 31000,
        nightDiff: 450,
        allowances: 1100,
        bonuses: 1250,
        sss: 697.5,
        philhealth: 387.5,
        pagibig: 100,
        tax: 760,
        bankAccount: "UnionBank Payroll •••• 8806",
        tin: "319-550-218-000",
        sssNo: "34-4410928-2",
        philhealthNo: "02-078823190-5",
        pagibigNo: "1210-8806-9031",
        status: "Auto-Synced",
        earnings: [
          { label: "Night Shift Differential (Partial)", amount: 450 },
          { label: "Sourcing Conversion Bonus", amount: 1250 },
          { label: "De Minimis Rice & Meal Allowance", amount: 1100 },
        ],
        deductions: [
          { label: "SSS Contribution", amount: 697.5 },
          { label: "PhilHealth", amount: 387.5 },
          { label: "Pag-IBIG Fund", amount: 100 },
          { label: "BIR Withholding Tax", amount: 760 },
        ],
      },
      {
        name: "Andrea Reyes",
        email: employee.email,
        phone: "+63 917 604 8803",
        location: "Cebu IT Park, Cebu City",
        notes: "Active healthcare voice specialist; verified onboarding and HIPAA certification complete.",
        code: "EMP-8803",
        position: "Healthcare Voice Specialist",
        department: "BPO Operations",
        roleGroup: "Employee",
        accountCampaign: "US Healthcare Voice Account",
        siteLocation: "Cebu IT Park Hub",
        shiftSchedule: "Night Shift (9PM–6AM)",
        employmentType: "Regular Full-Time",
        salaryLabel: "₱30,000 / mo",
        baseSalary: "₱30,000",
        monthly: 30000,
        nightDiff: 1850,
        allowances: 1250,
        bonuses: 1000,
        sss: 675,
        philhealth: 375,
        pagibig: 100,
        tax: 680,
        bankAccount: "BDO Payroll •••• 8803",
        tin: "331-802-644-000",
        sssNo: "34-6120498-7",
        philhealthNo: "02-084412903-6",
        pagibigNo: "1210-8803-5518",
        status: "Auto-Synced",
        earnings: [
          { label: "Night Differential (10% NSD)", amount: 1850 },
          { label: "Attendance & CSAT Incentive", amount: 1000 },
          { label: "De Minimis Rice & Laundry Allowance", amount: 1250 },
        ],
        deductions: [
          { label: "SSS Contribution", amount: 675 },
          { label: "PhilHealth", amount: 375 },
          { label: "Pag-IBIG Fund", amount: 100 },
          { label: "BIR Withholding Tax", amount: 680 },
        ],
      },
      {
        name: "Rafael Mendoza",
        email: "rafael.ops@omniworkforce.ph",
        phone: "+63 917 604 8823",
        location: "Taguig (BGC), Metro Manila",
        notes: "Tier-2 US Telco technical support agent with bilingual escalation credentials.",
        code: "EMP-8823",
        position: "Technical Support Representative",
        department: "BPO Operations",
        roleGroup: "Employee",
        accountCampaign: "US Telco & Broadband Account",
        siteLocation: "BGC Taguig Hub",
        shiftSchedule: "Night Shift (11PM–8AM)",
        employmentType: "Regular Full-Time",
        salaryLabel: "₱33,500 / mo",
        baseSalary: "₱33,500",
        monthly: 33500,
        nightDiff: 1920,
        allowances: 1400,
        bonuses: 1100,
        sss: 765,
        philhealth: 418.75,
        pagibig: 100,
        tax: 920,
        bankAccount: "UnionBank Payroll •••• 8823",
        tin: "345-619-702-000",
        sssNo: "34-7098123-4",
        philhealthNo: "02-092341827-9",
        pagibigNo: "1210-8823-7741",
        status: "Pending OT Review",
        earnings: [
          { label: "Night Differential (10% NSD)", amount: 1920 },
          { label: "Tech Tier-2 Skill Premium", amount: 1100 },
          { label: "De Minimis Rice & Internet Allowance", amount: 1400 },
        ],
        deductions: [
          { label: "SSS Contribution", amount: 765 },
          { label: "PhilHealth", amount: 418.75 },
          { label: "Pag-IBIG Fund", amount: 100 },
          { label: "BIR Withholding Tax", amount: 920 },
        ],
      },
      {
        name: "Patricia Navarro",
        email: payroll.email,
        phone: "+63 917 604 8804",
        location: "Taguig (BGC), Metro Manila",
        notes: "Oversees semi-monthly BPO payroll cutoffs, BIR 2316, and bank disbursement files.",
        code: "EMP-8804",
        position: "Senior Payroll & Compliance Officer",
        department: "Payroll & Finance",
        roleGroup: "Payroll",
        accountCampaign: "Corporate Payroll & Treasury Ops",
        siteLocation: "BGC Taguig Hub",
        shiftSchedule: "Day Shift (8AM–5PM)",
        employmentType: "Regular Full-Time",
        salaryLabel: "₱46,000 / mo",
        baseSalary: "₱46,000",
        monthly: 46000,
        nightDiff: 0,
        allowances: 1800,
        bonuses: 1500,
        sss: 900,
        philhealth: 575,
        pagibig: 100,
        tax: 2150,
        bankAccount: "BPI Payroll •••• 8804",
        tin: "274-882-190-000",
        sssNo: "34-1827364-5",
        philhealthNo: "02-028471920-8",
        pagibigNo: "1210-8804-3320",
        status: "Auto-Synced",
        earnings: [
          { label: "Cutoff Accuracy & Audit Bonus", amount: 1500 },
          { label: "De Minimis Rice & Meal Allowance", amount: 1800 },
        ],
        deductions: [
          { label: "SSS Contribution", amount: 900 },
          { label: "PhilHealth", amount: 575 },
          { label: "Pag-IBIG Fund", amount: 100 },
          { label: "BIR Withholding Tax", amount: 2150 },
        ],
      },
      {
        name: "Daniel Soriano",
        email: admin.email,
        phone: "+63 917 604 8805",
        location: "Makati City, Metro Manila",
        notes: "Site Operations & Admin Director managing BPO seats, approvals, and governance.",
        code: "EMP-8805",
        position: "Admin Operations & Site Manager",
        department: "Admin Office",
        roleGroup: "Admin",
        accountCampaign: "Executive Site Operations",
        siteLocation: "Makati Corporate Hub",
        shiftSchedule: "Day Shift (8AM–5PM)",
        employmentType: "Regular Full-Time",
        salaryLabel: "₱58,000 / mo",
        baseSalary: "₱58,000",
        monthly: 58000,
        nightDiff: 0,
        allowances: 2500,
        bonuses: 2500,
        sss: 900,
        philhealth: 725,
        pagibig: 100,
        tax: 3680,
        bankAccount: "BPI Payroll •••• 8805",
        tin: "241-903-411-000",
        sssNo: "34-0928174-2",
        philhealthNo: "02-019283746-1",
        pagibigNo: "1210-8805-1104",
        status: "Auto-Synced",
        earnings: [
          { label: "Site SLA Performance Bonus", amount: 2500 },
          { label: "Management Transportation & Meal Allowance", amount: 2500 },
        ],
        deductions: [
          { label: "SSS Contribution", amount: 900 },
          { label: "PhilHealth", amount: 725 },
          { label: "Pag-IBIG Fund", amount: 100 },
          { label: "BIR Withholding Tax", amount: 3680 },
        ],
      },
    ];

    const seededPayrollStaff = [];
    for (const staff of staffRoster) {
      const appRow = (
        await client.query(
          `INSERT INTO applicants (name, email, phone, location, notes, job_offer, salary, bpo_status, payout_status, referred_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            staff.name,
            staff.email,
            staff.phone,
            staff.location,
            staff.notes,
            staff.position,
            staff.salaryLabel,
            "Verified by Admin",
            "Active Payroll",
            admin.id,
          ]
        )
      ).rows[0];
      const prRow = (
        await client.query(
          `INSERT INTO payroll_records (
             applicant_id, employee_code, position, department, role_group,
             account_campaign, site_location, shift_schedule, employment_type,
             base_salary, monthly_basic, night_diff, allowances, bonuses,
             sss_deduction, philhealth_deduction, pagibig_deduction, tax_withholding,
             bank_account, tin_number, sss_number, philhealth_number, pagibig_number,
             sync_source, status
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING id`,
          [
            appRow.id,
            staff.code,
            staff.position,
            staff.department,
            staff.roleGroup,
            staff.accountCampaign,
            staff.siteLocation,
            staff.shiftSchedule,
            staff.employmentType,
            staff.baseSalary,
            staff.monthly,
            staff.nightDiff,
            staff.allowances,
            staff.bonuses,
            staff.sss,
            staff.philhealth,
            staff.pagibig,
            staff.tax,
            staff.bankAccount,
            staff.tin,
            staff.sssNo,
            staff.philhealthNo,
            staff.pagibigNo,
            "HR Staff Sync",
            staff.status,
          ]
        )
      ).rows[0];
      seededPayrollStaff.push({ ...staff, payrollRecordId: prRow.id });
    }

    // Seed two finalized semi-monthly Paid payroll runs with realistic itemized payslips
    const paidRuns = [
      { periodStart: "2026-04-01", periodEnd: "2026-04-15", payoutDate: "2026-04-20", bonusDelta: 0 },
      { periodStart: "2026-03-16", periodEnd: "2026-03-31", payoutDate: "2026-04-05", bonusDelta: 500 },
    ];

    for (const runInfo of paidRuns) {
      const runRow = (
        await client.query(
          `INSERT INTO payroll_runs (period_start, period_end, payout_date, status, created_by, reviewed_by, approved_by, paid_by)
           VALUES ($1, $2, $3, 'Paid', $4, $4, $5, $4) RETURNING id`,
          [runInfo.periodStart, runInfo.periodEnd, runInfo.payoutDate, payroll.id, admin.id]
        )
      ).rows[0];

      const allSlips = [
        ...seededPayrollStaff.map((staff) => {
          const earnings = staff.earnings.map((item, idx) =>
            idx === 0 && runInfo.bonusDelta ? { ...item, amount: item.amount + runInfo.bonusDelta } : item
          );
          const basic = staff.monthly / 2;
          const totalAdd = earnings.reduce((s, i) => s + i.amount, 0);
          const totalDed = staff.deductions.reduce((s, i) => s + i.amount, 0);
          const gross = basic + totalAdd;
          return {
            payrollRecordId: staff.payrollRecordId,
            code: staff.code,
            name: staff.name,
            position: staff.position,
            monthly: staff.monthly,
            basic,
            earnings,
            deductions: staff.deductions,
            gross,
            totalDed,
            net: gross - totalDed,
          };
        }),
        {
          payrollRecordId: mariaPr.id,
          code: "EMP-8821",
          name: "Maria Santos",
          position: "Healthcare Voice Representative",
          monthly: 28000,
          basic: 14000,
          earnings: [
            { label: "Night Differential (10% NSD)", amount: 1400 },
            { label: "De Minimis Rice & Meal Allowance", amount: 1250 },
            { label: "Attendance Bonus", amount: 750 },
          ],
          deductions: [
            { label: "SSS Contribution", amount: 630 },
            { label: "PhilHealth", amount: 350 },
            { label: "Pag-IBIG Fund", amount: 100 },
            { label: "BIR Withholding Tax", amount: 490 },
          ],
          gross: 17400,
          totalDed: 1570,
          net: 15830,
        },
        {
          payrollRecordId: carlosPr.id,
          code: "EMP-8822",
          name: "Carlos Reyes",
          position: "Fintech Chat Associate",
          monthly: 32000,
          basic: 16000,
          earnings: [
            { label: "Night Differential (10% NSD)", amount: 1600 },
            { label: "Chat Shift Allowance", amount: 1200 },
            { label: "CSAT Quality Bonus", amount: 1000 },
          ],
          deductions: [
            { label: "SSS Contribution", amount: 720 },
            { label: "PhilHealth", amount: 400 },
            { label: "Pag-IBIG Fund", amount: 100 },
            { label: "BIR Withholding Tax", amount: 820 },
          ],
          gross: 19800,
          totalDed: 2040,
          net: 17760,
        },
      ];

      for (const slip of allSlips) {
        await client.query(
          `INSERT INTO payslips (
             payroll_run_id, payroll_record_id, employee_code, employee_name, position,
             monthly_base_salary, basic_pay, earnings, deductions, gross_pay, total_deductions, net_pay
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12)`,
          [
            runRow.id,
            slip.payrollRecordId,
            slip.code,
            slip.name,
            slip.position,
            slip.monthly,
            slip.basic,
            JSON.stringify(slip.earnings),
            JSON.stringify(slip.deductions),
            slip.gross,
            slip.totalDed,
            slip.net,
          ]
        );
      }
    }

    const post1 = (
      await client.query(
        "INSERT INTO posts (author_id, body, image) VALUES ($1, $2, $3) RETURNING id",
        [
          admin.id,
          "Reminder to all department heads: The mid-month payroll cutoff and referral bonus verification deadline is this coming Friday at 5:00 PM. Please ensure all applicant milestones are validated.",
          null,
        ]
      )
    ).rows[0];

    const post2 = (
      await client.query(
        "INSERT INTO posts (author_id, body, image) VALUES ($1, $2, $3) RETURNING id",
        [
          hr.id,
          "Great news team! We successfully hit 48 new hires this month across the Healthcare Voice and Fintech Chat accounts. Keep up the momentum with the Referral Force links.",
          "/assets/team_milestone_celebration.jpg",
        ]
      )
    ).rows[0];

    await client.query("INSERT INTO reactions (post_id, user_id, type) VALUES ($1, $2, $3)", [post1.id, payroll.id, "like"]);
    await client.query("INSERT INTO reactions (post_id, user_id, type) VALUES ($1, $2, $3)", [post1.id, employee.id, "celebrate"]);
    await client.query("INSERT INTO reactions (post_id, user_id, type) VALUES ($1, $2, $3)", [post2.id, admin.id, "like"]);
    await client.query("INSERT INTO reactions (post_id, user_id, type) VALUES ($1, $2, $3)", [post2.id, recruitment.id, "celebrate"]);

    const sampleReportCsv = [
      "Account,Department,Active Headcount,Monthly Target,Status",
      "US Healthcare Voice,BPO Operations,28,30,On Track",
      "Global Fintech Chat,Digital Banking Support,20,20,Target Met",
      "US Telco Tier-2,Technical Support,14,15,Hiring Open",
    ].join("\n");
    const sampleReportB64 = Buffer.from(sampleReportCsv, "utf8").toString("base64");
    const sampleAttachments = [
      {
        id: "att-headcount-summary",
        name: "Monthly_Headcount_Summary.csv",
        mime_type: "text/csv",
        size: Buffer.byteLength(sampleReportCsv, "utf8"),
        data: sampleReportB64,
      },
    ];

    const emails = [
      [
        hr.id,
        admin.email,
        ROLES.ADMIN,
        "Monthly Headcount Report & Target Updates",
        "Please review the attached recruitment summary for the active US Telco and Healthcare accounts.",
        false,
        sampleAttachments,
      ],
      [
        admin.id,
        hr.email,
        ROLES.RECRUITERS_HR,
        "New Referral Application: Beatriz Alonzo",
        "A new applicant has submitted their application via the Referral Force link for Customer Support Voice.",
        true,
        [],
      ],
      [
        admin.id,
        recruitment.email,
        ROLES.RECRUITMENT,
        "New Job Posting Approved",
        "The Healthcare Voice Representative posting is now live and accepting applicants.",
        false,
        [],
      ],
      [
        admin.id,
        payroll.email,
        ROLES.PAYROLL,
        "Tally ERP & ATS Auto-Sync Successful",
        "14 new employee records were synchronized automatically without requiring manual re-entry.",
        true,
        [],
      ],
      [
        hr.id,
        employee.email,
        ROLES.EMPLOYEE,
        "Welcome to OmniWorkforce",
        "Your account is now active. Reach out to HR if you have any onboarding questions.",
        false,
        [],
      ],
    ];

    for (const [sender_id, recipient, recipient_role, subject, body, is_read, attachments] of emails) {
      await client.query(
        `INSERT INTO emails (sender_id, recipient, recipient_role, subject, body, attachments, folder, is_read)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'inbox', $7)`,
        [sender_id, recipient, recipient_role, subject, body, JSON.stringify(attachments), is_read]
      );
    }

    // Seed active Team Messenger conversations so the workspace feels alive immediately
    const opsGroup = (
      await client.query(
        `INSERT INTO conversations (name, is_group, created_by)
         VALUES ($1, true, $2) RETURNING id`,
        ["Operations & Payroll Sync", admin.id]
      )
    ).rows[0];

    for (const memberId of [admin.id, hr.id, recruitment.id, payroll.id, employee.id]) {
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, last_read_at)
         VALUES ($1, $2, now() - interval '1 hour')`,
        [opsGroup.id, memberId]
      );
    }

    await client.query(
      `INSERT INTO messages (conversation_id, sender_id, body, created_at)
       VALUES
         ($1, $2, 'Good morning team! April 1–15 payslips are now finalized and available for PDF download.', now() - interval '25 minutes'),
         ($1, $3, 'Thanks Payroll! HR has confirmed all newly onboarded agents are synced cleanly.', now() - interval '12 minutes')`,
      [opsGroup.id, payroll.id, hr.id]
    );

    const dmConv = (
      await client.query(
        `INSERT INTO conversations (name, is_group, created_by)
         VALUES (NULL, false, $1) RETURNING id`,
        [admin.id]
      )
    ).rows[0];

    for (const memberId of [admin.id, hr.id]) {
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, last_read_at)
         VALUES ($1, $2, now() - interval '2 hours')`,
        [dmConv.id, memberId]
      );
    }

    await client.query(
      `INSERT INTO messages (conversation_id, sender_id, body, created_at)
       VALUES
         ($1, $2, 'Hi HR team, can we review the Healthcare Voice hiring pipeline before 3 PM today?', now() - interval '40 minutes'),
         ($1, $3, 'Sure thing! I have updated the candidate statuses and referral milestones.', now() - interval '18 minutes')`,
      [dmConv.id, admin.id, hr.id]
    );

    const notifications = [
      ["New Candidate Onboarded", "Maria Santos successfully completed Day 90 milestone."],
      ["Payroll Cutoff Reminder", "Bi-monthly payroll sync is scheduled for Friday at 5:00 PM."],
      ["New Main Board Comment", "Recruitment Lead posted a celebration update."],
    ];

    for (const [title, description] of notifications) {
      await client.query(
        "INSERT INTO notifications (user_id, title, description, is_read) VALUES ($1, $2, $3, false)",
        [admin.id, title, description]
      );
    }

    // Seed Live Human Agent specialist roster (real BPO staff desks)
    const humanAgentsSeed = [
      [hr.id, "Elena Cruz", "HR & People Ops", "HMO, Onboarding & Employee Relations", "Day Shift (8AM–5PM)", "Online"],
      [recruitment.id, "Marco Villanueva", "Recruitment", "Internal Transfers, Referrals & Interviews", "Day Shift (9AM–6PM)", "Online"],
      [payroll.id, "Patricia Navarro", "Payroll & Benefits", "Payslips, Night Diff, Tax & Government Remittances", "Day Shift (8AM–5PM)", "Online"],
      [admin.id, "Daniel Soriano", "Admin & IT Support", "Site Access, Badges & Policy Escalations", "Day Shift (8AM–5PM)", "Online"],
    ];

    for (const [uid, displayName, dept, specialty, shiftLabel, availability] of humanAgentsSeed) {
      await client.query(
        `INSERT INTO human_agent_status (user_id, display_name, department, specialty, shift_label, availability)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [uid, displayName, dept, specialty, shiftLabel, availability]
      );
    }

    // Seed initial realistic Human Agent support queue tickets
    const ticket1 = (
      await client.query(
        `INSERT INTO support_tickets (
           ticket_code, requester_id, assigned_agent_id, department, subject, priority, status, source, ai_context
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          "HAG-1001",
          employee.id,
          payroll.id,
          "Payroll & Benefits",
          "Night shift differential adjustment for April 1–15 cutoff",
          "High",
          "In Progress",
          "AI Escalation",
          "Escalated from Workforce AI Agent: Employee verified April 1–15 payslip (₱1,850 NSD) and asked a Payroll Officer to double-check two graveyard OT hours from April 12.",
        ]
      )
    ).rows[0];

    await client.query(
      `INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, body, created_at)
       VALUES
         ($1, $2, 'requester', 'Hi Payroll team, I checked my April 1–15 payslip and would like to confirm if my 2 hours of night-shift overtime on April 12 were included.', now() - interval '22 minutes'),
         ($1, $3, 'agent', 'Hi Andrea! I am Patricia from Payroll & Benefits. I have pulled your BPO timekeeping log for Cebu IT Park — checking the April 12 OT approval right now.', now() - interval '14 minutes')`,
      [ticket1.id, employee.id, payroll.id]
    );

    const ticket2 = (
      await client.query(
        `INSERT INTO support_tickets (
           ticket_code, requester_id, assigned_agent_id, department, subject, priority, status, source
         )
         VALUES ($1, $2, NULL, $3, $4, $5, $6, $7) RETURNING id`,
        [
          "HAG-1002",
          employee.id,
          "HR & People Ops",
          "HMO dependent enrollment form for Q2 renewal",
          "Normal",
          "Waiting",
          "Direct",
        ]
      )
    ).rows[0];

    await client.query(
      `INSERT INTO support_ticket_messages (ticket_id, sender_id, sender_type, body, created_at)
       VALUES
         ($1, $2, 'requester', 'Hello HR! Could a live HR specialist assist me with adding my spouse as an HMO dependent before the Q2 renewal cutoff?', now() - interval '8 minutes')`,
      [ticket2.id, employee.id]
    );

    await seedDemoAgentTasks(client, demoEmployeeEmails());
    await seedDemoAttachmentEmails(client, demoAccountEmails());

    await client.query("COMMIT");
    console.log("Embedded PostgreSQL database initialized and seeded with OmniWorkforce demo data.");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
