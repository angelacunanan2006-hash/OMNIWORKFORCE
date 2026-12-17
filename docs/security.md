# OmniWorkforce Security Notes

This is a review of what protects the system, what a visitor can see in the browser's DevTools
("Inspect"), and what the owner must configure on a public deployment. It is a code and
configuration review plus automated tests, **not a penetration test**. No website can be
promised "unhackable"; the goal is to remove the easy mistakes and limit the damage of the rest.

## What a visitor sees when they press Inspect

The page's JavaScript is always readable by anyone, so nothing secret may live in it.

| Place in DevTools | What is there | Status |
| --- | --- | --- |
| Sources / Network (JS bundle) | App code only. No API keys, no `GEMINI_API_KEY`, no `JWT_SECRET`, no database URL | Checked by scanning the production build |
| Sources (original files) | Source maps are not published, so only minified code is shown | `build.sourcemap: false` |
| Login page and bundle | No demo emails and no demo password in a production build | Removed unless `VITE_SHOW_DEMO_ACCOUNTS=true` or a dev build |
| Application > Storage | AI chat history and starred-email markers (keys start with `owf_`) | Erased on logout |
| Application > Storage | Sign-in token (`owf_session`) and the open screen (`owf_nav`) | Kept in the browser tab's session storage so a page refresh does not sign the person out; gone when the tab is closed and erased on logout. Never the password, never a second-step or set-up token, never in local storage. After a refresh the server confirms the token with `GET /api/users/me`; a changed password, a removed account or an Admin MFA reset ends it |
| Network (API responses) | Password hashes, lockout counters and reset tokens are never returned | Checked in the user model and login handler |

## Controls in place

- Every API route except sign-in, CAPTCHA, setup status and password reset requires a valid
  signed token; role checks guard the sensitive routes (payroll, users, applicants, postings).
- Per-user data is scoped in the database queries (messages by membership, notifications by owner,
  support tickets by an access check).
- SQL uses parameter binding. There is no `dangerouslySetInnerHTML`, `innerHTML` or `eval` in the app.
- Sign-in needs a human check, is rate limited, and locks an account for 15 minutes after 4 failures.
- Passwords are hashed with bcrypt. JWTs are HS256 only and expire (default 8 hours).
- CORS accepts only an allowlist of origins.
- Security headers: the page gets a Content-Security-Policy, clickjacking protection
  (`frame-ancestors 'none'`), `nosniff`, `no-referrer`, HSTS and a restrictive Permissions-Policy
  (see `vercel.json`); the JSON API gets the strictest Helmet policy (see `api/index.js`).
- **Two-step sign-in (authenticator app).** After the password, a 6-digit code (RFC 6238 TOTP) or a
  single-use recovery code is needed. Admin Office and Payroll Officers are required to use it when
  the site is hosted on a persistent database (see "Two-step sign-in policy"). Authenticator
  secrets are stored encrypted (AES-256-GCM); recovery codes are stored only as salted hashes. A
  code cannot be used twice (replay protection), and wrong codes count toward the 15-minute lockout.
- **Audit log.** Sign-ins, failed attempts, two-step changes, password resets, and every view or
  change of user, applicant, payroll, payroll-run and payslip data are recorded (who, what, when, IP,
  result). The table is append-only: database triggers reject `UPDATE`, `DELETE` and `TRUNCATE`.
  Secret-looking values are removed before saving. Only the Admin Office can read it
  (sidebar: *Security Audit Log*).
- **Shared rate limits.** Request counters are kept in the database, so one limit applies across
  every serverless instance. If the counter store fails, requests are allowed rather than blocking
  everyone.
- **Fails closed.** On Vercel, if `DATABASE_URL` is set but unreachable the API answers 503 instead
  of silently switching to an empty in-memory database.
- Dependencies: `bun audit` reports no known vulnerabilities after a fresh install.

## What changed in this review

