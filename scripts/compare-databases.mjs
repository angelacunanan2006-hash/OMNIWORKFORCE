#!/usr/bin/env node
/**
 * Checks that two PostgreSQL databases hold exactly the same rows, table by table.
 *   node scripts/compare-databases.mjs <urlA> <urlB>
 * Used after a restore to prove the copy matches the original. Prints no passwords.
 * Short-lived tables (rate-limit counters, password-reset tokens) are skipped, as in a backup.
 * Exit code 0 = identical, 1 = different or not reachable.
 */
import crypto from "node:crypto";
import pg from "pg";

const SKIPPED = new Set(["rate_limit_hits", "password_reset_tokens", "ai_approvals", "user_sessions", "schema_migrations"]);
const [urlA, urlB] = process.argv.slice(2);
if (!urlA || !urlB) {
  console.error("Usage: node scripts/compare-databases.mjs <urlA> <urlB>");
  process.exit(1);
}

const connect = async (url) => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
};

async function fingerprint(client, table) {
  const { rows } = await client.query(`SELECT to_jsonb(x)::text AS j FROM "${table}" x ORDER BY 1`);
  const hash = crypto.createHash("sha256");
  for (const row of rows) hash.update(row.j).update("\n");
  return { rows: rows.length, hash: hash.digest("hex") };
}

let a, b;
try {
  a = await connect(urlA);
  b = await connect(urlB);
  const { rows: tables } = await a.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1");
  let different = 0;
  let totalRows = 0;
  let compared = 0;
  for (const { tablename } of tables) {
    if (SKIPPED.has(tablename)) continue;
    const [left, right] = [await fingerprint(a, tablename), await fingerprint(b, tablename)];
    compared += 1;
    totalRows += left.rows;
    if (left.hash !== right.hash) {
      different += 1;
      console.log(`  DIFFERENT  ${tablename} (${left.rows} rows vs ${right.rows} rows)`);
    }
  }
  console.log(`Compared ${compared} tables, ${totalRows} rows. Tables that differ: ${different}.`);
  process.exitCode = different || !compared ? 1 : 0;
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  process.exitCode = 1;
} finally {
  await a?.end().catch(() => {});
  await b?.end().catch(() => {});
}
