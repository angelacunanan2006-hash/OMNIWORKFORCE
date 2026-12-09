# OmniWorkforce

Referral, ATS recruitment, messaging, main board and payroll management for a BPO. React 19 + Vite
on the front, Express on the back, PostgreSQL (Supabase) for data, Google Gemini for the analytics
briefing. Runs on Vercel and in Google AI Studio.

> There are **no default accounts on a hosted deployment**. The owner sets the first admin password
> in the hosting dashboard (see [Deploy on Vercel](#deploy-on-vercel)). Demo accounts exist only
> when you run the app locally without a database.

## Run it locally

```bash
bun install            # or: npm install
cp .env.example .env   # all values are optional locally
npm run dev            # http://localhost:3000 (uses an in-memory database, resets on restart)
npm test               # unit + integration tests
npm run lint           # type check
npm run build          # production build into dist/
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
   | `MFA_ENCRYPTION_KEY` | Separate 32+ character key for authenticator data | Recommended |
   | `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_ALLOWED_HOSTNAMES` | Cloudflare Turnstile instead of the built-in puzzle | Optional |
   | `SMTP_*`, `PASSWORD_RESET_URL` | Outgoing mail for "forgot password" | Optional |

   Full list and comments: [`.env.example`](.env.example). Run `npm run db:check` once; it says
   whether the database is reachable without printing the password.
4. Deploy, sign in to the seeded Admin Office account (its email is in
   `backend/config/bootstrapDemo.js`) with `ADMIN_INITIAL_PASSWORD`, and finish the two-step set-up
   the site forces. Then create your real admin accounts and retire the seeded one. **Save the 8 recovery codes.**

The database tables are created and updated automatically on start (`backend/config/supabase-schema.sql`,
safe to run repeatedly). The files in `backend/config/migrations/` are the same changes, for
running by hand in the Supabase SQL editor on an older database.

## Who can do what

| | Admin Office | Recruiters & HR | Recruitment | Payroll Officers | Agent/Employee |
| --- | :-: | :-: | :-: | :-: | :-: |
| Post announcements | ✅ | ✅ | ❌ | ✅ | ❌ |
| Users & profiles | ✅ | ✅ | ❌ | ❌ | ❌ |
| Applicants (view / advance) | ✅ | ✅ | view only | ❌ | ❌ |
| Applicants (delete) | ✅ | ❌ | ❌ | ❌ | ❌ |
| Job postings (view / manage) | ✅ / ✅ | ✅ / ❌ | ✅ / ❌ | ❌ | ❌ |
| Payroll, payroll runs, payslips | ✅ | ❌ | ❌ | ✅ | ❌ |
| Own paid payslips | ❌ | own | own | ❌ | own |
| Messages, department email, notifications | ✅ | ✅ | ✅ | ✅ | ✅ |
| Security audit log | ✅ | ❌ | ❌ | ❌ | ❌ |

Roles are checked on the server for every request; identity always comes from the verified token,
never from the request body.

## Security in short

Details, owner checklist and an honest list of limits: [`docs/security.md`](docs/security.md).

- Passwords hashed with bcrypt; 10+ characters, common and guessable ones refused.
- Human check on sign-in (built-in puzzle or Cloudflare Turnstile), per-account lockout
  (4 wrong passwords → 15 minutes) and shared, database-backed rate limits.
- Authenticator-app two-step sign-in with single-use recovery codes, required for Admin Office and
  Payroll Officers on a persistent database.
- Sign-ins end at once when a password changes or an Admin resets two-step; deleted or demoted
  accounts lose access on the next request.
- Append-only audit log of sign-ins and of who viewed or changed people and payroll data
  (Admin-only page; the database refuses edits and deletes).
- Strict security headers (CSP, frame, HSTS, no-sniff) and no source maps in production.
- If `DATABASE_URL` is set but unreachable, a hosted deployment refuses requests (503) instead of
  quietly switching to an empty temporary database.

## Project layout

```
api/index.js        Vercel serverless entry (Express app)
server.ts           Local / AI Studio server (adds Socket.IO live updates)
backend/            routes → controllers → models, plus services/ (MFA, audit, rate limits, analytics)
backend/config/     schema, migrations, database connection, first-run seed policy
src/                React app (components, hooks, utils)
scripts/            check-database.mjs
docs/security.md    Security notes and owner checklist
.github/workflows/  CI: type check, tests, build, no-source-maps check
```

## Tests

`npm test` runs the unit tests and an end-to-end test of the real Express app over HTTP (sign-in,
two-step login, lockout, session ending, audit trail, rate limits). Set `TEST_DATABASE_URL` to run
the same tests against a real PostgreSQL. GitHub Actions runs everything on each push.
