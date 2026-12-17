import db from "../config/db.js";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { nextLoginFailureState } from "../services/login-lockout.js";
import { PASSWORD_RESET_MIN_INTERVAL_MS } from "../services/password-reset.js";
import { findRecoveryCodeIndex } from "../services/mfa.js";

// Created on first use (bcrypt is slow on purpose); never matches any real password.
let DUMMY_PASSWORD_HASH = null;

const User = {
  async getAll() {
    const { rows } = await db.query("SELECT id, email, role, created_at, mfa_enabled FROM users");
    return rows;
  },

  async getById(id) {
    const { rows } = await db.query("SELECT id, email, role, created_at, session_version FROM users WHERE id = $1", [id]);
    return rows[0];
  },

  // Replaces findByEmployeeId — this is now the login lookup.
  // Selects * (including the password hash) since this is the one place
  // that actually needs to compare it — every other method deliberately
  // excludes the password column from what it returns.
  async findByEmail(email) {
    const { rows } = await db.query("SELECT * FROM users WHERE lower(email) = lower($1)", [email]);
    return rows[0];
  },

  async createPasswordResetToken(email, tokenHash, expiresAt) {
    const client = await db.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;
      const { rows: [user] } = await client.query(
        `SELECT users.id, users.email,
           EXISTS (
             SELECT 1 FROM password_reset_tokens
             WHERE password_reset_tokens.user_id = users.id
               AND password_reset_tokens.created_at >
                 now() - ($2::bigint * interval '1 millisecond')
           ) AS recently_requested
         FROM users
         WHERE lower(users.email) = lower($1)
         FOR UPDATE`,
        [email, PASSWORD_RESET_MIN_INTERVAL_MS]
      );
      if (!user || user.recently_requested) {
        await client.query("COMMIT");
        transactionOpen = false;
        return null;
      }

      await client.query("DELETE FROM password_reset_tokens WHERE user_id = $1", [user.id]);
      await client.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [user.id, tokenHash, expiresAt]
      );
      await client.query("COMMIT");
      transactionOpen = false;
      return { id: user.id, email: user.email };
    } catch (error) {
      if (transactionOpen) await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  async resetPasswordWithToken(tokenHash, newPassword) {
    const hashedPassword = bcrypt.hashSync(newPassword, 10);
    const client = await db.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;
      const { rows: [reset] } = await client.query(
        `SELECT user_id FROM password_reset_tokens
         WHERE token_hash = $1 AND expires_at > now()
         FOR UPDATE`,
        [tokenHash]
      );
      if (!reset) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return false;
      }

      await client.query(
        `UPDATE users
         SET password = $1, failed_login_attempts = 0, locked_until = NULL,
             session_version = session_version + 1
         WHERE id = $2`,
        [hashedPassword, reset.user_id]
      );
      await client.query("DELETE FROM password_reset_tokens WHERE user_id = $1", [reset.user_id]);
      await client.query("COMMIT");
      transactionOpen = false;
      return true;
    } catch (error) {
      if (transactionOpen) await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  async recordFailedLogin(email) {
    const client = await db.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;
      const { rows: [user] } = await client.query(
        `SELECT id, failed_login_attempts, locked_until, now() AS database_now
         FROM users
         WHERE lower(email) = lower($1)
         FOR UPDATE`,
        [email]
      );
      if (!user) {
        await client.query("COMMIT");
        transactionOpen = false;
        return { locked: false };
      }

      const state = nextLoginFailureState(
        user.failed_login_attempts,
        user.locked_until,
        user.database_now
      );
      if (!state.locked || !user.locked_until || new Date(user.locked_until) <= new Date(user.database_now)) {
        await client.query(
          `UPDATE users
           SET failed_login_attempts = $1, locked_until = $2
           WHERE id = $3`,
          [state.failedAttempts, state.lockedUntil, user.id]
        );
      }
      await client.query("COMMIT");
      transactionOpen = false;
      return { locked: state.locked };
    } catch (error) {
      if (transactionOpen) await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  async clearFailedLogins(id) {
    await db.query(
      "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1",
      [id]
    );
  },

  // ---- Multi-factor authentication -------------------------------------------------
  async getMfaRow(id) {
    const { rows } = await db.query(
      `SELECT id, email, role, mfa_enabled, mfa_secret, mfa_last_step, mfa_recovery, locked_until, now() AS database_now
       FROM users WHERE id = $1`,
      [id]
    );
    return rows[0];
  },

  // Stores a fresh (still inactive) encrypted seed. Only allowed while MFA is not enabled.
  async beginMfaEnrollment(id, encryptedSecret) {
    const { rowCount } = await db.query(
      "UPDATE users SET mfa_secret = $1, mfa_last_step = 0 WHERE id = $2 AND mfa_enabled = false",
      [encryptedSecret, id]
    );
    return rowCount > 0;
  },

  // Moves an enabled seed onto a newer encryption key. Only applies if the stored value is still
  // exactly the one that was read, so a parallel change is never overwritten.
  async replaceMfaSecret(id, previousEncrypted, nextEncrypted) {
    const { rowCount } = await db.query(
      "UPDATE users SET mfa_secret = $3 WHERE id = $1 AND mfa_enabled = true AND mfa_secret = $2",
      [id, previousEncrypted, nextEncrypted]
    );
    return rowCount > 0;
  },

  async enableMfa(id, step, recoveryEntries) {
    const { rowCount } = await db.query(
      `UPDATE users
       SET mfa_enabled = true, mfa_enabled_at = now(), mfa_last_step = $2, mfa_recovery = $3::jsonb
       WHERE id = $1 AND mfa_enabled = false AND mfa_secret IS NOT NULL`,
      [id, step, JSON.stringify(recoveryEntries)]
    );
    return rowCount > 0;
  },

  // revokeSessions: an Admin clearing someone else's MFA also ends that person's current sign-ins.
  async disableMfa(id, { revokeSessions = false } = {}) {
    await db.query(
      `UPDATE users
       SET mfa_enabled = false, mfa_secret = NULL, mfa_last_step = 0,
           mfa_recovery = '[]'::jsonb, mfa_enabled_at = NULL,
           session_version = session_version + CASE WHEN $2 THEN 1 ELSE 0 END
       WHERE id = $1`,
      [id, Boolean(revokeSessions)]
    );
  },

  // Atomically marks a TOTP step as used. False means that step (or a later one) was already
  // used, i.e. a replayed code.
  async consumeMfaStep(id, step) {
    const { rowCount } = await db.query(
      "UPDATE users SET mfa_last_step = $2 WHERE id = $1 AND mfa_last_step < $2",
      [id, step]
    );
    return rowCount > 0;
  },

  // Verifies a recovery code and removes it in one transaction, so each code works exactly once.
  async consumeRecoveryCode(id, code) {
    const client = await db.connect();
    let open = false;
    try {
      await client.query("BEGIN");
      open = true;
      const { rows } = await client.query("SELECT mfa_recovery FROM users WHERE id = $1 FOR UPDATE", [id]);
      const entries = Array.isArray(rows[0]?.mfa_recovery) ? rows[0].mfa_recovery : [];
      const index = findRecoveryCodeIndex(entries, code);
      if (index === -1) {
        await client.query("ROLLBACK");
        open = false;
        return { used: false, remaining: entries.length };
      }
      const remaining = entries.filter((_, i) => i !== index);
      await client.query("UPDATE users SET mfa_recovery = $2::jsonb WHERE id = $1", [id, JSON.stringify(remaining)]);
      await client.query("COMMIT");
      open = false;
      return { used: true, remaining: remaining.length };
    } catch (error) {
      if (open) await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  async create({ email, role, password }) {
    const hashed = bcrypt.hashSync(password, 12);
    const { rows } = await db.query(
      "INSERT INTO users (email, role, password, password_claimed) VALUES ($1, $2, $3, true) RETURNING id, email, role, created_at",
      [String(email).trim().toLowerCase(), role, hashed]
    );
    return rows[0];
  },

  async isSetupRequired() {
    const rawEnvPass = (process.env.ADMIN_INITIAL_PASSWORD || "").trim();
    const hasRealEnvPass =
      !db.isEmbedded &&
      rawEnvPass.length >= 8 &&
      !/^(?:(?:MY|YOUR)_|CHANGE_?ME|PLACEHOLDER|<.*>)/i.test(rawEnvPass);
    if (hasRealEnvPass) {
      return false;
    }
    const { rows } = await db.query(
      `SELECT
         COUNT(*) FILTER (WHERE password_claimed = true)::int AS claimed_count,
         COUNT(*) FILTER (WHERE password_claimed = false)::int AS unclaimed_count
       FROM users`
    );
    const row = rows[0] || { claimed_count: 0, unclaimed_count: 0 };
    return row.claimed_count === 0 && row.unclaimed_count > 0;
  },

  async claimInitialPassword(newPassword) {
    const hashed = bcrypt.hashSync(newPassword, 12);
    const client = await db.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;

      // Lock all user rows to make first-run password claiming strictly atomic (one-time only)
      const { rows } = await client.query(
        "SELECT id, password_claimed FROM users FOR UPDATE"
      );
      if (rows.length === 0 || rows.some((u) => u.password_claimed === true)) {
        await client.query("ROLLBACK");
        transactionOpen = false;
        return false;
      }

      await client.query(
        `UPDATE users
         SET password = $1, password_claimed = true, failed_login_attempts = 0, locked_until = NULL
         WHERE password_claimed = false`,
        [hashed]
      );
      await client.query("COMMIT");
      transactionOpen = false;
      return true;
    } catch (error) {
      if (transactionOpen) await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  async countByRole(role) {
    const { rows } = await db.query(
      "SELECT COUNT(*)::int AS count FROM users WHERE role = $1",
      [role]
    );
    return rows[0]?.count ?? 0;
  },

  // Spends the same time as a real password check. Used when there is nothing real to check (unknown
  // email, locked or not-yet-activated account) so the response time does not reveal whether an
  // account exists. Always returns false.
  spendPasswordCheckTime(plainPassword) {
    if (!DUMMY_PASSWORD_HASH) DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(24).toString("hex"), 10);
    bcrypt.compareSync(typeof plainPassword === "string" ? plainPassword.slice(0, 200) : "", DUMMY_PASSWORD_HASH);
    return false;
  },

  verifyPassword(plainPassword, hashedPassword) {
    if (
      typeof plainPassword !== "string" ||
      typeof hashedPassword !== "string" ||
      !hashedPassword.startsWith("$2")
    ) {
      return false;
    }
    try {
      return bcrypt.compareSync(plainPassword, hashedPassword);
    } catch {
      return false;
    }
  },

  // A changed role ends that person's current sign-ins (session_version + 1), so the new role starts from a fresh
  // sign-in: someone promoted to Admin Office or Payroll Officers must then pass the two-step check like anyone else.
  // Saving the same role again changes nothing.
  async update(id, { role }) {
    const { rows } = await db.query(
      `UPDATE users
       SET role = $1,
           session_version = session_version + CASE WHEN role IS DISTINCT FROM $1 THEN 1 ELSE 0 END
       WHERE id = $2
       RETURNING id, email, role, created_at`,
      [role, id]
    );
    return rows[0];
  },

  // "Sign out everywhere": every token issued so far for this person stops working, on every device.
  async endAllSessions(id) {
    const { rows } = await db.query(
      "UPDATE users SET session_version = session_version + 1 WHERE id = $1 RETURNING id",
      [id]
    );
    return rows.length > 0;
  },

  // Deliberately separate from update() above — password changes are a
  // more sensitive action than an ordinary field edit, so they get their
  // own explicit function (and, in the route, their own explicit check)
  // rather than riding along with a generic "update whatever's in the body."
  async updatePassword(id, newPassword) {
    const hashed = bcrypt.hashSync(newPassword, 12);
    const { rows } = await db.query(
      `UPDATE users SET password = $1, password_claimed = true, failed_login_attempts = 0, locked_until = NULL,
              session_version = session_version + 1
       WHERE id = $2 RETURNING id, email, role, created_at, session_version`,
      [hashed, id]
    );
    return rows[0];
  },

  async remove(id) {
    await db.query("DELETE FROM users WHERE id = $1", [id]);
  },
};

export default User;
