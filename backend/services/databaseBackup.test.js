/**
 * Backup and restore of the whole database. Uses the real tables and the real demo data, saves them,
 * and restores into a second, empty database.
 *
 * By default both databases are the built-in in-memory ones. Set TEST_DATABASE_URL to a real
 * PostgreSQL server and the first one is that server's database, and every "empty database" is a
 * brand-new database created (and dropped afterwards) on the same server, so the same checks run
 * on real PostgreSQL (CI does this).
 *
 * Run: node --test backend/services/databaseBackup.test.js
 */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

const REAL_URL = (process.env.TEST_DATABASE_URL || "").trim();
if (REAL_URL) process.env.DATABASE_URL = REAL_URL;
else delete process.env.DATABASE_URL; // the built-in database, never a real one
delete process.env.VERCEL;
delete process.env.ADMIN_INITIAL_PASSWORD;
delete process.env.STAFF_INITIAL_PASSWORD;

const { default: db, ensureDatabaseReady } = await import("../config/db.js");
const { applySchema } = await import("../config/initDb.js");
const { bootstrapDatabase } = await import("../config/bootstrapDemo.js");
const backupLib = await import("./databaseBackup.js");
const { createBackup, serializeBackup, parseBackup, restoreBackup, listBackupTables, findNonEmptyTables, isEncryptedBackup, EXCLUDED_TABLES } = backupLib;

const cleanups = [];
after(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup().catch(() => {});
});

/** A second, empty database with the same tables, shaped like the app's own connection object. */
async function emptyDatabase() {
  if (REAL_URL) return emptyRealDatabase();
  const pglite = new PGlite();
  await pglite.waitReady;
  const client = {
    query: async (sql, params) => {
      const statements = sql.replace(/--[^\n]*/g, "").split(";").map((s) => s.trim()).filter(Boolean);
      if ((!params || !params.length) && statements.length > 1) {
        await pglite.exec(sql);
        return { rows: [], rowCount: 0 };
      }
      const result = await pglite.query(sql, params);
      return { rows: result.rows || [], rowCount: result.rows?.length ?? 0 };
    },
  };
  await applySchema(client);
  return client;
}

/** A brand-new database on the same PostgreSQL server, dropped when the tests finish. */
async function emptyRealDatabase() {
  const name = `owbk_${crypto.randomBytes(5).toString("hex")}`;
  const adminUrl = new URL(REAL_URL);
  const admin = new pg.Client({ connectionString: adminUrl.href });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);

  const targetUrl = new URL(REAL_URL);
  targetUrl.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: targetUrl.href });
  await client.connect();
  await applySchema(client);

  cleanups.push(async () => {
    await client.end().catch(() => {});
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  });
  return client;
}

let original;

before(async () => {
  await ensureDatabaseReady();
  await bootstrapDatabase();
  // Things the demo data does not cover: a stored file (binary), and a sample with awkward text.
  const { rows: posts } = await db.query("SELECT id FROM posts ORDER BY id LIMIT 1");
  await db.query(
    "INSERT INTO post_attachments (post_id, file_name, mime_type, size_bytes, data) VALUES ($1, $2, $3, $4, $5)",
    [posts[0].id, "report \"Q1\" 'final'.pdf", "application/pdf", 6, Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff])]
  );
  original = await createBackup(db);
});

test("the backup lists every table, skips short-lived ones, and puts parents before children", async () => {
  const names = await listBackupTables(db);
  assert.ok(names.length >= 18, `only ${names.length} tables found`);
  for (const skipped of EXCLUDED_TABLES) assert.ok(!names.includes(skipped), `${skipped} should not be saved`);
  const at = (name) => names.indexOf(name);
  assert.ok(at("users") < at("emails"));
  assert.ok(at("users") < at("posts"));
  assert.ok(at("posts") < at("reactions"));
  assert.ok(at("posts") < at("post_attachments"));
  assert.ok(at("payroll_runs") < at("payslips"));
  assert.ok(at("conversations") < at("messages"));
  assert.ok(original.rowCounts.users >= 5);
  assert.ok(original.rowCounts.audit_logs >= 0);
});

test("a saved copy restored into an empty database is identical, table by table", async () => {
  const file = serializeBackup(original);
  const reopened = parseBackup(file);
  const target = await emptyDatabase();

  const { restored } = await restoreBackup(target, reopened);
  assert.deepEqual(restored, original.rowCounts);

  const again = await createBackup(target);
  assert.deepEqual(again.rowCounts, original.rowCounts);
  for (const table of Object.keys(original.tables)) {
    assert.deepEqual(again.tables[table], original.tables[table], `table ${table} must come back exactly`);
  }
  assert.equal(again.checksum, original.checksum, "every value in every table must come back exactly");
});

