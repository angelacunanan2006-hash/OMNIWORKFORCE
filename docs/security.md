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
| Application > Storage | Sign-in token | Kept in memory only, never in storage |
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
5. Optional: `MFA_ENCRYPTION_KEY` (16+ random characters). If set, authenticator secrets are encrypted
   with it instead of `JWT_SECRET`, so you can rotate `JWT_SECRET` without breaking anyone's
   authenticator. Do not change it afterwards (see "Lost phone").
6. Optional: `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_ALLOWED_HOSTNAMES` to use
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
- If `MFA_ENCRYPTION_KEY` (or `JWT_SECRET` when no separate key is set) changes, stored authenticator
  secrets can no longer be read. Recovery codes still work, then reset and re-enrol.

## Known limitations (honest list)

- **Not verified on a live Vercel deployment:** that Vercel applies the `vercel.json` security
  headers (they were tested on a local copy served with the same header values, with no CSP
  violations), the real Cloudflare Turnstile widget, and a real Gemini call (the Gemini code path
  was tested with a stand-in client; the prompt was checked to contain no personal data).
- Rate limits and the audit log need a persistent `DATABASE_URL`. On the in-memory database they work
  only inside one running server and disappear on restart. The Admin's analytics page says so.
- A Vercel Firewall rate-limit rule is not part of the code; add it in the Vercel dashboard
  (Firewall > Add rule: path starts with `/api/users/login`, rate limit 20 per minute per IP).
- Two-step sign-in is TOTP only (no hardware keys or passkeys). Recovery relies on the codes or an Admin.
- The audit log can be read through the API and the *Security Audit Log* page, but there is no export
  or alerting. Rows are never deleted automatically, so plan to archive them if the table grows large.
- `server.ts` (local and AI Studio) intentionally uses looser iframe headers so the AI Studio
  preview can embed it; the Vercel deployment does not.
- Socket.IO live updates do not run on Vercel functions (REST still works).
- A strict CSP cannot stop every injection by itself; it is a second layer behind React's escaping.
- Authentication tokens are stateless: a signed-in session cannot be revoked before it expires
  (default 8 hours), although deleted or demoted accounts are rejected on the next request.
