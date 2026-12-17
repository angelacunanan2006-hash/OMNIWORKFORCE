# OmniWorkforce Personal Data Notes

This explains what personal data the system holds, why, who can see it, how long it is kept, and
what to do when a person asks for a copy of their data, a correction, or to be erased.

It is a working template written by the developers. It is **not legal advice**. The real retention
periods and wording must be agreed with the company's legal adviser or Data Protection Officer.
The Philippine Data Privacy Act of 2012 (RA 10173) is the law most likely to apply to a BPO that
handles Filipino applicants and staff, and it expects: a stated purpose for each kind of data,
collecting only what is needed, keeping it only as long as needed, protecting it, and letting a
person see, correct and object to the handling of their data.

## What is held, and why

| Data | Where | Why it is needed | Who can see it |
| --- | --- | --- | --- |
| Name, email, phone, location, notes on applicants | `applicants` | Recruitment | Admin Office, Recruiters & HR, Recruitment |
| Staff login: name, email, role, password hash, authenticator secret (encrypted) | `users` | Signing in and role checks | Admin Office (never the hash or secret) |
| Bank name, account number, TIN, SSS, PhilHealth, Pag-IBIG | `payroll_records` | Paying staff and government remittances | Admin Office, Payroll Officers |
| Payslips (name, amounts, period) | `payslips` | Pay records | Admin Office, Payroll Officers, the employee (own only) |
| Private chat messages | `messenger_messages` | Staff communication | Members of that conversation |
| Department emails and Main Board posts | `emails_sent`, `posts` | Company communication | Recipients, or everyone for the board |
| Support tickets and messages | `support_*` | Help for staff | The requester and the support team |
| Notifications | `notifications` | Telling a person something happened | That person |
| AI assistant chat history: the person's questions, the assistant's answers, the names (not contents) of files attached | `ai_conversations`, `ai_conversation_messages` | Letting a person reopen an earlier chat | Only that person (not even Admin Office can open another person's chats in the app) |
| Signed-in devices (a short device name such as "Chrome on Android", the address and the time of each sign-in) | `user_sessions` | Letting a person see and end their own sign-ins | Only that person |
| Audit log (who did what, when, from which IP) | `audit_logs` | Accountability and security | Admin Office |

The system has no fields for biometrics, health data or location tracking. Staff can attach files to
emails and Main Board posts, so anything a person chooses to attach is also stored (see "Known limits").

## How long it is kept

`npm run db:retention` applies these rules. By default it only **reports** what it would change.
Add `--apply` to do it (take a backup first with `npm run db:backup`). Periods can be changed with
the environment variables in the last column.

| Rule | Period | What happens | Setting |
| --- | --- | --- | --- |
| Rejected applicants with no payroll record | 12 months | Name, email, phone, location and notes are blanked | `RETENTION_REJECTED_APPLICANT_MONTHS` |
| Read notifications | 6 months | Deleted | `RETENTION_READ_NOTIFICATION_MONTHS` |
| Expired password-reset links | 7 days | Deleted | fixed |
| AI assistant approval cards | 1 day | Deleted | fixed |
| AI assistant chat history | 6 months since the last message | Whole chat deleted | `RETENTION_AI_CHAT_MONTHS` |
| Expired rate-limit counters | 1 day | Deleted | fixed |
| Signed-in devices entries | 7 days after the sign-in expired | Deleted | fixed |
| Payslips | 5 years | **Report only.** Payroll is a financial record; decide with your adviser | `RETENTION_PAYROLL_YEARS` |
| Audit log | 24 months | **Report only.** The log cannot be edited or deleted from the app; archive it outside the database if it must shrink | `RETENTION_AUDIT_MONTHS` |
| Resolved support tickets | 24 months | **Report only** | `RETENTION_RESOLVED_TICKET_MONTHS` |

The script refuses to run against the temporary demo database, and never prints the database address.
It is meant to be run by a person (for example once a month). It is not scheduled automatically, so
the periods above are a policy until someone runs it.

## When a person asks for their data, or to be erased

Only the **Admin Office** can do either. Both are recorded in the audit log with counts only
(never the person's data), and the person is named in the request body, not in the web address.

**A copy of their data.** Admin Office > Users > *Personal data requests* > enter the person's
email > *Download their data*. The file is JSON and holds their accounts, applications, payroll
identity and payslip rows, messages, notifications, support tickets, assigned tasks, signed-in devices (device name, address, time) and recent
activity. It never contains password hashes or authenticator secrets. Send it to the person through
a safe route and delete your copy. Check who is asking before you send anything.

**Erasing.** The same panel: *Check what an erase would do* shows how many rows change and what is
kept, then the email must be typed again before *Erase now* works. This cannot be undone, so take a
backup first if you are unsure.

What erasing changes:

- Applicant record: name becomes "Erased person"; email, phone, location and notes are removed.
- Payroll record: bank details and TIN, SSS, PhilHealth and Pag-IBIG numbers are removed.
- Payslips: the employee name is removed.
- Private messages and support messages: the text becomes "[removed]"; support ticket subject too.
- Notifications, reset links, AI approval cards and signed-in devices entries for the person are deleted.
- The login: the email is replaced by a placeholder, the password and authenticator are cleared,
  the account is locked for good, and any open session stops working at once.

What is **kept on purpose**, and why a person should be told so:

- Payroll amounts, payslip totals and employee codes: financial records the company must keep.
- The audit log: append-only by design, so it still holds the old email and IP address of the account.
- Emails and board posts the person sent: company records (the sender now shows as erased).
- Tasks assigned to the person: work records.

The system refuses to erase your own account, and refuses to erase the last working Admin Office
account, so nobody can lock the company out by accident.

**Correction.** Staff cannot edit their own details in the app. A person who wants something corrected
asks the Admin Office (name, email, role), the Recruiters & HR or Recruitment team (applicant record)
or a Payroll Officer (payroll record). Every change to those records is already in the audit log.

## Large lists

Lists are capped per request (for example 1,000 applicants, 100 board posts) and the screen says
when more exist, so one request cannot pull the whole database. The response headers
`X-Total-Count`, `X-Page-Limit` and `X-Has-More` tell a client what was left out.

## If something goes wrong (a suspected breach)

Under RA 10173 the National Privacy Commission and the affected people may have to be told within a
short deadline, so decide quickly who is responsible. A starting checklist:

1. Contain: ask the Admin Office to lock the affected accounts, and rotate `JWT_SECRET`
   (this signs everyone out). Change the database password and the Gemini key if they may have leaked.
2. Find out what happened: the Security Audit Log shows who signed in, from where, and which
   applicant, payroll or user records were viewed or changed. `/api/health` and `/api/ready`
   show whether the system is up, and `X-Request-Id` on an error ties it to one log line.
3. Record it: what, when, how many people, which data.
4. Tell the right people: your Data Protection Officer decides whether the Commission and the
   affected people must be notified.
5. Fix the cause, then restore from a backup if data was damaged (`npm run db:restore`).

## Known limits

- The audit log keeps the old email and IP of an erased account. Removing it would break its
  tamper-proof design; the company must decide how long it keeps the log (see the table above).
- Backups made before an erase still contain the person's data until they are deleted. Keep the
  backup rotation short, and re-run an erase after restoring an old backup.
- Files attached to emails and posts are not scanned or erased by *Erase now*. If a person's own
  documents were attached, remove those emails or posts separately.
- A person can delete any of their own chats, or all of them, from the History panel in the
  assistant. The Admin export includes a person's chat history and *Erase now* deletes it.
- Files attached to an assistant question are sent to Google's Gemini service so it can read them,
  and are **not stored** by OmniWorkforce: only the file name and size stay in the chat history.
  The assistant reads a file for that one message, so a follow-up question needs the file attached
  again. Staff should not attach files with data that is not needed for the task.
- The AI assistant sends the text of the request it is answering to Google's Gemini service.
  Staff should not paste data into it that is not needed for the task, and the company should
  check that Google's terms suit its privacy notice.
- Erase and retention were tested on the built-in test database and on PostgreSQL 17 locally; they
  have not been run against the live Supabase database.
