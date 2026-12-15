import { poolSslSettings } from "./database-ssl.js";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";
import "dotenv/config";
import { cleanDatabaseUrl, explainBadDatabaseUrl, isValidPostgresUrl } from "./database-url.js";

const { Pool } = pg;

function createEmbeddedDb() {
  // Embedded in-memory PostgreSQL (PGlite WASM) so the full SQL schema,
  // constraints, transactions, and queries run without an external database.
  const pglite = new PGlite();
  let lockChain = Promise.resolve();

  const isMultiStatementScript = (sql, params) => {
    if (params && params.length > 0) return false;
    const stripped = sql.replace(/--[^\n]*/g, "").trim();
    const statements = stripped
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    return statements.length > 1;
  };

  const runQuery = async (sql, params) => {
    await pglite.waitReady;
    if (isMultiStatementScript(sql, params)) {
      await pglite.exec(sql);
      return { rows: [], rowCount: 0 };
    }
    const result = await pglite.query(sql, params);
    const rows = result.rows || [];
    const rowCount =
      typeof result.affectedRows === "number" ? result.affectedRows : rows.length;
    return { rows, rowCount };
  };

  const acquireClient = async () => {
    let releaseLock;
    const nextLock = new Promise((resolve) => {
      releaseLock = resolve;
    });
    const prevLock = lockChain;
    lockChain = lockChain.then(() => nextLock);
    await prevLock;

    let released = false;
    return {
      query: (sql, params) => runQuery(sql, params),
      release: () => {
        if (!released) {
          released = true;
          releaseLock();
        }
      },
    };
  };

  return {
    isEmbedded: true,
    query: async (sql, params) => {
      const client = await acquireClient();
      try {
        return await client.query(sql, params);
      } finally {
        client.release();
      }
    },
    connect: () => acquireClient(),
    on: () => {},
  };
}

let activeDb = null;
let readyPromise = null;

export async function ensureDatabaseReady() {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    const rawUrl = cleanDatabaseUrl(process.env.DATABASE_URL);
    if (isValidPostgresUrl(rawUrl)) {
      const parsedDbUrl = new URL(rawUrl);
      const dbHost = (parsedDbUrl.hostname || "").toLowerCase();
      const sslMode = (parsedDbUrl.searchParams.get("sslmode") || "").toLowerCase();
      const isLocalHost =
        dbHost === "localhost" || dbHost === "127.0.0.1" || dbHost === "::1";
      const useSsl =
        sslMode === "disable"
          ? false
          : sslMode === "require" || sslMode === "verify-ca" || sslMode === "verify-full" || !isLocalHost;

      const tls = poolSslSettings(rawUrl, useSsl, process.env.DATABASE_SSL_CA);
      if (useSsl && !tls.verified && String(process.env.DATABASE_SSL_CA || "").trim()) {
        console.warn("DATABASE_SSL_CA is set but is not a readable PEM certificate; the database certificate is NOT being verified.");
      }
      const pool = new Pool({
        connectionString: tls.connectionString,
        ssl: tls.ssl,
        connectionTimeoutMillis: 5000,
      });

      pool.on("error", (err) => {
        console.error("Unexpected error on an idle Postgres client:", err);
      });

      try {
        await pool.query("SELECT 1");
        activeDb = pool;
        return activeDb;
      } catch (err) {
        await pool.end().catch(() => {});
        // On a hosted deployment a configured-but-unreachable database must be a loud failure.
        // Silently switching to the throw-away in-memory database would look like it works while
        // every record vanishes on the next restart (and would skip MFA enforcement).
        if (String(process.env.VERCEL || "").trim() && String(process.env.ALLOW_EMBEDDED_FALLBACK || "").trim().toLowerCase() !== "true") {
          readyPromise = null; // let the next request retry
          const failure = new Error(
            `DATABASE_URL is set but the database is unreachable (${err.code || err.message}). ` +
              "Refusing to fall back to the temporary in-memory database on a hosted deployment."
          );
          failure.dbUnavailable = true;
          throw failure;
        }
        console.log(
          `External PostgreSQL unavailable (${err.code || err.message}); using embedded PostgreSQL (PGlite).`
        );
      }
    } else {
      // A value was typed but cannot be read as a database address (for example a password with a "/"
      // in it). On a hosted deployment that must be a loud failure too, never a quiet switch to
      // temporary storage. The message gives a hint and never repeats the value.
      if (
        rawUrl &&
        String(process.env.VERCEL || "").trim() &&
        String(process.env.ALLOW_EMBEDDED_FALLBACK || "").trim().toLowerCase() !== "true"
      ) {
        readyPromise = null;
        const failure = new Error(
          `DATABASE_URL is set but is not a valid database address (${explainBadDatabaseUrl(rawUrl)}). ` +
            "Refusing to fall back to the temporary in-memory database on a hosted deployment."
        );
        failure.dbUnavailable = true;
        throw failure;
      }
      console.log("Using embedded PostgreSQL (PGlite).");
    }

    activeDb = createEmbeddedDb();
    return activeDb;
  })();
  return readyPromise;
}

const db = {
  get isEmbedded() {
    return Boolean(activeDb?.isEmbedded);
  },
  query: async (sql, params) => {
    const instance = await ensureDatabaseReady();
    return instance.query(sql, params);
  },
  connect: async () => {
    const instance = await ensureDatabaseReady();
    return instance.connect();
  },
  on: (...args) => {
    if (activeDb?.on) return activeDb.on(...args);
    return undefined;
  },
};

export default db;
