// Save every table of the OmniWorkforce database to one file, and put it back into an EMPTY database.
//
// Why this exists: a free Supabase project has no backups that can be restored, so if the database
// were lost or damaged the only copy would be gone. This makes a copy you keep yourself.
//
// What the file holds: every row of every table, as written by the database itself (so dates, JSON,
// binary pictures and big numbers come back exactly as they were), plus a checksum so a damaged
// file is noticed instead of half-restored. It is compressed. When a passphrase is given it is also
// encrypted (AES-256-GCM), which you should always do: the file contains people's data, password
// hashes and the attachments people sent.
//
// What restore will and will not do: it only fills an EMPTY database (tables that exist but have no
// rows). It never overwrites or deletes anything, and the whole restore is one transaction, so it
// either finishes completely or changes nothing. The audit log is append-only by design, which is
// another reason restore only ever adds rows.
import crypto from "node:crypto";
import zlib from "node:zlib";

export const BACKUP_FORMAT = "omniworkforce-backup";
export const BACKUP_VERSION = 1;
export const MIN_PASSPHRASE_LENGTH = 12;

// Tables that are useless (or unsafe) to bring back: rate-limit counters, password-reset links, AI "ask first"
// cards and the signed-in devices list (all short-lived, long expired by the time anyone restores; the devices
// list also holds internet addresses that need not sit in a backup), and the schema ledger (every database writes
// its own when the app starts, so copying another's would only conflict).
export const EXCLUDED_TABLES = new Set(["rate_limit_hits", "password_reset_tokens", "ai_approvals", "user_sessions", "schema_migrations"]);

const ENCRYPTED_MAGIC = Buffer.from("OWBKENC1");
const ROWS_PER_INSERT = 200;

const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;

/** Tables to save, in an order where every table comes after the tables it points to. */
export async function listBackupTables(queryable) {
  const { rows: tableRows } = await queryable.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
  );
  const names = tableRows.map((row) => row.table_name).filter((name) => !EXCLUDED_TABLES.has(name));

  const { rows: links } = await queryable.query(
    `SELECT child.relname AS child, parent.relname AS parent
       FROM pg_constraint c
       JOIN pg_class child  ON child.oid  = c.conrelid
       JOIN pg_class parent ON parent.oid = c.confrelid
      WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`
  );
  const dependsOn = new Map(names.map((name) => [name, new Set()]));
  for (const { child, parent } of links) {
    if (child !== parent && dependsOn.has(child) && dependsOn.has(parent)) dependsOn.get(child).add(parent);
  }

  const ordered = [];
  const done = new Set();
  let remaining = [...names].sort();
  while (remaining.length) {
    const ready = remaining.filter((name) => [...dependsOn.get(name)].every((parent) => done.has(parent)));
    if (!ready.length) throw new Error(`Tables point at each other in a circle (${remaining.join(", ")}); cannot order a restore.`);
    for (const name of ready) {
      ordered.push(name);
      done.add(name);
    }
    remaining = remaining.filter((name) => !done.has(name));
  }
  return ordered;
}

const checksumOf = (tables) => crypto.createHash("sha256").update(JSON.stringify(tables)).digest("hex");

/** The primary-key columns of each table, so rows can be saved in a stable, repeatable order. */
async function primaryKeyColumns(queryable) {
  const { rows } = await queryable.query(
    `SELECT c.relname AS table_name, array_agg(a.attname::text ORDER BY k.ord) AS columns
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
       CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
      WHERE i.indisprimary
      GROUP BY c.relname`
  );
  return new Map(rows.map((row) => [row.table_name, row.columns]));
}

/**
 * Reads every table into one plain object. Rows are saved in primary-key order, so two copies of the
 * same data always come out identical.
 *
 * Pass ownConnection (the app's shared database object) to read all tables inside ONE snapshot of
 * the database: the copy is then consistent even while people keep using the app. Without it the
 * given connection is used as it is (a single client, or a test database).
 */
export async function createBackup(queryable, { now = new Date(), ownConnection = false } = {}) {
  const client = ownConnection ? await queryable.connect() : queryable;
  let inSnapshot = false;
  try {
    if (ownConnection) {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      inSnapshot = true;
    }
    const names = await listBackupTables(client);
    const keys = await primaryKeyColumns(client);
    const tables = {};
    for (const name of names) {
      const columns = keys.get(name);
      const order = columns?.length ? columns.map((column) => `t.${quote(column)}`).join(", ") : "t.ctid";
      const { rows } = await client.query(`SELECT to_jsonb(t) AS row FROM ${quote(name)} t ORDER BY ${order}`);
      tables[name] = rows.map((entry) => entry.row);
    }
    if (inSnapshot) {
      await client.query("COMMIT");
      inSnapshot = false;
    }
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: now.toISOString(),
      rowCounts: Object.fromEntries(names.map((name) => [name, tables[name].length])),
      checksum: checksumOf(tables),
      tables,
    };
  } catch (error) {
    if (inSnapshot) await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    if (ownConnection) client.release();
  }
}

