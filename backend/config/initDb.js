import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import db from "./db.js";
import { checkSchemaVersion, recordSchemaSteps } from "./schemaVersion.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Now reads supabase-schema.sql (Postgres) instead of the old schema.sql
// (SQLite) — the SQLite one is no longer used by any code, kept only as
// a historical reference of the pre-migration schema.
// Creates every table (and upgrades older ones) on whatever connection it is given. Start-up uses the
// shared database; the restore test uses a second, empty one.
export async function applySchema(queryable = db) {
  const schema = fs.readFileSync(path.join(__dirname, "supabase-schema.sql"), "utf8");
  // pg's .query() can run a whole multi-statement SQL string in one call,
  // same as better-sqlite3's .exec() did — no per-statement looping needed.
  await queryable.query(schema);
  // Idempotently upgrade existing persisted databases
  await queryable.query(`
    ALTER TABLE reactions DROP CONSTRAINT IF EXISTS reactions_type_check;
    ALTER TABLE reactions ADD CONSTRAINT reactions_type_check
      CHECK (type IN ('like', 'love', 'celebrate', 'insightful', 'support', 'fire'));
    ALTER TABLE emails ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE agent_tasks DROP CONSTRAINT IF EXISTS agent_tasks_category_check;
    ALTER TABLE agent_tasks ADD CONSTRAINT agent_tasks_category_check
      CHECK (category IN ('Customer Queue', 'Quality & Coaching', 'Training & Compliance', 'Back-office', 'Scheduling',
                          'Recruitment & Hiring', 'Payroll & Benefits', 'HR & People Ops', 'Operations & Admin'));
  `);
  // A database upgraded by a later release than this code (for example after a rollback) is worth a loud line.
  const before = await checkSchemaVersion(queryable);
  if (before.newer) {
    console.warn(
      JSON.stringify({ level: "warn", event: "schema.newer_than_code", databaseVersion: before.version, codeVersion: before.expected })
    );
  }
  await recordSchemaSteps(queryable);
}

export async function initDb() {
  await applySchema(db);
  console.log("Database tables ready.");
}
