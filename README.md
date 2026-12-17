# OmniWorkforce

**OmniWorkforce: Development of an AI Agent-Assisted Web-Based Recruitment, Payroll and Task Management System for BPO Companies**

One web system for a BPO company: referral recruitment with an applicant tracking (ATS) pipeline,
payroll runs with review and approval steps, a Main Board and department email, a daily task queue
for each of the five roles, and an AI assistant that prepares changes but waits for a person to
approve the risky ones. React 19 + Vite on the front, Express on the back, PostgreSQL (Supabase) for
data, Google Gemini for the AI features. Runs on Vercel and in Google AI Studio.

> There are **no default accounts on a hosted deployment**. The owner sets the first admin password
> in the hosting dashboard (see [Deploy on Vercel](#deploy-on-vercel)). Demo accounts exist only
> when you run the app locally without a database.

## Run it locally

```bash
bun install            # or: npm install
cp .env.example .env   # all values are optional locally
npm run dev            # http://localhost:3000 (uses an in-memory database, resets on restart)
npm test               # server tests + screen tests (npm run test:server / npm run test:ui)
npm run lint           # type check
npm run build          # production build into dist/
npm run db:backup      # save the whole database to one file (see Backups below)
npm run db:retention   # report which old personal data would be cleaned up (see docs/privacy.md)
npm run check:site     # check that the live site, server and database answer (see Monitoring)
```

Without `DATABASE_URL` the app uses a temporary in-memory database with demo data. Nothing you
change survives a restart, two-step sign-in is not forced, and the Admin analytics page says so.

## Deploy on Vercel

1. Import the GitHub repo into Vercel. Vercel builds with `vite build` and serves the API from
   `api/index.js`.
2. Create a Supabase project and copy its **Transaction pooler** connection string (port 6543).
3. In Vercel → Settings → Environment Variables (Production) set:

   | Name | What | Needed |
   | --- | --- | --- |
   | `DATABASE_URL` | Supabase pooled connection string | Yes. Without it, data is temporary |
   | `JWT_SECRET` | Long random value (32+ characters) that signs logins | Yes |
   | `ADMIN_INITIAL_PASSWORD` | First admin's password, 12+ characters | Yes. Nobody can sign in without it |
   | `GEMINI_API_KEY` | Google AI key for the analytics briefing | Optional |
   | `MFA_ENCRYPTION_KEY` | Separate 16+ character key for authenticator data. Without it the key falls back to `JWT_SECRET`, and the Admin analytics page warns. Safe to add later: authenticator setups saved before it existed still work and move to the new key the next time that person signs in | Recommended |
   | `DATABASE_SSL_CA` | Optional. The database's certificate authority (PEM text from the Supabase dashboard). When set, the server also checks the database's certificate, not just encrypts the connection. Without it the connection is encrypted but the certificate is not verified | Optional |
   | `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_ALLOWED_HOSTNAMES` | Cloudflare Turnstile instead of the built-in puzzle | Optional |
   | `SMTP_*`, `PASSWORD_RESET_URL` | Outgoing mail for "forgot password". Without it the page says honestly that email reset is not available and to ask an Admin Office account (it never claims a link was sent) | Recommended |

   Full list and comments: [`.env.example`](.env.example). Run `npm run db:check` once; it says
   whether the database is reachable without printing the password.
4. Deploy, sign in to the seeded Admin Office account (its email is in
   `backend/config/bootstrapDemo.js`) with `ADMIN_INITIAL_PASSWORD`, and finish the two-step set-up
   the site forces. Then create your real admin accounts and retire the seeded one. **Save the 8 recovery codes.**

The database tables are created and updated automatically on start (`backend/config/supabase-schema.sql`,
safe to run repeatedly). The files in `backend/config/migrations/` are the same changes, for
running by hand in the Supabase SQL editor on an older database.

## Live updates and error messages

- **Live updates.** The local server (`server.ts`) pushes new notifications, email, posts and chat messages over a live
  connection (Socket.IO). The hosted site runs on Vercel functions, which cannot keep a connection open, so there the
  page tries a few times and then falls back to asking for new notifications **once a minute** while the tab is showing (and
  at once when the person comes back to the tab). A notice about new mail also refreshes the inbox. The Main Board feed, task lists, the team messenger and the
  human-agent desk do the same with no live connection: they ask again **once a minute** while the tab is showing (a chat that is
  open on screen asks every **8 seconds**, so a reply shows up within a few seconds), redraw only when
  something changed and stay quiet if a refresh fails. This is "near-live", not instant: true instant chat on the hosted site would need a hosted live-update service
  (Supabase Realtime, Pusher or Ably). Each signed-in person has their own request limit (600 per 15 minutes), so an office behind one
  internet address does not share one limit.
- **Signing out.** A changed role ends that person's current sign-in (they sign in again under the new role, with the two-step check
  where it applies). My security shows **Where you are signed in** (a short device name such as "Chrome on Android", the address and the time of each
  sign-in, newest first) with **Sign out this device** for any other device, and **Sign out of all devices**, which ends every sign-in of that
  account at once. The list only holds sign-ins made after this feature went live; it is kept in the `user_sessions` table (schema step 15),
  is not part of backups, and is removed when the account is erased.
- **Plain error messages.** People never see the browser's own wording ("Failed to fetch dynamically imported module",
  "Unexpected token '<'"). `src/utils/loadFailure.js` turns these into plain sentences. A screen whose files cannot be
  downloaded (no signal, or the site was updated while the tab was open) shows a box with **Try again** and keeps the menu;
  after an update the page reloads once by itself. A failure on the server answers "Something went wrong on our side"
  with a short reference id that matches the server log.