/** Compresses the backup, and encrypts it too when a passphrase is given. */
export function serializeBackup(backup, { passphrase = "" } = {}) {
  const packed = zlib.gzipSync(Buffer.from(JSON.stringify(backup), "utf8"));
  if (!passphrase) return packed;
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`The backup passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(packed), cipher.final()]);
  return Buffer.concat([ENCRYPTED_MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function isEncryptedBackup(buffer) {
  return Buffer.isBuffer(buffer) && buffer.subarray(0, ENCRYPTED_MAGIC.length).equals(ENCRYPTED_MAGIC);
}

/** Opens a backup file's bytes. Throws a plain-language error when it cannot be trusted. */
export function parseBackup(buffer, { passphrase = "" } = {}) {
  let packed = buffer;
  if (isEncryptedBackup(buffer)) {
    if (!passphrase) throw new Error("This backup is encrypted. Set BACKUP_PASSPHRASE to the passphrase used when it was made.");
    const offset = ENCRYPTED_MAGIC.length;
    const salt = buffer.subarray(offset, offset + 16);
    const iv = buffer.subarray(offset + 16, offset + 28);
    const tag = buffer.subarray(offset + 28, offset + 44);
    const body = buffer.subarray(offset + 44);
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", crypto.scryptSync(passphrase, salt, 32), iv);
      decipher.setAuthTag(tag);
      packed = Buffer.concat([decipher.update(body), decipher.final()]);
    } catch {
      throw new Error("Could not open the backup: wrong passphrase, or the file is damaged.");
    }
  }

  let backup;
  try {
    backup = JSON.parse(zlib.gunzipSync(packed).toString("utf8"));
  } catch {
    throw new Error("This file is not an OmniWorkforce backup (or it is damaged).");
  }
  if (backup?.format !== BACKUP_FORMAT) throw new Error("This file is not an OmniWorkforce backup.");
  if (backup.version !== BACKUP_VERSION) {
    throw new Error(`This backup is version ${backup.version}; this program reads version ${BACKUP_VERSION}.`);
  }
  if (!backup.tables || typeof backup.tables !== "object") throw new Error("The backup has no tables in it.");
  if (checksumOf(backup.tables) !== backup.checksum) {
    throw new Error("The backup's checksum does not match: the file was changed or damaged. Nothing was restored.");
  }
  return backup;
}

/** Which tables in the target already hold rows (a restore must not touch those). */
export async function findNonEmptyTables(queryable, names) {
  const full = [];
  for (const name of names) {
    const { rows } = await queryable.query(`SELECT EXISTS (SELECT 1 FROM ${quote(name)}) AS has_rows`);
    if (rows[0]?.has_rows) full.push(name);
  }
  return full;
}

/**
 * Puts a backup into an empty database, all or nothing.
 * @param client one connection (not a pool): the restore is a single transaction on it
 * @returns { restored: { table: rowCount } }
 */
export async function restoreBackup(client, backup) {
  const targetTables = await listBackupTables(client);
  const inFile = Object.keys(backup.tables);
  const missing = inFile.filter((name) => !targetTables.includes(name));
  if (missing.length) {
    throw new Error(`The database has no table named ${missing.join(", ")}. Start the app once against it so its tables are created, then restore.`);
  }

  const notEmpty = await findNonEmptyTables(client, targetTables.filter((name) => inFile.includes(name)));
  if (notEmpty.length) {
    throw new Error(
      `This database already has data (${notEmpty.join(", ")}). A restore only fills an empty database and never overwrites. ` +
        "Point DATABASE_URL at a new, empty database (tables created, no rows) and try again."
    );
  }

  const restored = {};
  await client.query("BEGIN");
  try {
    for (const name of targetTables) {
      const rows = backup.tables[name];
      if (!Array.isArray(rows)) continue;
      for (let start = 0; start < rows.length; start += ROWS_PER_INSERT) {
        const chunk = rows.slice(start, start + ROWS_PER_INSERT);
        // The database turns each JSON row back into its own column types.
        await client.query(
          `INSERT INTO ${quote(name)} SELECT * FROM jsonb_populate_recordset(NULL::${quote(name)}, $1::jsonb)`,
          [JSON.stringify(chunk)]
        );
      }
      restored[name] = rows.length;
    }

    // Numbered columns carry on from the highest restored number, so the next new record does not clash.
    const { rows: counters } = await client.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND column_default LIKE 'nextval(%'`
    );
    for (const { table_name: table, column_name: column } of counters) {
      if (!targetTables.includes(table)) continue;
      await client.query(
        `SELECT setval(pg_get_serial_sequence($1, $2),
                       GREATEST((SELECT COALESCE(MAX(${quote(column)}), 0) FROM ${quote(table)}), 1),
                       (SELECT COUNT(*) > 0 FROM ${quote(table)}))`,
        [quote(table), column]
      );
    }

    // Prove the copy is complete before keeping it.
    for (const name of Object.keys(restored)) {
      const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM ${quote(name)}`);
      if (rows[0].n !== restored[name]) throw new Error(`Table ${name} has ${rows[0].n} rows after restore, expected ${restored[name]}.`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
  return { restored };
}
