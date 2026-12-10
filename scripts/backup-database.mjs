#!/usr/bin/env node
/**
 * Saves a copy of the whole database to one file you keep yourself.
 *   npm run db:backup
 *   BACKUP_PASSPHRASE="a long passphrase you will remember" npm run db:backup     (recommended)
 *
 * The database address comes from DATABASE_URL (your .env file or the environment). It is never
 * printed. The file is written to ./backups with owner-only permissions. Keep it somewhere private:
 * it holds people's data, password hashes and the files people attached.
 *
 * --require-passphrase   refuse to write an unlocked file (the scheduled GitHub backup uses this)
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const outDir = path.resolve(outIndex >= 0 && args[outIndex + 1] ? args[outIndex + 1] : "backups");
const allowDemo = args.includes("--allow-demo");
const requirePassphrase = args.includes("--require-passphrase");
const passphrase = process.env.BACKUP_PASSPHRASE || "";

const fail = (message) => {
  console.error(`\nFAILED: ${message}`);
  process.exit(1);
};

console.log("OmniWorkforce database backup\n");

const { default: db, ensureDatabaseReady } = await import("../backend/config/db.js");
const { createBackup, serializeBackup, MIN_PASSPHRASE_LENGTH } = await import("../backend/services/databaseBackup.js");

if (requirePassphrase && !passphrase) {
  fail("This run needs BACKUP_PASSPHRASE (a long passphrase) so the file is locked. Nothing was saved.");
}
if (passphrase && passphrase.length < MIN_PASSPHRASE_LENGTH) {
  fail(`BACKUP_PASSPHRASE must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
}

try {
  process.env.ALLOW_EMBEDDED_FALLBACK = "false";
  await ensureDatabaseReady();
  if (db.isEmbedded && !allowDemo) {
    fail("DATABASE_URL is missing or could not be reached, so there is only the temporary demo database. Nothing worth saving. Check it with: npm run db:check");
  }

  const backup = await createBackup(db, { ownConnection: true });
  if (!Object.keys(backup.tables).length && !allowDemo) {
    fail("This database has no OmniWorkforce tables yet (has the app ever run against it?). Nothing to save.");
  }
  const bytes = serializeBackup(backup, { passphrase });

  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const stamp = backup.createdAt.replace(/[:.]/g, "-");
  const file = path.join(outDir, `omniworkforce-backup-${stamp}${passphrase ? ".enc" : ""}.json.gz`);
  fs.writeFileSync(file, bytes, { mode: 0o600 });

  const rows = Object.values(backup.rowCounts).reduce((sum, n) => sum + n, 0);
  console.log(`  Saved ${Object.keys(backup.rowCounts).length} tables, ${rows} rows`);
  console.log(`  File:  ${file}  (${(bytes.length / 1024).toFixed(1)} KB)`);
  console.log(`  Locked with a passphrase: ${passphrase ? "yes" : "NO"}`);
  if (!passphrase) {
    console.log("\n  WARNING: this file is not encrypted. Anyone who gets it can read the data inside.");
    console.log("           Set BACKUP_PASSPHRASE and run again, or keep the file somewhere very private.");
  }
  console.log("\nTo put it back into a NEW, EMPTY database:  npm run db:restore -- <file> --yes");
  process.exit(0);
} catch (error) {
  fail(error.message);
}