## Who can do what

| | Admin Office | Recruiters & HR | Recruitment | Payroll Officers | Agent/Employee |
| --- | :-: | :-: | :-: | :-: | :-: |
| Read the Main Board and download announcement files | ✅ | ✅ | ✅ | ✅ | ✅ |
| Post announcements (text, one picture, up to 3 files) | ✅ | ✅ | ❌ | ✅ | ❌ |
| Own work queue (My Tasks: start / finish), with BPO tasks for that department | own | own | own | own | own |
| Give tasks to others (Team Tasks) | to anyone | to agents, Recruitment, Payroll and HR (not up to Admin) | ❌ | ❌ | ❌ |
| See other people's tasks | ✅ | ✅ | ❌ | ❌ | ❌ |
| Users & profiles | ✅ | ✅ | ❌ | ❌ | ❌ |
| Applicants (view / advance) | ✅ | ✅ | view only | ❌ | ❌ |
| Applicants (delete) | ✅ | ❌ | ❌ | ❌ | ❌ |
| Job postings (view / manage) | ✅ / ✅ | ✅ / ❌ | ✅ / ❌ | ❌ | ❌ |
| Payroll, payroll runs, payslips | ✅ | ❌ | ❌ | ✅ | ❌ |
| Payroll run: review (Draft → Reviewed) | ✅ | ❌ | ❌ | ✅ | ❌ |
| Payroll run: approve and mark paid | ✅ (see rule below) | ❌ | ❌ | ❌ | ❌ |
| Own paid payslips | ❌ | own | own | ❌ | own |
| Messages, department email (up to 5 attachments), notifications | ✅ | ✅ | ✅ | ✅ | ✅ |
| Security audit log | ✅ | ❌ | ❌ | ❌ | ❌ |

Roles are checked on the server for every request; identity always comes from the verified token,
never from the request body.

**Payroll run rule (four eyes).** A Payroll Officer or Admin reviews a run, only Admin Office approves or
marks it paid, and the account that reviewed a run cannot also approve it. The normal screens and the AI
assistant share one rule file (`backend/services/payrollRunRules.js`), so they cannot disagree.

## Pictures and files

Announcements on the Main Board can carry one picture and up to 3 files. Department email can carry up
to 5 attachments. The rules are the same for both (`backend/services/fileAttachment.js`, mirrored in
the browser by `src/utils/attachmentRules.js`):

- Ordinary files are accepted: PDF, Word / Excel / PowerPoint, OpenDocument, RTF, ZIP / 7z / RAR / GZ,
  PNG / JPG / GIF / WebP, CSV / TXT / MD / JSON / LOG.
- Programs, scripts, web pages, SVG and macro-enabled Office files (`.exe`, `.bat`, `.js`, `.html`,
  `.svg`, `.docm`, `.xlsm` and similar) are refused, judged by the **last** extension, so
  `invoice.pdf.exe` is refused too. Known types must also match their real file signature.
- **Up to 3 MB in total per announcement or email.** Vercel functions reject request bodies of about
  4.5 MB and base64 adds a third, so this is a hosting limit, not a taste. Pictures are shrunk in the
  browser before sending. Bigger files would need object storage (Supabase Storage or Vercel Blob).
- Downloads are always forced as attachments with `nosniff` and a sandboxing CSP, never shown inline.
- Files are **not scanned for viruses.** Anyone who opens a file should still treat it with care.