| Finding | Risk | Fix |
| --- | --- | --- |
| Five built-in accounts all used the password `test`, and the login page printed them | Anyone could sign in as Admin | On Vercel the demo password is disabled; the owner sets `ADMIN_INITIAL_PASSWORD`. Demo buttons are removed from production builds |
| First-run "claim workspace" was open to the first visitor | A stranger could set the admin password | Disabled on hosted deployments |
| Admin email pre-filled and used as placeholder | Free username hint for attackers | Neutral placeholder; no pre-fill in production |
| AI chat history stayed in session storage after logout | Next user on a shared computer could read it | Cleared on logout (tested) |
| The page itself had no security headers (only API responses did) | Clickjacking, weaker script control | Headers added in `vercel.json`, verified in a real browser with no CSP violations |
| API allowed being framed | Clickjacking | `frame-ancestors 'none'` and `X-Frame-Options: DENY` |
| Password alone protected payroll data | A stolen or guessed password was enough | Authenticator-app second step, required for Admin Office and Payroll Officers on a persistent database |
| No record of who viewed or changed payroll data | Misuse could not be traced | Append-only audit log with an Admin-only viewer |
| Rate-limit counters lived inside each serverless instance | Limit could be multiplied by the number of instances | Counters stored in the database |
| A broken `DATABASE_URL` silently produced an empty in-memory database | Looks like data loss, and accounts reset | 503 on Vercel; `npm run db:check` tells you what is wrong |
| A changed or reset password did not end the old sign-ins | A stolen session survived until it expired (8 hours) | Each account has a session number; tokens carry it; a password change/reset or an Admin MFA reset ends every older token at once (tested) |
| Passwords only needed 8 characters, and `Password123` was allowed | Easy guessing | 10+ characters, common/keyboard-run/email-based passwords refused (`password-policy.js`, tested) |
| One Payroll Officer could create, review, approve and pay the same payroll run alone through the normal API (the AI assistant already blocked this) | One person could move money without a second pair of eyes | One shared rule (`payrollRunRules.js`): Payroll or Admin reviews, only Admin approves or pays, and the reviewer cannot also approve; the API and the AI assistant both use it (tested over HTTP and through the assistant) |
| Changes made through the AI assistant (role changes, payroll edits, payroll steps, deleting announcements) and job-posting changes were not in the audit log | The log could not say who made those changes | Every assistant write, and every job-posting change, is logged with the real signed-in user, including refused attempts; only field names are stored (tested) |
| No automatic tests on GitHub | A broken change could reach the live site unnoticed | GitHub Actions runs type check, the full test suite, the build and a no-source-maps check on every push |
| Nothing warned if the login-signing secret was missing or weak | A guessable secret lets anyone forge an Admin sign-in | The Admin analytics page shows the secret's strength (never the value) |
| Announcement pictures were stored and sent inside the feed list, with limits that disagreed with Vercel's 4.5 MB body limit | Large posts failed on the live site and the feed got heavy | Pictures are shrunk in the browser, stored once, and served per picture to signed-in users; one shared 3 MB rule for announcements and email |
| Email attachments had a short allowlist and sent file contents in every inbox list | Users could not send ZIPs and similar; slow inbox | Shared file rules (blocklist for programs and scripts, header checks); inbox lists no longer carry file contents |
| `npm install` on a fresh checkout failed with a dependency conflict (unused `esbuild` devDependency) | Anyone cloning the repo could not install it | Unused package removed, `bun.lock` regenerated; clean install, build and tests verified |
| Some text (menu labels, dividers, due-soon tags) was below WCAG AA contrast; a button was nested in a button in the email list; hidden file inputs had no labels | Hard to read for low-vision users; confusing for screen readers | Colours darkened, the email row restructured, labels added; an automated axe-core scan of 7 key screens reports 0 violations |
| No test proved every API route needs a sign-in, or that the role table in the README is true | A new route could ship open by mistake | `access-control.test.js` checks every route file, every non-sign-in route (401 without a token) and a 24-action x 5-role matrix |
| The AI assistant carried out important changes (emails, role changes, payroll edits and steps, publishing or deleting announcements) the moment the model asked, and text it read (applicant notes, emails, messages) could try to give it orders | One poisoned email or note could make it send mail, change a role or touch payroll without the signed-in person agreeing | The assistant now only prepares these changes. The person sees a card with server-written wording and presses Approve or Cancel; cards expire after 10 minutes, work once and belong to one user; the server re-checks roles and the payroll four-eyes rule at approval time. Read text is marked as data. A scripted stand-in model that obeys an injected email still cannot change anything (tested for the normal and the streaming reply) |
| "Forgot password" said a link had been sent even when no mail server was set up, and the send was not waited for | People waited for an email that never came; a serverless function could end before sending | Without mail settings it answers 503 with an honest message and creates no token; with them it waits for the send (short timeouts) and logs a failure; the Admin analytics page shows "Password-Reset Email" and "Authenticator Key" rows; startup warnings are logged on Vercel |
| Lists had no upper limit | One request could pull every applicant or payroll row | Applicants, payroll records, payroll runs, posts and notifications are capped per request, with `X-Total-Count`, `X-Page-Limit` and `X-Has-More` headers, and the screens show a note when more exist (tested over HTTP) |
| Nothing could export or erase one person's data, and nothing cleaned up old data | A person's right to see or remove their data could not be met; data grew without limit | Admin-only export and erase (`/api/privacy/*`, Users screen), a retention script (`npm run db:retention`, report-only by default) and `docs/privacy.md`; payroll amounts and the audit log are deliberately kept (tested) |
| The assistant kept no history, and could not read a file a person wanted help with | People lost earlier answers; a pasted file could not be used | Chats are saved per account on the server (`ai_conversations`, owner-only, capped at 100 chats and 300 messages each, deletable); up to 3 pictures/PDF/text files (3 MB total) are read for one message only and never stored; text inside a file is labelled as data, so a file that says "make me admin" still cannot change a role (tested for the normal and streaming reply, and for another person's chat id). Not tested: a real Gemini call reading a real PDF or picture |
| No request ids, no readiness check, no uptime check, no record of the schema version | A failure could not be tied to a log line; a dead database looked like a live site; a code/database mismatch was silent | `X-Request-Id` on every response and in error bodies, JSON log lines without personal data, `/api/ready`, a 30-minute GitHub uptime workflow, and a `schema_migrations` table the server checks at start (tested; the uptime workflow itself has not run yet) |
| Log out only forgot the token in the browser | A copied token kept working until it expired (up to 8 hours) | Log out now sends the token's random id to the server (`POST /api/users/logout`), which stores it in `revoked_sessions` (schema step 012) until it would have expired; every request and live-update connection checks it and answers `SESSION_ENDED`. Only that one token is cancelled. Tested on the server (two sign-ins, one logged out), in the browser test, and in the screen test |
| An email with no account was refused much faster than a wrong password | Response time told an attacker which emails have accounts | The server now does the same password-hash work for an unknown, unclaimed or locked account, so the time is similar (tested: it fails if the fix is removed) |
| The database connection was encrypted but its certificate was not checked | A person able to sit between the server and the database could in theory impersonate it | Optional `DATABASE_SSL_CA` makes the server verify the certificate (unit-tested; not tried against the real Supabase from here) |
| One live AI question hung until Vercel killed the function after 60 seconds | The person saw no answer; the function slot was wasted | Time limits around every Gemini call: a model that does not start answering in 18 s is dropped and the next one tried, and the whole request stops at 45 s with a plain "took too long" message (server tests with a model that hangs on purpose, including over HTTP; they fail if the limit is removed). Settings: `AI_FIRST_RESPONSE_MS`, `AI_REQUEST_BUDGET_MS` |
| A reply to one person went to the sender's whole department, and an email to a department was seen and notified to everyone in it | When HR answered one employee, every employee got the notification and could read the answer | Private messages: a reply, or a message to one chosen person, is stored with `recipient_id` (schema step 013) and is visible, openable, deletable and notified only for the sender and that person. Same-role colleagues, other departments and Admin Office see nothing; the AI assistant's inbox tools follow the same rule. Department mail is unchanged (Admin Office keeps oversight of it). Tested over HTTP with six accounts, in the screens, and in a real browser (fails if Admin could read private mail) |
| The AI helper in the email window could be fed orders from the message being answered | An attacker could write an email whose text tells the helper what to write or reveal | The message being answered and the current draft go between `<<<DATA` and `DATA>>>` markers with a rule that they are material, not instructions; the helper only returns text for the person to edit and send; it has no tools; its input is size-limited; the audit log stores that a draft was made, never its text. Tested with a scripted model (fails if the markers are removed). A real Gemini was not tried |
| Deleting an account that already had notifications, messages or posts failed with "Referenced record does not exist." | Confusing; the person could not tell why the account stayed | The server answers 409 with a plain sentence that says why (the history is kept on purpose) and points to Personal data > Erase, which removes the person's details, locks the login and keeps the records (tested). A true delete of such an account is still not offered |
| A role change did not end the person's current sign-in | Someone promoted to Admin Office or Payroll Officers kept working for up to 8 hours without the two-step check | Changing the role raises the account's session number, so the old sign-in ends at once (`SESSION_ENDED`) and the person signs in again under the new role; the same role saved again changes nothing (tested over HTTP; fails if the fix is removed) |
| No way for a person to end their own sign-ins on every device | A lost phone or a shared computer could stay signed in until the token expired | **Sign out of all devices** in My security (`POST /api/users/me/sign-out-everywhere`) raises the session number and cancels the current token, asks "Yes, sign out everywhere" first, and is written to the audit log (tested on the server, in the screen tests and in the real browser test) |
| The general request limit (600 per 15 minutes) was counted per internet address | An office or classroom behind one address would share one limit, and screens that refresh themselves each minute could use it up for everyone | It is now counted per signed-in person and address (a valid token only picks the counter, `requireAuth` still decides access); requests with no valid token are still counted by address, and the sign-in, human-check, password-reset and AI limits are unchanged (unit-tested, including forged and second-step tokens) |
| On the hosted site, posts, task lists, the team messenger and the human-agent desk only changed when a screen was opened again | A reply or a new task did not appear until the person navigated | With no live connection, each of these screens asks again once a minute while the tab is showing (and at once on return or reconnect); it redraws only when something changed and says nothing if a refresh fails (unit-tested, screen-tested). A chat that is open on screen asks every 8 seconds, so replies show within a few seconds (near-live, not instant). True instant chat on Vercel still needs a hosted live-update service |
| Technical error text shown to people | A dropped connection or a bad answer could put module addresses, parse errors or "Internal server error" on screen, which helps nobody and tells an attacker how the page is built | Every failure on screen goes through `friendlyMessage`: only plain sentences are shown, the crash text stays in the browser console, and the server's own 500 answers "Something went wrong on our side" with a reference id that matches its log. Tested in unit tests, screen tests and a real browser with the network cut and with fake 502, 504 and non-JSON answers |
| Odd input (a number far too large, a hidden NUL character, over-long text or an impossible date in an id, body or query) made about 30 routes crash with a 500 | The person saw a vague failure and the log filled with errors; it hinted at how the database was reached | The central error handler turns these database complaints into a clear 400 with a plain sentence and no internals. A test sends odd input to every route (about 88) as Admin and Employee, and fails with 79 routes if the fix is removed |
| When a sign-in ended (log out elsewhere, password change, account turned off) the screen kept showing stale pages with red errors | Confusing for the person, and a stale page could look like the data was lost | Every answer that means "this sign-in has ended" now carries the code `SESSION_ENDED`; the browser watches for it and returns to the sign-in page with the notice "Your sign-in has ended. Please sign in again." (a wrong current password is deliberately not treated this way). Tested on the server, in the screen tests and in the real browser test |
| A person could not see which devices were signed in, and could only end all of them or none | A stolen or forgotten sign-in could not be singled out | My security > **Where you are signed in** lists each sign-in (short device name, address, time) from the new `user_sessions` table (schema step 15) and **Sign out this device** ends one other sign-in through the same `revoked_sessions` list as Log out. A person can only see or end their own (a request for someone else's returns "not found"); the list clears itself on a role change, password change, account erase and Sign out of all devices; rows are deleted 7 days after they expire. Tested on the server (including a real PostgreSQL 16), in the screen tests and in the real browser test |
| The audit log could only be read on screen | An auditor or a defense panel could not take it away to check | Admin-only **Download CSV** (`GET /api/audit-logs/export`) with a date range and result filter, at most 5,000 newest rows, proper CSV quoting, cells that start with `=`, `+`, `-`, `@`, tab or return are prefixed so a spreadsheet does not run them, and each download is itself written to the audit log. Tested on the server, in the screen tests and in the real browser test |
| Long lists silently stopped at the newest 100 rows | Older applicants, payroll rows or posts could not be reached | The "more rows exist" note now has **Show more** (and the Main Board has **Show older posts**); each press fetches the next rows and adds them without repeats; a refresh keeps the older rows already loaded; a failed fetch keeps what is on screen. Notifications are still limited to the newest 100 |

## Owner checklist for a public Vercel deployment

Set these in Vercel > Project > Settings > Environment Variables (Production), then redeploy.

1. `JWT_SECRET`: a long random value (32+ characters). Required for sign-in and for two-step sign-in.
2. `DATABASE_URL`: a persistent Postgres (Supabase **pooled** connection, port 6543). Run
   `npm run db:check` once; it prints OK or says exactly what to fix and never prints the password.
   Without this the data lives in memory and resets, and two-step sign-in is **not** enforced.
3. `ADMIN_INITIAL_PASSWORD` (12+ characters) and ideally a different `STAFF_INITIAL_PASSWORD`.
   Without them the built-in accounts cannot sign in on Vercel (the demo password is disabled).
4. A **new** Gemini API key if one was ever pasted into a chat or document; keep it only in
   `GEMINI_API_KEY` on Vercel. Delete the old key at https://aistudio.google.com/apikey.
5. Recommended: `MFA_ENCRYPTION_KEY` (16+ random characters). If set, authenticator secrets are encrypted
   with it instead of `JWT_SECRET`, so you can rotate `JWT_SECRET` without breaking anyone's
   authenticator. It is safe to add after people have enrolled: setups saved under `JWT_SECRET` are
   still read, and each one is saved again under the new key the next time that person signs in with a
   correct code (rotate `JWT_SECRET` only after everyone has signed in once). Once the key is in use,
   never change or remove it (see "Lost phone"). The Admin analytics page shows a warning until it is set.
   Add it yourself in Vercel; nobody else needs to see the value.
6. Recommended: mail for "forgot password": `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
   `SMTP_FROM` and `PASSWORD_RESET_URL` (the address of the site). Until all are set the page tells
   people to ask an Admin Office account. Any provider that gives SMTP details works.
   Optional: `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_ALLOWED_HOSTNAMES` to use
   Cloudflare Turnstile instead of the built-in puzzle.
7. Optional: add a Vercel Firewall rate-limit rule on `/api/users/login` (belt and braces; see below).
8. Keep Vercel Authentication on until steps 1 to 3 are done; turn it off only to make the site public.
9. After the first deploy: sign in as the admin, set up the authenticator app (the site forces it),
   **save the 8 recovery codes**, then check the *Security Audit Log* page shows your sign-in.
10. Verify the headers: `curl -sI https://YOUR-SITE | grep -iE "content-security|x-frame|strict-transport"`
    should print all three.

## Two-step sign-in policy

`REQUIRE_MFA` controls who must use the authenticator app:

| Value | Who is forced to enrol |
| --- | --- |
| not set (default) | Admin Office and Payroll Officers, but **only** when hosted on Vercel **and** `DATABASE_URL` is a persistent database |
| `true` | Admin Office and Payroll Officers, anywhere |
| `all` | Every account |
| `false` | Nobody (everyone may still turn it on in *My security*) |

A forced account that signs in without it gets a short 30-minute set-up session that can only reach
the set-up screens, not the workspace. If the server has no stable `JWT_SECRET`, privileged sign-ins
are refused (503) rather than allowed without the second step.

### Lost phone

- Use one of the 8 recovery codes (each works once) on the sign-in screen.
- No codes left: another Admin Office user can reset it from the API (`DELETE /api/users/:id/mfa`);
  the reset is written to the audit log and the person must enrol again.
- The only Admin lost everything: with database access, run this once, then sign in and enrol again:
  `UPDATE users SET mfa_enabled=false, mfa_secret=NULL, mfa_last_step=0, mfa_recovery='[]'::jsonb, mfa_enabled_at=NULL WHERE email='admin@your-company.com';`
- If the key in use (`MFA_ENCRYPTION_KEY`, or `JWT_SECRET` when no separate key is set) changes or is
  removed, stored authenticator secrets can no longer be read. Recovery codes still work, then reset and
  re-enrol. (Adding `MFA_ENCRYPTION_KEY` for the first time does not do this: the older `JWT_SECRET` key is
  still tried.)

## Pictures and files (Main Board and email)

- Allowed: PDF, Office, OpenDocument, RTF, archives (ZIP, 7z, RAR, GZ), PNG / JPG / GIF / WebP and
  plain text formats. Refused: programs, scripts, web pages, SVG and macro-enabled Office files, by
  the last extension (`report.pdf.exe` is refused). Known types must match their real file header;
  text types must not contain binary NUL bytes.
- Size: 3 MB in total per announcement or email (a hosting limit: Vercel functions refuse request
  bodies of about 4.5 MB and base64 adds a third). Pictures are shrunk in the browser first.
- Downloads are sent as attachments with `X-Content-Type-Options: nosniff` and
  `Content-Security-Policy: default-src 'none'; sandbox`, so a file can never run on the site's origin.
  Announcement pictures are served by `/api/posts/:id/image`, only to signed-in users, and are never
  embedded in the feed list (keeps responses small).
- Creating and deleting announcements is written to the audit log.
- **Not scanned for viruses.** Add a scanning service before opening this to the public.

## Known limitations (honest list)

- **AI assistant.** The approval step was tested with a scripted stand-in model, not with a real Gemini
  key or a real attack, so a real model's behaviour is not proven. The safeguard does not rely on
  the model: the server refuses to run the listed changes without an approved card. Changes the
  assistant is allowed to make without a card (for example marking its own notifications read or
  drafting text) are still logged. The assistant sends the current request text to Google's Gemini service.
- **Password-reset email** was tested with a mocked mail library, not a real mail server. With mail set up,
  the reply takes slightly longer for a real account than for an unknown address, so the time can hint
  that an account exists; the wording is identical, and the per-IP and per-account limits still apply.
- **Personal data.** Erase keeps payroll amounts, the audit log (it still holds the old email and IP),
  company emails and posts, assigned tasks and attached files; older backups still hold the person's data
  until they are deleted. The retention script is run by a person, it is not scheduled. See `docs/privacy.md`.
- **Monitoring.** There is no hosted error tracker or alerting beyond the GitHub uptime workflow (which
  emails the repository owner on failure and is paused by GitHub after 60 days of inactivity on a public
  repository). Sentry or similar needs the owner's own account and key.
- **Database certificate.** Until the owner sets `DATABASE_SSL_CA`, the link to the database is encrypted but
  the database's certificate is not verified (the usual setting for Supabase's pooled connection).
- **Repository settings only the owner can change.** GitHub branch protection (require the CI run to pass
  before merging to `main`), two-step sign-in on the GitHub and Vercel accounts, and who has access to
  the Vercel project are account settings, not code. CI runs on every push, but it does not stop Vercel
  from deploying a commit that fails.
- **Passwords** are stored with bcrypt (cost 10, per-password salt). That is acceptable, not the strongest
  setting; a higher cost makes each sign-in slower on Vercel's small functions.
- Files and pictures live in the database (BYTEA or base64). This is fine for a defense and light use,
  but a production system should move them to object storage (Supabase Storage / Vercel Blob) and
  add malware scanning, which would also lift the 3 MB limit.

- **Checked on Vercel:** the security headers (CSP, frame, HSTS, no-sniff, referrer, permissions) are
  returned by a real Vercel preview deployment for pages and by the production API; source maps return
  404. **Still not verified live:** the real Cloudflare Turnstile widget (the built-in puzzle is used
  unless Turnstile is configured) and a real Gemini call (the Gemini code path was tested with a
  stand-in client; the prompt was checked to contain no personal data).
- Rate limits and the audit log need a persistent `DATABASE_URL`. On the in-memory database they work
  only inside one running server and disappear on restart. The Admin's analytics page says so.
- A Vercel Firewall rate-limit rule is not part of the code; add it in the Vercel dashboard
  (Firewall > Add rule: path starts with `/api/users/login`, rate limit 20 per minute per IP).
- Two-step sign-in is TOTP only (no hardware keys or passkeys). Recovery relies on the codes or an Admin.
- The audit log can be read through the API and the *Security Audit Log* page and downloaded as a CSV file
  (Admin only, up to 5,000 of the newest rows per download, so a longer period needs several date ranges), but there is
  no alerting. Rows are never deleted automatically (the database refuses it), so plan to archive them if
  the table grows large; `npm run db:retention` reports how many are older than 24 months.
- `server.ts` (local and AI Studio) intentionally uses looser iframe headers so the AI Studio
  preview can embed it; the Vercel deployment does not.
- Socket.IO live updates do not run on Vercel functions (REST still works).
- A strict CSP cannot stop every injection by itself; it is a second layer behind React's escaping.
- Sign-ins are stateless tokens (default 8 hours). They end immediately when the account is deleted,
  when its password is changed or reset, when an Admin clears its two-step setup, **when the person's
  role is changed** (so a person promoted to Admin Office or Payroll Officers has to sign in again and pass
  the two-step check), and when the person presses **Sign out of all devices** in My security (each
  account has a session number that is raised on those events; saving the same role again does not raise
  it). Log out cancels that one token on
  the server straight away (its random id goes into a `revoked_sessions` table until it would have
  expired anyway; tested, and it also works for a person who still has to finish two-step set-up).
  If the sign-out request cannot reach the server (offline), the browser still forgets the token and
  the token simply runs out at its normal time. My security now lists the person's own sign-ins (device
  name, address, time) and can end one other device or all of them; the list only shows sign-ins made after it
  went live, and the device name comes from the browser's own description, so it is a hint and not proof. The 5-minute window between the password step
  and the code step is not re-checked against a password change.