test("a backup taken in one snapshot has the same content, and rows come out in primary-key order", async () => {
  const snapshot = await createBackup(db, { ownConnection: true });
  assert.deepEqual(snapshot.rowCounts, original.rowCounts);
  const ids = snapshot.tables.users.map((row) => Number(row.id));
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
  const logIds = snapshot.tables.audit_logs.map((row) => Number(row.id));
  assert.deepEqual(logIds, [...logIds].sort((a, b) => a - b));
});

test("files, dates, JSON and awkward text survive the round trip", async () => {
  const target = await emptyDatabase();
  await restoreBackup(target, parseBackup(serializeBackup(original)));

  const stored = await target.query("SELECT file_name, mime_type, data FROM post_attachments");
  assert.equal(stored.rows.length, 1);
  assert.equal(stored.rows[0].file_name, "report \"Q1\" 'final'.pdf");
  assert.deepEqual([...stored.rows[0].data], [0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);

  const mail = await target.query("SELECT attachments FROM emails WHERE jsonb_array_length(attachments) > 0 LIMIT 1");
  assert.ok(mail.rows[0].attachments[0].data.length > 10, "email attachments (JSON with base64) come back");
});

test("after a restore the next new record gets a fresh number instead of clashing", async () => {
  const target = await emptyDatabase();
  await restoreBackup(target, parseBackup(serializeBackup(original)));
  const before = await target.query("SELECT MAX(id)::int AS top FROM users");
  const added = await target.query(
    "INSERT INTO users (email, role, password, password_claimed) VALUES ('new.person@example.com', 'Agent/Employee', 'x', false) RETURNING id"
  );
  assert.equal(Number(added.rows[0].id), before.rows[0].top + 1);
});

test("a restore refuses a database that already has data, and changes nothing in it", async () => {
  const target = await emptyDatabase();
  await restoreBackup(target, parseBackup(serializeBackup(original)));
  const names = Object.keys(original.tables);
  assert.ok((await findNonEmptyTables(target, names)).includes("users"));

  await assert.rejects(() => restoreBackup(target, original), /already has data/);
  const { rows } = await target.query("SELECT COUNT(*)::int AS n FROM users");
  assert.equal(rows[0].n, original.rowCounts.users);
});

test("a restore that fails halfway leaves the database empty (all or nothing)", async () => {
  const target = await emptyDatabase();
  const broken = structuredClone(original);
  // An email "sent" by a person who does not exist: the database refuses it.
  broken.tables.emails.push({ ...broken.tables.emails[0], id: 999999, sender_id: 987654321 });
  await assert.rejects(() => restoreBackup(target, broken));
  const { rows } = await target.query("SELECT COUNT(*)::int AS n FROM users");
  assert.equal(rows[0].n, 0, "users restored before the failure must be rolled back");
});

test("a backup with a table the database does not have is refused with a helpful message", async () => {
  const target = await emptyDatabase();
  const odd = structuredClone(original);
  odd.tables.made_up_table = [{ id: 1 }];
  await assert.rejects(() => restoreBackup(target, odd), /no table named made_up_table/);
});

test("a passphrase encrypts the file, and only that passphrase opens it", () => {
  const passphrase = "correct horse battery staple";
  const file = serializeBackup(original, { passphrase });
  assert.equal(isEncryptedBackup(file), true);
  assert.equal(isEncryptedBackup(serializeBackup(original)), false);
  // nothing readable inside the encrypted file
  assert.ok(!file.toString("latin1").includes("omniworkforce.ph"));

  assert.equal(parseBackup(file, { passphrase }).checksum, original.checksum);
  assert.throws(() => parseBackup(file), /encrypted/);
  assert.throws(() => parseBackup(file, { passphrase: "a different long passphrase" }), /wrong passphrase/);
  assert.throws(() => serializeBackup(original, { passphrase: "short" }), /at least 12 characters/);
});

test("a changed or damaged file is noticed", () => {
  const passphrase = "correct horse battery staple";
  const encrypted = serializeBackup(original, { passphrase });
  encrypted[encrypted.length - 5] ^= 0xff;
  assert.throws(() => parseBackup(encrypted, { passphrase }), /wrong passphrase, or the file is damaged/);

  const tampered = structuredClone(original);
  tampered.tables.users[0].email = "attacker@example.com"; // checksum no longer matches
  assert.throws(() => parseBackup(serializeBackup(tampered)), /checksum does not match/);

  assert.throws(() => parseBackup(Buffer.from("not a backup at all")), /not an OmniWorkforce backup/);
});