To show the feature without anyone sending a file first, each demo inbox (Admin, HR, Recruitment,
Payroll, Agent/Employee) starts with one sample email that carries a small CSV. The paperclip appears
in the list only on emails that really have a file; the **Attach files** button is inside **Compose
Mail**. Set `SEED_DEMO_EMAILS=false` to turn the samples off.

## Department email: who sees what

An email is one of two kinds, and the compose window says which one in a note under the address:

- **Department message** (default). Everyone in the chosen department sees it and gets the notification. Admin Office
  can see department mail, as an oversight role. Other departments cannot.
- **Private message.** Choose one person under **To person**, or use **Reply**, which always goes only to the person who
  wrote the message. Only the sender and that person can see it, open its files, mark it read or delete it, and only that
  person gets the notification. A colleague with the same job, the sender's own department and **Admin Office** see
  nothing. The AI assistant's inbox tools follow the same rule. If the person's account is deleted, their private
  messages are deleted with it; they never turn into department mail. (`recipient_id` on the `emails` table, schema
  step 013; the rules are in `backend/models/Email.js`.)

**Draft with AI.** The compose window has a **Draft with AI** box: the person says what they want to write (or leaves a
rough draft to be improved), and the AI fills in a subject and message, which they read, change and send themselves
(an **Undo** button brings their own text back). Nothing is sent by the AI. When it is a reply, the message being
answered is passed along as data, never as instructions. The same time limits and fallback models as the AI chat apply,
and the audit log records only that a draft was made, never its text (`POST /api/ai-agent/email-draft`,
`backend/services/emailDraft.js`). It needs `GEMINI_API_KEY`; without one it answers that the AI is not set up.

## Security in short

Details, owner checklist and an honest list of limits: [`docs/security.md`](docs/security.md).

- Passwords hashed with bcrypt; 10+ characters, common and guessable ones refused.
- Human check on sign-in (built-in puzzle or Cloudflare Turnstile), per-account lockout
  (4 wrong passwords → 15 minutes) and shared, database-backed rate limits.
- Authenticator-app two-step sign-in with single-use recovery codes, required for Admin Office and
  Payroll Officers on a persistent database.
- Sign-ins end at once when a password changes or an Admin resets two-step; deleted accounts
  lose access, and demoted accounts lose their old powers, on the next request.
- A page refresh keeps the person signed in on the same screen. The sign-in token and the open screen are
  kept in that browser tab's session storage only (gone when the tab closes, erased on log-out) and are
  checked with the server (`GET /api/users/me`) on every load.
- Append-only audit log of sign-ins and of who viewed or changed people and payroll data, including
  refused attempts, job-posting changes and every change the AI assistant makes for a person
  (Admin-only page; the database refuses edits and deletes). The page has **Download CSV** for a chosen date range and result filter
  (up to 5,000 of the newest rows, cells that start like a spreadsheet formula are neutralised, and the download is itself logged).
- Long lists show the newest rows first with a **Show more** button (applicants, payroll lists, runs) and the Main Board has **Show older posts**.
- The AI assistant **asks first**. Before it sends an email or team message, changes a role, edits
  payroll, moves a payroll run, or publishes or deletes an announcement, the person sees a card with
  exactly what will happen and presses Approve or Cancel. The wording comes from the server, the card
  expires after 10 minutes, and each card works once. Text the assistant reads (applicant notes,
  emails, messages) is marked as data, not instructions.
- **AI chat history and file attachments.** Each person's chats with the assistant are saved on the
  server for that account only (`/api/ai-agent/conversations`; nobody else can list, open or delete
  them), and can be reopened or deleted from the **History** button. On the full AI Agent page the
  chats sit in a list on the left (New chat, Recents, and a three-dots menu on each chat), opened and
  closed with the three-lines button; on a narrow screen the list slides over the conversation. A person can attach up to 3
  files (pictures, PDF, or TXT/CSV/MD/JSON/LOG, 3 MB in total) to a question. The assistant reads
  them for that message only: the file contents are **never stored**, only the name and size are kept
  in the history, and text found inside a file is treated as data, not as instructions. The file is
  sent to Google's Gemini service to be read. Chats older than 6 months are removed by the retention
  script, and the Admin personal-data export and erase cover them.
- **Menu button and account box.** The three-lines button in the top bar folds the left menu to icons
  on a computer and opens it as a drawer on a phone. The bottom of the menu shows the workspace
  (a plain label, not a role switcher), the signed-in email and a log-out icon, for every role. The
  sign-in page has a drawn skyline picture instead of a photo (nothing to download or license).