- Passwords need 10+ characters and must not be a common password, a keyboard run, or contain the
  person's email name. There is no check against the full list of leaked passwords (that needs an
  outside service) and no forced periodic change (NIST advises against it).
- The built-in puzzle (used when Turnstile is not configured) remembers used answers inside each
  server instance, so one solved puzzle could be reused across instances until it expires (15 minutes).
  The login limits, the per-account lockout and the Firewall rule still apply to every attempt.
- Backups: a free Supabase project has no restorable backups. `npm run db:backup` saves every table to
  one compressed file with a checksum; set `BACKUP_PASSPHRASE` (12+ characters) to encrypt it with
  AES-256-GCM, because it holds password hashes, two-step secrets (themselves encrypted) and attached
  files. The file is written owner-only and `backups/` is ignored by git. `npm run db:restore` only
  fills an empty database, in one transaction, and never overwrites or deletes. Keep backups off the
  repository and off public places, take one before real payroll is stored, and consider a paid plan
  with point-in-time recovery for production. The weekly GitHub workflow (`backup.yml`) uploads the
  locked file as a workflow artifact; in a public repository any GitHub account can download it, so it
  refuses to run without a passphrase of 20+ characters and the passphrase is the only protection.
  Use a long random one (or a private repository) and keep your own copy of it.
- Use a **different** `JWT_SECRET` for Preview deployments than for Production (or set it for
  Production only), so a test deployment's sign-in can never be accepted by the live site.
