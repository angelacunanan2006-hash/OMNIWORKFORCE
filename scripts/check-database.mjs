#!/usr/bin/env node
/**
 * Checks that DATABASE_URL points at a working, persistent Postgres this app can use.
 *   npm run db:check
 * Prints no secrets. Exit code 0 = ready, 1 = problem.
 */
import "dotenv/config";

const raw = (process.env.DATABASE_URL || "").trim().replace(/^["']|["']$/g, "").trim();
const ok = (msg) => console.log(`  OK    ${msg}`);
const warn = (msg) => console.log(`  WARN  ${msg}`);
const fail = (msg) => {
  console.log(`  FAIL  ${msg}`);
  process.exitCode = 1;
};

console.log("OmniWorkforce database check\n");

let url;
try {
  url = new URL(raw);
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error("not a postgres URL");
} catch {
  fail("DATABASE_URL is missing or is not a postgres:// URL. The app would use the temporary in-memory demo database.");
  process.exit(1);
}
ok(`URL looks valid (host ${url.hostname}, port ${url.port || "5432"}, user ${decodeURIComponent(url.username)})`);

if (/\.supabase\.co$/i.test(url.hostname) && url.hostname.startsWith("db.")) {
  warn("This is Supabase's DIRECT connection. Serverless platforms such as Vercel exhaust it quickly; use the pooled \"Transaction pooler\" URL (host ...pooler.supabase.com, port 6543).");
}
if (url.port === "6543") ok("Uses the pooled port 6543 (right choice for Vercel).");
if (/^\[?(your-)?password\]?$/i.test(decodeURIComponent(url.password)) || /\[YOUR-PASSWORD\]/i.test(raw)) {
  fail("The URL still contains the [YOUR-PASSWORD] placeholder.");
}

const { default: db, ensureDatabaseReady } = await import("../backend/config/db.js");
process.env.ALLOW_EMBEDDED_FALLBACK = "false";
try {
  await ensureDatabaseReady();
  if (db.isEmbedded) {
    fail("Could not reach the database, so the app silently used the temporary in-memory one. Check the host, password and network access.");
    process.exit(1);
  }
  const { rows } = await db.query("SELECT version() AS v, current_database() AS d");
  ok(`Connected to database "${rows[0].d}" (${String(rows[0].v).split(" on ")[0]})`);

  const { initDb } = await import("../backend/config/initDb.js");
  await initDb();
  const tables = ["users", "payslips", "audit_logs", "rate_limit_hits"];
  for (const t of tables) {
    const { rows: r } = await db.query("SELECT to_regclass($1) AS t", [`public.${t}`]);
    r[0].t ? ok(`Table ${t} is ready`) : fail(`Table ${t} is missing`);
  }
  const { rows: trg } = await db.query("SELECT count(*)::int AS n FROM pg_trigger WHERE tgname LIKE 'audit_logs_no_%'");
  trg[0].n >= 2 ? ok("Audit log is append-only (tamper-protection triggers installed)") : fail("Audit log protection triggers are missing");
  const { checkSchemaVersion } = await import("../backend/config/schemaVersion.js");
  const schema = await checkSchemaVersion(db);
  if (schema.newer) {
    warn(`Database is on schema step ${schema.version} but this code only knows up to ${schema.expected}. It was upgraded by a newer release; run the newer code, or expect missing features.`);
  } else if (schema.ok) {
    ok(`Schema is up to date (step ${schema.version} of ${schema.expected})`);
  } else {
    fail(`Schema step is ${schema.version}, expected ${schema.expected}`);
  }
  const { rows: u } = await db.query("SELECT count(*)::int AS n FROM users");
  ok(`${u[0].n} user account(s) stored`);
  console.log("\nThe database is persistent and ready. Data will survive restarts.");
} catch (error) {
  fail(`Database error: ${error.message}`);
}
process.exit(process.exitCode || 0);
