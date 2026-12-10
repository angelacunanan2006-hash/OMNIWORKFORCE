#!/usr/bin/env node
/**
 * Data-retention clean-up. By default it only REPORTS what it would do.
 *   npm run db:retention              show what each rule matches (changes nothing)
 *   npm run db:retention -- --apply   actually do it (take a backup first: npm run db:backup)
 *
 * The database address comes from DATABASE_URL (never printed). Rules and their periods are in
 * backend/services/retention.js and explained in docs/privacy.md.
 */
import "dotenv/config";

const apply = process.argv.includes("--apply");
const allowDemo = process.argv.includes("--allow-demo");
const fail = (message) => {
  console.error(`\nFAILED: ${message}`);
  process.exit(1);
};

console.log(`OmniWorkforce retention clean-up (${apply ? "APPLYING CHANGES" : "report only, nothing is changed"})\n`);

try {
  process.env.ALLOW_EMBEDDED_FALLBACK = "false";
  const { default: db, ensureDatabaseReady } = await import("../backend/config/db.js");
  await ensureDatabaseReady();
  if (db.isEmbedded && !allowDemo) {
    fail("DATABASE_URL is missing or could not be reached, so there is only the temporary demo database. Check it with: npm run db:check");
  }
  const { initDb } = await import("../backend/config/initDb.js");
  await initDb();
  const { runRetention } = await import("../backend/services/retention.js");
  const results = await runRetention({ apply });
  for (const row of results) {
    const state = row.reportOnly ? "report " : apply ? "applied" : "would  ";
    const number = row.reportOnly ? row.matched : apply ? row.changed : row.matched;
    console.log(`  ${state} ${String(number).padStart(6)}  ${row.description}`);
  }
  console.log(apply ? "\nDone. Rules marked 'report' never change data." : "\nNothing was changed. Run again with --apply to do the rules that are not report-only.");
  process.exit(0);
} catch (error) {
  fail(error.message);
}
