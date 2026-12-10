#!/usr/bin/env node
/**
 * Puts a backup file into a NEW, EMPTY database. It never overwrites a database that has data.
 *   npm run db:restore -- backups/omniworkforce-backup-....json.gz          (shows what would happen)
 *   npm run db:restore -- backups/omniworkforce-backup-....json.gz --yes    (does it)
 *   BACKUP_PASSPHRASE="..." npm run db:restore -- <file> --yes              (for an encrypted backup)
 *
 * DATABASE_URL (your .env file or the environment) must point at the database to fill. Its address
 * is never printed. Do this BEFORE starting the app against that database for the first time,
 * otherwise the app fills it with its own demo accounts and the restore will refuse.
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith("--"));
const confirmed = args.includes("--yes");
const allowDemo = args.includes("--allow-demo");
const passphrase = process.env.BACKUP_PASSPHRASE || "";

const fail = (message) => {
  console.error(`\nFAILED: ${message}`);
  process.exit(1);
};

console.log("OmniWorkforce database restore\n");
if (!file) fail("Give the backup file: npm run db:restore -- <file> [--yes]");
if (!fs.existsSync(file)) fail(`File not found: ${path.resolve(file)}`);

const { default: db, ensureDatabaseReady } = await import("../backend/config/db.js");
const { applySchema } = await import("../backend/config/initDb.js");
const { parseBackup, restoreBackup, listBackupTables, findNonEmptyTables } = await import("../backend/services/databaseBackup.js");

try {
  const backup = parseBackup(fs.readFileSync(file), { passphrase });
  const total = Object.values(backup.rowCounts).reduce((sum, n) => sum + n, 0);
  console.log(`  Backup made ${backup.createdAt}: ${Object.keys(backup.tables).length} tables, ${total} rows. Checksum OK.`);

  process.env.ALLOW_EMBEDDED_FALLBACK = "false";
  await ensureDatabaseReady();
  if (db.isEmbedded && !allowDemo) {
    fail("DATABASE_URL is missing or could not be reached, so there is only the temporary demo database. Check it with: npm run db:check");
  }

  // Creates any missing tables. Adds no rows.
  await applySchema(db);
  const full = await findNonEmptyTables(db, (await listBackupTables(db)).filter((name) => name in backup.tables));
  if (full.length) {
    fail(`This database already has data (${full.join(", ")}). A restore only fills an empty database and never overwrites. Use a new, empty database.`);
  }
  console.log("  Target database is empty: ready to restore.");

  if (!confirmed) {
    console.log("\nNothing was changed. Run again with --yes to restore.");
    process.exit(0);
  }

  const client = await db.connect();
  try {
    const { restored } = await restoreBackup(client, backup);
    const rows = Object.values(restored).reduce((sum, n) => sum + n, 0);
    console.log(`\n  Restored ${Object.keys(restored).length} tables, ${rows} rows, all in one step.`);
    console.log("  Every table was counted again after the copy and matches the backup.");
  } finally {
    client.release?.();
  }
  console.log("\nDone. Start the app against this database as usual.");
  process.exit(0);
} catch (error) {
  fail(error.message);
}