- Long lists are capped per request (for example 1,000 applicants) and the screen says when more exist.
- Personal data: the Admin Office can download or erase one person's data (Users screen, *Personal
  data requests*), and `npm run db:retention` cleans up old data. See [`docs/privacy.md`](docs/privacy.md).
- Strict security headers (CSP, frame, HSTS, no-sniff) and no source maps in production.
- If `DATABASE_URL` is set but unreachable, a hosted deployment refuses requests (503) instead of
  quietly switching to an empty temporary database.

## Project layout

```
api/index.js        Vercel serverless entry (Express app)
server.ts           Local / AI Studio server (adds Socket.IO live updates)
backend/            routes → controllers → models, plus services/ (MFA, audit, rate limits, analytics,
                    file attachment rules, BPO task rules, database backup and restore)
backend/config/     schema, migrations, database connection, first-run seed policy
src/                React app (components, hooks, utils)
scripts/            check-database.mjs, backup-database.mjs, restore-database.mjs, compare-databases.mjs,
                    retention.mjs, check-site.mjs, e2e-server.mjs (the server the browser tests drive)
e2e/                Browser tests (Playwright): Chrome, Firefox and Safari's engine, desktop and phone
docs/security.md    Security notes and owner checklist
docs/privacy.md     What personal data is held, retention, export and erase, breach steps
.github/workflows/  ci.yml (type check, tests, real PostgreSQL, browsers, build, no-source-maps check),
                    backup.yml (weekly database backup) and uptime.yml (site check every 30 minutes)
```

## Tests

`npm test` runs two sets, 524 tests in all:

- **Server tests** (Node's test runner, 343 tests): unit tests plus end-to-end tests of the real Express
  app over HTTP (sign-in, two-step login, lockout, session ending, server-side log-out, a role change and Sign out of all devices ending sign-ins, the signed-in devices list (each sign-in listed, one ended on its own, nobody else's touched), the audit-log CSV download (quoting, formula-looking cells, filters, Admin only), the per-person request counter, login timing, audit trail, rate limits, every
  role's BPO task list, payroll run steps, hiring approval, audit entries for the AI assistant,
  announcement and email attachments, who can see, open, delete and be notified about a private or department email, the AI email draft with a scripted model, backup and restore, the AI assistant's approval step with a
  scripted stand-in model, a stuck or slow Gemini model, saved AI chat history and attached files (including a file that tries
  to give the assistant orders), password-reset email, list limits, personal-data export and erase,
  retention, request logging, the version ledger including the index step). One test checks that
  **every API route** rejects a request with no sign-in, another sends odd ids, huge numbers, hidden
  characters and over-long text to **every route** as Admin and Employee and checks that none crashes with a 500, and another checks the role table above
  against the real server for every role.
- **Screen tests** (Vitest + Testing Library, 181 tests): staying signed in after a refresh, the menu for each role, Main Board posting and
  file rules, My Tasks and Team Tasks (for every role), Department Email (compose, the person choice and privacy note, Draft with AI, attachments,
  private replies, reading, starring), the day and night sign-in picture and how it reacts to the form, and the sign-in screen (human check, two-step code, recovery code, first-run
  password, and that demo accounts never appear in a production build), the plain error boxes (a screen that cannot be downloaded can be tried again, an update reloads the page once), the once-a-minute refresh when there is no live connection (notifications and task lists), My security (the signed-in devices list, Sign out of one device, Sign out of all devices), the audit-log Download CSV button, the open-chat refresh every 8 seconds, "Show more" on long lists and "Show older posts" on the Main Board, the AI approval card, the AI
  History panel and file attachments, the chat list on the full AI page, the three-lines menu button
  and the account box, the role-specific welcome cards, the
  password-recovery screen, the "more rows exist" note and the personal-data panel. They render the real screens
  and click through them the way a person would.

Two more checks run in GitHub Actions on every push (see `.github/workflows/ci.yml`):

- **Real PostgreSQL.** `npm run test:postgres` runs the same server tests against a real PostgreSQL 17
  server (set `TEST_DATABASE_URL` to an empty database; it expects a fresh one each time). A second step
  runs the real backup and restore commands and compares every table of the copy with the original.
- **Real browsers.** `npm run test:e2e` builds the site and drives it with Playwright in Chrome,
  Firefox and Safari's engine (WebKit), on a desktop and on phone-sized screens (32 tests in each of
  6 combinations; two of them, the laptop-size check and the sign-in picture check, run on desktop screens only): sign in as every role, work the task lists, review and approve a payroll run, open the main screens, email a file to
  another department and download it, ask the AI assistant a question with attached files and check that the
  chat is saved, listed, reopened and deleted, check that a page refresh keeps the person signed in on the same screen and that log-out ends it, press Sign out of all devices and check the old sign-in is dead, see the signed-in devices list and sign one other device out on its own, download the audit log as a CSV file, check that the AI page fits laptop-size windows without a scroll bar of its own, cut the connection while a screen opens and fake bad server answers (no technical words may show, Try again must work), and check that nothing sticks out past the edge of a phone.
  In these tests the real Google software library runs inside the server but sends its requests to a small
  pretend Gemini on the same computer (`scripts/fake-gemini.mjs`), so no key and no internet are needed and
  nothing outside the computer is called. Google's own model is the one part they cannot test.
  Locally run `npx playwright install` once first. The browser tests replace only the "I am human"
  puzzle with a stand-in (as the server tests do); everything else is the real code.

The real-PostgreSQL run and the Chrome browser run (desktop, Android phone, small Android phone: 90 tests, 86 passed and 4 skipped on purpose) were also done by hand
for this version. Firefox and WebKit run only in GitHub Actions.

Accessibility was also checked by hand with axe-core (WCAG 2 A and AA) on 11 screens, including phone
size: 0 problems. Phones were checked down to 320 px wide.

## Monitoring

- Every API response carries an `X-Request-Id`. An error answer includes the same id, and the server
  writes one JSON log line per failure (no passwords, no request bodies, no query strings), so a
  reported problem can be found in Vercel's logs. Requests slower than 3 seconds are logged too.
- `GET /api/health` says the server is up. `GET /api/ready` also checks the database and the schema
  version (`503` when the database cannot be reached).
- `npm run check:site` (or `SITE_URL=https://your-site npm run check:site`) checks the page, `/api/health`
  and `/api/ready` and exits with an error if any fail.
- `.github/workflows/uptime.yml` runs that check every 30 minutes and fails when the site is down, so GitHub
  emails the repository owner. Set the repository variable `SITE_URL` to use another address. It has
  not run yet (nothing from this change is on GitHub), and GitHub pauses scheduled workflows after 60 days
  with no activity in a public repository. For a real company, add a hosted error tracker (for example
  Sentry; it needs your own account and key).
- The database records which schema steps it has (table `schema_migrations`). If the code is older than
  the database, the server logs a warning instead of silently running against a newer layout.

## Backups

A free Supabase project has no backups you can restore, so the project can make its own:

```bash
BACKUP_PASSPHRASE="a long passphrase you will remember" npm run db:backup
# -> backups/omniworkforce-backup-<time>.enc.json.gz   (owner-only file, ignored by git)

# into a NEW, EMPTY database (point DATABASE_URL at it first):
BACKUP_PASSPHRASE="..." npm run db:restore -- backups/<file> --yes
```

- The file holds every table (dates, JSON and pictures come back exactly as saved) and a checksum, so a
  damaged file is refused instead of half-restored. With a passphrase it is encrypted (AES-256-GCM); do
  that, because the file contains people's data, password hashes and attached files.
- Restore only fills an **empty** database and never overwrites one that has data. It runs as one step,
  so it either finishes completely or changes nothing, and it counts every table again afterwards.
  Run it before the app first starts against the new database, otherwise the app adds its demo
  accounts and restore refuses.
- Take a backup before the defense and again whenever real data is added. Keep the file somewhere
  private; never put it in the repository or a public place.
- **Weekly automatic backup.** `.github/workflows/backup.yml` makes a locked copy every week, restores
  it into an empty test database to prove it works, and keeps it for 30 days. It does nothing until you
  add two repository secrets (Settings → Secrets and variables → Actions): `DATABASE_URL` (the same
  pooled Supabase string the live site uses) and `BACKUP_PASSPHRASE` (at least 20 random characters;
  keep your own copy, because without it the file cannot be opened). Because this repository is public,
  anyone with a GitHub account could download the saved file, and only that passphrase keeps the data
  private: use a long random one, or make the repository private. GitHub also pauses scheduled
  workflows after 60 days with no activity in a public repository. For a real company, Supabase's
  paid daily backups and point-in-time recovery are the better answer.

## Speed

The app loads each screen only when it is opened (the Payroll screens are 403 KB and are only fetched
for people who open them). The first script a visitor downloads is 531 KB (168 KB compressed), down from
1.16 MB, and the two largest pictures were compressed from 1.3 MB to 0.17 MB.
