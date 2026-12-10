// Sample department emails that each carry a small attached file, so every demo inbox shows what an
// attachment looks like (the paperclip in the list, the file card with a Download button in the
// reader) without anyone having to send one first. The Admin inbox already has its own sample file
// from the first-run seed, so these cover the other four departments.
//
// The files are plain CSV text with made-up numbers. They are built through the same file rules
// as a real upload (parseAttachment), so the sample can never be something the app would refuse.
//
// Safe to call on every start: each sample is added once (matched by sender and subject line), and
// only for the seeded demo accounts, so it never touches a real company's mailbox.
import { ROLES } from "../constants/roles.js";
import { parseAttachment } from "./fileAttachment.js";

// [sender role, recipient role, subject, body, file name, file text]
export const DEMO_ATTACHMENT_EMAILS = [
  [
    ROLES.RECRUITERS_HR,
    ROLES.PAYROLL,
    "Payroll cut-off checklist (file attached)",
    "Hi Payroll team, the cut-off checklist for this period is attached as a CSV file. Sample data for the demo.",
    "payroll-cutoff-checklist.csv",
    [
      "Step,Owner,Due,Status",
      "Lock attendance records,HR,Day 1,Done",
      "Approve overtime requests,Team leads,Day 2,In progress",
      "Run payroll preview,Payroll,Day 3,To do",
      "Release payslips,Payroll,Day 5,To do",
      "",
    ].join("\n"),
  ],
  [
    ROLES.RECRUITERS_HR,
    ROLES.RECRUITMENT,
    "This week's interview schedule (file attached)",
    "Hello Recruitment, this week's interview slots are attached as a CSV file. Sample data for the demo.",
    "interview-schedule.csv",
    [
      "Day,Time,Applicant,Account,Interviewer",
      "Mon,9:00,Applicant A,US Healthcare Voice,Recruiter 1",
      "Tue,10:30,Applicant B,Telecom Chat Support,Recruiter 2",
      "Wed,14:00,Applicant C,Back-office Processing,Recruiter 1",
      "",
    ].join("\n"),
  ],
  [
    ROLES.ADMIN,
    ROLES.RECRUITERS_HR,
    "Open roles approved for next quarter (file attached)",
    "Hi HR, the approved openings for next quarter are attached as a CSV file. Sample data for the demo.",
    "approved-openings.csv",
    [
      "Account,Role,Openings,Start month",
      "US Healthcare Voice,Customer Service Representative,12,January",
      "Telecom Chat Support,Chat Support Agent,8,February",
      "Back-office Processing,Data Entry Associate,5,February",
      "",
    ].join("\n"),
  ],
  [
    ROLES.RECRUITERS_HR,
    ROLES.EMPLOYEE,
    "Your shift schedule for next week (file attached)",
    "Hi! Your schedule for next week is attached as a CSV file. Please confirm your rest days with your team lead. Sample data for the demo.",
    "shift-schedule.csv",
    [
      "Day,Shift,Queue",
      "Mon,22:00-06:00,Inbound HMO benefits",
      "Tue,22:00-06:00,Inbound HMO benefits",
      "Wed,22:00-06:00,Callbacks",
      "Thu,Rest day,",
      "Fri,Rest day,",
      "",
    ].join("\n"),
  ],
];

// Catches a typo in the list above at test time, before the database would be asked to store it.
export function demoAttachmentEmailsAreValid() {
  const roles = Object.values(ROLES);
  return DEMO_ATTACHMENT_EMAILS.every(([sender, recipient, subject, body, fileName, text]) => {
    const parsed = parseAttachment({ name: fileName, data: Buffer.from(text).toString("base64") });
    return roles.includes(sender) && roles.includes(recipient) && subject && body && !parsed.error;
  });
}

/**
 * @param queryable anything with .query(sql, params): the shared pool, or a client inside a transaction
 * @param demoAccountEmails emails of the seeded demo accounts (each sender must be one of them)
 * @returns how many sample emails were added (0 when there was nothing to do)
 */
export async function seedDemoAttachmentEmails(queryable, demoAccountEmails = []) {
  const emails = demoAccountEmails.map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  if (!emails.length) return 0;

  const { rows: users } = await queryable.query(
    "SELECT id, role, email FROM users WHERE email = ANY($1::text[]) ORDER BY id",
    [emails]
  );
  const userByRole = new Map();
  for (const user of users) if (!userByRole.has(user.role)) userByRole.set(user.role, user);

  let added = 0;
  for (const [senderRole, recipientRole, subject, body, fileName, text] of DEMO_ATTACHMENT_EMAILS) {
    const sender = userByRole.get(senderRole);
    const recipient = userByRole.get(recipientRole);
    if (!sender || !recipient) continue;
    const senderId = sender.id;

    const { rows: already } = await queryable.query(
      "SELECT 1 FROM emails WHERE sender_id = $1 AND subject = $2 LIMIT 1",
      [senderId, subject]
    );
    if (already.length) continue;

    const parsed = parseAttachment({ name: fileName, data: Buffer.from(text).toString("base64") });
    if (parsed.error) continue;
    const attachment = {
      id: `att-demo-${fileName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`,
      name: parsed.name,
      mime_type: parsed.mime,
      size: parsed.buffer.length,
      data: parsed.buffer.toString("base64"),
    };
    await queryable.query(
      `INSERT INTO emails (sender_id, recipient, recipient_role, subject, body, attachments, folder, is_read)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'inbox', false)`,
      [senderId, recipient.email, recipientRole, subject, body, JSON.stringify([attachment])]
    );
    added += 1;
  }
  return added;
}
