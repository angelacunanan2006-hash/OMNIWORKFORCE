/**
 * End-to-end test of the real Express app over HTTP: sign-in, multi-factor login,
 * forced enrolment, replay protection, lockout, audit trail and shared rate limits.
 *
 * The human-check (CAPTCHA) module is replaced by a stand-in that accepts one fixed token and
 * rejects everything else. The puzzle itself is NOT solved or bypassed; swapping a dependency
 * is how any test of a login that sits behind a CAPTCHA has to work.
 *
 * Run on the in-memory database:   node --experimental-test-module-mocks --test <this file>
 * Run on a real Postgres:          TEST_DATABASE_URL=postgres://... (same command)
 */
import test, { after, before, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
delete process.env.GEMINI_API_KEY;
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.ADMIN_INITIAL_PASSWORD;
delete process.env.STAFF_INITIAL_PASSWORD;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

const CAPTCHA_OK = "stand-in-captcha-token";
mock.module(new URL("../services/local-captcha.js", import.meta.url).href, {
  namedExports: {
    createCaptchaChallenge: () => ({ challengeId: "x" }),
    verifyCaptchaChallenge: () => ({ valid: false, error: "stand-in" }),
    consumeVerifiedCaptchaToken: (token) => token === CAPTCHA_OK,
  },
});

const { totpAt } = await import("../services/totp.js");
const { AdaptiveRateLimitStore } = await import("../services/pg-rate-limit-store.js");
const app = (await import("../../api/index.js")).default;
const db = (await import("../config/db.js")).default;

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.1.0.${ipCounter++}`; // trust proxy = 1, so each fake IP has its own rate-limit bucket

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`); // forces database bootstrap
});
after(() => server?.close());

async function call(method, path, { token, body, ip = freshIp() } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": ip,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

const login = (email, password = "test", extra = {}) =>
  call("POST", "/api/users/login", { body: { email, password, captchaToken: CAPTCHA_OK }, ...extra });

async function waitForAudit(action, { minCount = 1, timeoutMs = 3000 } = {}) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { rows } = await db.query("SELECT count(*)::int AS n FROM audit_logs WHERE action = $1", [action]);
    if (rows[0].n >= minCount) return rows[0].n;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no audit entry for ${action}`);
}

async function adminToken() {
  const r = await login("admin@omniworkforce.ph");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.token;
}

async function createUser(admin, email, role) {
  const r = await call("POST", "/api/users", { token: admin, body: { email, role, password: "Sup3r-secret-pass" } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

async function enrol(token) {
  const setup = await call("POST", "/api/users/me/mfa/setup", { token });
  assert.equal(setup.status, 200, JSON.stringify(setup.body));
  const enable = await call("POST", "/api/users/me/mfa/enable", { token, body: { code: totpAt(setup.body.secret) } });
  assert.equal(enable.status, 200, JSON.stringify(enable.body));
  return { secret: setup.body.secret, ...enable.body };
}

test("sign-in needs the human check, and a successful sign-in never exposes secrets", async () => {
  const noCaptcha = await call("POST", "/api/users/login", { body: { email: "admin@omniworkforce.ph", password: "test" } });
  assert.equal(noCaptcha.status, 400);
  const ok = await login("admin@omniworkforce.ph");
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  const leaked = Object.keys(ok.body.user).filter((k) => /password|mfa_secret|mfa_recovery|mfa_last|locked|failed/i.test(k));
  assert.deepEqual(leaked, []);
  const bad = await login("admin@omniworkforce.ph", "wrong-password");
  assert.equal(bad.status, 401);
  await waitForAudit("auth.login.failure");
});

test("authenticator enrolment: the seed is stored encrypted and recovery codes are issued once", async () => {
  const admin = await adminToken();
  const status0 = await call("GET", "/api/users/me/mfa", { token: admin });
  assert.equal(status0.body.enabled, false);
  assert.equal(status0.body.available, true);

  const setup = await call("POST", "/api/users/me/mfa/setup", { token: admin });
  assert.match(setup.body.secret, /^[A-Z2-7]{32}$/);
  assert.match(setup.body.otpauthUrl, /^otpauth:\/\/totp\/OmniWorkforce:/);
  const { rows } = await db.query("SELECT mfa_secret FROM users WHERE email = 'admin@omniworkforce.ph'");
  assert.notEqual(rows[0].mfa_secret, setup.body.secret);
  assert.match(rows[0].mfa_secret, /^v1\./);

  const wrong = await call("POST", "/api/users/me/mfa/enable", { token: admin, body: { code: "000000" } });
  assert.equal(wrong.status, 400);
  const enable = await call("POST", "/api/users/me/mfa/enable", { token: admin, body: { code: totpAt(setup.body.secret) } });
  assert.equal(enable.status, 200);
  assert.equal(enable.body.recoveryCodes.length, 8);
  const stored = await db.query("SELECT mfa_recovery FROM users WHERE email = 'admin@omniworkforce.ph'");
  assert.doesNotMatch(JSON.stringify(stored.rows[0].mfa_recovery), new RegExp(enable.body.recoveryCodes[0].slice(0, 5)));
  globalThis.__adminMfa = { secret: setup.body.secret, recoveryCodes: enable.body.recoveryCodes };
  await waitForAudit("auth.mfa.enabled");
});

test("two-step sign-in: a password alone no longer gives a session", async () => {
  const { secret } = globalThis.__adminMfa;
  const step1 = await login("admin@omniworkforce.ph");
  assert.equal(step1.status, 200);
  assert.equal(step1.body.mfaRequired, true);
  assert.equal(step1.body.token, undefined, "no session token before the second factor");
  assert.ok(step1.body.mfaToken);

  // the intermediate token is not a session
  const asSession = await call("GET", "/api/payroll", { token: step1.body.mfaToken });
  assert.equal(asSession.status, 401);

  const wrong = await call("POST", "/api/users/login/mfa", { body: { mfaToken: step1.body.mfaToken, code: "123456" } });
  assert.equal(wrong.status, 401);
  const failures = await db.query("SELECT failed_login_attempts AS n FROM users WHERE email = 'admin@omniworkforce.ph'");
  assert.equal(failures.rows[0].n, 1, "a wrong code counts toward the lockout");

  const code = totpAt(secret, Date.now() + 30_000); // next step: never used by enrolment
  const good = await call("POST", "/api/users/login/mfa", { body: { mfaToken: step1.body.mfaToken, code } });
  assert.equal(good.status, 200, JSON.stringify(good.body));
  assert.ok(good.body.token);
  assert.equal(good.body.user.mfa_secret, undefined);
  const afterOk = await db.query("SELECT failed_login_attempts AS n FROM users WHERE email = 'admin@omniworkforce.ph'");
  assert.equal(afterOk.rows[0].n, 0, "a successful second factor clears the counter");
  const useful = await call("GET", "/api/payroll", { token: good.body.token });
  assert.equal(useful.status, 200);

  // the same code cannot be used again (replay)
  const replay = await call("POST", "/api/users/login/mfa", { body: { mfaToken: step1.body.mfaToken, code } });
  assert.equal(replay.status, 401);
});

test("recovery codes work exactly once", async () => {
  const { recoveryCodes } = globalThis.__adminMfa;
  const a = await login("admin@omniworkforce.ph");
  const use = (code) => call("POST", "/api/users/login/mfa", { body: { mfaToken: a.body.mfaToken, recoveryCode: code } });
  const first = await use(recoveryCodes[0].toLowerCase());
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const again = await use(recoveryCodes[0]);
  assert.equal(again.status, 401);
  const status = await call("GET", "/api/users/me/mfa", { token: first.body.token });
  assert.equal(status.body.recoveryCodesRemaining, 7);
});

test("an expired or forged second-step token is rejected", async () => {
  const forged = await call("POST", "/api/users/login/mfa", { body: { mfaToken: "not.a.token", code: "123456" } });
  assert.equal(forged.status, 401);
  const noToken = await call("POST", "/api/users/login/mfa", { body: { code: "123456" } });
  assert.equal(noToken.status, 401);
});

test("repeated wrong codes lock the account, even for the right code afterwards", async () => {
  const admin = await adminToken().catch(() => null);
  // use a dedicated account so the admin account stays usable for other tests
  const mfaAdmin = (await login("admin@omniworkforce.ph")).body;
  const adminSession = (
    await call("POST", "/api/users/login/mfa", {
      body: { mfaToken: mfaAdmin.mfaToken, recoveryCode: globalThis.__adminMfa.recoveryCodes[1] },
    })
  ).body.token;
  await createUser(adminSession, "locktest@omniworkforce.ph", "Agent/Employee");
  const victim = (await login("locktest@omniworkforce.ph", "Sup3r-secret-pass")).body.token;
  const { secret } = await enrol(victim);
  const step1 = (await login("locktest@omniworkforce.ph", "Sup3r-secret-pass")).body;
  for (let i = 0; i < 4; i += 1) {
    const r = await call("POST", "/api/users/login/mfa", { body: { mfaToken: step1.mfaToken, code: "000000" } });
    assert.equal(r.status, 401);
  }
  const rightButLocked = await call("POST", "/api/users/login/mfa", {
    body: { mfaToken: step1.mfaToken, code: totpAt(secret, Date.now() + 30_000) },
  });
  assert.equal(rightButLocked.status, 401);
  const passwordToo = await login("locktest@omniworkforce.ph", "Sup3r-secret-pass");
  assert.equal(passwordToo.status, 401);
  await waitForAudit("auth.account_locked");
  void admin;
});

test("privileged accounts without MFA are limited to enrolment until they finish it", async () => {
  process.env.REQUIRE_MFA = "true";
  try {
    const adminSession = (await login("hr@omniworkforce.ph")).body; // HR is not privileged, sanity
    assert.equal(adminSession.mfaSetupRequired, undefined);

    const payrollLogin = await login("payroll@omniworkforce.ph");
    assert.equal(payrollLogin.status, 200);
    assert.equal(payrollLogin.body.mfaSetupRequired, true);
    const limited = payrollLogin.body.token;

    const blocked = await call("GET", "/api/payroll", { token: limited });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, "MFA_SETUP_REQUIRED");
    const blockedSocketsApi = await call("GET", "/api/notifications", { token: limited });
    assert.equal(blockedSocketsApi.status, 403);

    const allowed = await call("GET", "/api/users/me/mfa", { token: limited });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.required, true);

    const done = await enrol(limited);
    const full = await call("GET", "/api/payroll", { token: done.token });
    assert.equal(full.status, 200, "after enrolling, the replacement session works normally");

    const disable = await call("POST", "/api/users/me/mfa/disable", {
      token: done.token,
      body: { password: "test", code: totpAt(done.secret, Date.now() + 30_000) },
    });
    assert.equal(disable.status, 403, "MFA cannot be switched off for a role that requires it");
  } finally {
    delete process.env.REQUIRE_MFA;
  }
});

test("if the server has no stable secret, a privileged account is refused instead of let in without MFA", async () => {
  process.env.REQUIRE_MFA = "true";
  process.env.JWT_SECRET_EPHEMERAL = "1";
  try {
    const r = await login("recruitment@omniworkforce.ph"); // not privileged: must still work
    assert.equal(r.status, 200);
    // create a fresh privileged user while a stable secret exists
    delete process.env.JWT_SECRET_EPHEMERAL;
    const admin = (await login("admin@omniworkforce.ph")).body;
    const adminTok = (await call("POST", "/api/users/login/mfa", {
      body: { mfaToken: admin.mfaToken, recoveryCode: globalThis.__adminMfa.recoveryCodes[2] },
    })).body.token;
    await createUser(adminTok, "failclosed@omniworkforce.ph", "Payroll Officers");
    process.env.JWT_SECRET_EPHEMERAL = "1";
    const refused = await login("failclosed@omniworkforce.ph", "Sup3r-secret-pass");
    assert.equal(refused.status, 503);
    assert.equal(refused.body.token, undefined);
  } finally {
    delete process.env.REQUIRE_MFA;
    delete process.env.JWT_SECRET_EPHEMERAL;
  }
});

test("a user with an optional role can switch MFA off with password and code", async () => {
  const hr = (await login("hr@omniworkforce.ph")).body.token;
  const { secret } = await enrol(hr);
  const bad = await call("POST", "/api/users/me/mfa/disable", { token: hr, body: { password: "wrong", code: totpAt(secret, Date.now() + 30_000) } });
  assert.equal(bad.status, 401);
  const ok = await call("POST", "/api/users/me/mfa/disable", { token: hr, body: { password: "test", code: totpAt(secret, Date.now() + 30_000) } });
  assert.equal(ok.status, 200);
  const again = await login("hr@omniworkforce.ph");
  assert.ok(again.body.token, "back to password-only sign-in");
});

test("refusing an email that has no account takes as long as refusing a wrong password, so timing reveals nothing", async () => {
  const { default: bcrypt } = await import("bcryptjs");
  const realHash = bcrypt.hashSync("some-other-password", 10);
  const started = performance.now();
  bcrypt.compareSync("wrong-guess", realHash);
  const oneRealCheck = performance.now() - started;

  const timeIt = async (email) => {
    const t = performance.now();
    const r = await login(email, "definitely-wrong-password");
    assert.equal(r.status, 401);
    return performance.now() - t;
  };
  await timeIt("warm.up@omniworkforce.ph");
  const unknown = Math.min(await timeIt("nobody.one@omniworkforce.ph"), await timeIt("nobody.two@omniworkforce.ph"));
  assert.ok(unknown >= oneRealCheck * 0.5, `unknown email answered in ${unknown.toFixed(1)} ms; one real password check takes ${oneRealCheck.toFixed(1)} ms`);
});

test("signing out cancels that one sign-in token on the server, and only that one", async () => {
  const first = (await login("employee@omniworkforce.ph")).body.token;
  const second = (await login("employee@omniworkforce.ph")).body.token; // the same person on another device
  assert.notEqual(first, second, "every sign-in gets its own token id");
  assert.equal((await call("GET", "/api/users/me", { token: first })).status, 200);
  assert.equal((await call("GET", "/api/users/me", { token: second })).status, 200);

  const out = await call("POST", "/api/users/logout", { token: first });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.deepEqual(out.body, { ok: true });

  // The copied token is dead even though its signature is valid and it has not expired.
  const dead = await call("GET", "/api/users/me", { token: first });
  assert.equal(dead.status, 401);
  assert.equal(dead.body.code, "SESSION_ENDED");
  assert.equal((await call("GET", "/api/notifications", { token: first })).status, 401, "every route refuses it, not only /me");
  assert.equal((await call("POST", "/api/users/logout", { token: first })).status, 401, "signing out twice is refused, not an error page");
  // The other device keeps working.
  assert.equal((await call("GET", "/api/users/me", { token: second })).status, 200);

  // Only the random token id is stored: never the token, the email or the role.
  const stored = (await db.query("SELECT * FROM revoked_sessions")).rows;
  const { jti } = jwt.decode(first);
  assert.ok(stored.some((row) => row.jti === jti));
  assert.equal(JSON.stringify(stored).includes(first), false);
  assert.equal(JSON.stringify(stored).includes("employee@"), false);
  await waitForAudit("auth.logout");

  // A token from before this feature (no id) cannot be cancelled one by one, but is not broken by it.
  const decoded = jwt.decode(second);
  const legacy = jwt.sign({ id: decoded.id, email: decoded.email, role: decoded.role, sv: decoded.sv }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: "1h",
  });
  assert.equal((await call("GET", "/api/users/me", { token: legacy })).status, 200);
  assert.equal((await call("POST", "/api/users/logout", { token: legacy })).status, 200);
  assert.equal((await call("GET", "/api/users/me", { token: legacy })).status, 200);
});

test("every answer that means 'this sign-in has ended' says so with a code, and no other 401 does", async () => {
  // The screens use this code to send the person back to the sign-in page. A 401 for any other reason
  // (a wrong current password, a missing header) must NOT carry it, or typing a wrong password would log you out.
  const good = (await login("employee@omniworkforce.ph")).body.token;
  const decoded = jwt.decode(good);
  const expired = jwt.sign({ id: decoded.id, email: decoded.email, role: decoded.role, sv: decoded.sv }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: -30 });
  const forged = jwt.sign({ id: decoded.id, email: decoded.email, role: decoded.role, sv: decoded.sv }, "some-other-secret-0123456789abcdef", { algorithm: "HS256", expiresIn: "1h" });
  const gone = jwt.sign({ id: 987654321, email: "gone@omniworkforce.ph", role: "Agent/Employee", sv: 0 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "1h" });
  const secondStep = jwt.sign({ id: decoded.id, purpose: "mfa" }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });

  for (const [label, token] of Object.entries({ expired, forged, "deleted account": gone, "second-step token": secondStep })) {
    const res = await call("GET", "/api/users/me", { token });
    assert.equal(res.status, 401, label);
    assert.equal(res.body.code, "SESSION_ENDED", `${label} is reported as an ended sign-in`);
  }

  const noHeader = await call("GET", "/api/users/me");
  assert.equal(noHeader.status, 401);
  assert.equal(noHeader.body.code, undefined, "a request with no sign-in at all is not an ended sign-in");

  const wrongPassword = await call("PATCH", "/api/users/me/password", { token: good, body: { currentPassword: "not-my-password-99", newPassword: "river-lamp-stone-47-new" } });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.code, undefined, "a wrong current password must not end the sign-in");
  assert.equal((await call("GET", "/api/users/me", { token: good })).status, 200, "and the sign-in still works");
});

test("adding MFA_ENCRYPTION_KEY later keeps existing authenticator setups working and moves them to the new key", async () => {
  const { deriveBoxKey } = await import("../services/secret-box.js");
  const { decryptSecret } = await import("../services/secret-box.js");
  const hr = (await login("hr@omniworkforce.ph")).body.token;
  const { secret } = await enrol(hr); // saved under the JWT_SECRET key, as in production today
  const before = (await db.query("SELECT mfa_secret FROM users WHERE email = 'hr@omniworkforce.ph'")).rows[0].mfa_secret;
  try {
    process.env.MFA_ENCRYPTION_KEY = "added-later-dedicated-key-0123456789";
    assert.equal(decryptSecret(before, deriveBoxKey()), null, "the new key alone cannot read the old seed");

    const step1 = await login("hr@omniworkforce.ph");
    assert.equal(step1.body.mfaRequired, true);
    const good = await call("POST", "/api/users/login/mfa", {
      body: { mfaToken: step1.body.mfaToken, code: totpAt(secret, Date.now() + 30_000) },
    });
    assert.equal(good.status, 200, "the person is not locked out by the new key: " + JSON.stringify(good.body));
    assert.ok(good.body.token);

    const after = (await db.query("SELECT mfa_secret FROM users WHERE email = 'hr@omniworkforce.ph'")).rows[0].mfa_secret;
    assert.notEqual(after, before, "the seed was saved again");
    assert.equal(decryptSecret(after, deriveBoxKey()), secret, "...under the new key");
  } finally {
    delete process.env.MFA_ENCRYPTION_KEY;
    await db.query(
      "UPDATE users SET mfa_enabled = false, mfa_secret = NULL, mfa_last_step = 0, mfa_recovery = '[]'::jsonb, mfa_enabled_at = NULL WHERE email = 'hr@omniworkforce.ph'"
    );
  }
});

test("only the Admin Office can reset someone else's MFA", async () => {
  const hr = (await login("hr@omniworkforce.ph")).body.token;
  await enrol(hr);
  const adminLogin = (await login("admin@omniworkforce.ph")).body;
  const admin = (await call("POST", "/api/users/login/mfa", {
    body: { mfaToken: adminLogin.mfaToken, recoveryCode: globalThis.__adminMfa.recoveryCodes[3] },
  })).body.token;
  const { rows } = await db.query("SELECT id FROM users WHERE email = 'hr@omniworkforce.ph'");
  const byHr = await call("DELETE", `/api/users/${rows[0].id}/mfa`, { token: hr });
  assert.equal(byHr.status, 403);
  const byAdmin = await call("DELETE", `/api/users/${rows[0].id}/mfa`, { token: admin });
  assert.equal(byAdmin.status, 200);
  const state = await db.query("SELECT mfa_enabled FROM users WHERE id = $1", [rows[0].id]);
  assert.equal(state.rows[0].mfa_enabled, false);
  await waitForAudit("user.mfa.reset");
  globalThis.__adminToken = admin;
});

test("the audit trail records sensitive access, is admin-only, leaks no secrets, and cannot be edited", async () => {
  const admin = globalThis.__adminToken;
  // an HR user is refused payroll access: that refusal must be on record
  const hr = (await login("hr@omniworkforce.ph")).body.token;
  const denied = await call("GET", "/api/payroll", { token: hr });
  assert.equal(denied.status, 403);
  await call("GET", "/api/payroll", { token: admin });
  await waitForAudit("payroll.list", { minCount: 2 });

  const logs = await call("GET", "/api/audit-logs?limit=200", { token: admin });
  assert.equal(logs.status, 200);
  const actions = new Set(logs.body.logs.map((l) => l.action));
  for (const expected of ["auth.login.failure", "auth.mfa.enabled", "auth.login.success", "payroll.list", "user.create"]) {
    assert.ok(actions.has(expected), `missing audit action ${expected}`);
  }
  assert.ok(logs.body.logs.some((l) => l.action === "payroll.list" && l.outcome === "denied" && l.actor_role === "Recruiters & HR"));

  // nothing secret anywhere in what the log recorded
  const dump = JSON.stringify(logs.body.logs);
  const secrets = [globalThis.__adminMfa.secret, ...globalThis.__adminMfa.recoveryCodes, "Sup3r-secret-pass", "wrong-password", "mfaToken", "eyJhbGci"];
  for (const s of secrets) assert.equal(dump.includes(s), false, `audit log leaked: ${s.slice(0, 8)}…`);

  // admin only
  assert.equal((await call("GET", "/api/audit-logs", { token: hr })).status, 403);
  assert.equal((await call("GET", "/api/audit-logs")).status, 401);
  assert.equal((await call("GET", "/api/audit-logs?before=abc", { token: admin })).status, 400);

  // tamper-proof, even for someone with direct database access through the app's connection
  await assert.rejects(() => db.query("UPDATE audit_logs SET actor_email = 'x'"), /append-only/);
  await assert.rejects(() => db.query("DELETE FROM audit_logs"), /append-only/);
});

test("rate limiting stops a password-guessing burst", async () => {
  const ip = "10.9.9.9";
  const statuses = [];
  for (let i = 0; i < 32; i += 1) {
    const r = await call("POST", "/api/users/login", { ip, body: { email: "nobody@omniworkforce.ph", password: "x", captchaToken: CAPTCHA_OK } });
    statuses.push(r.status);
  }
  assert.equal(statuses.slice(0, 30).every((s) => s === 401), true);
  assert.equal(statuses[30], 429);
  assert.equal(statuses[31], 429);
  // another visitor is unaffected
  assert.equal((await login("nobody@omniworkforce.ph", "x")).status, 401);
});

test("rate-limit counters are shared between server instances when a real database is used", async () => {
  const a = new AdaptiveRateLimitStore("shared-test");
  const b = new AdaptiveRateLimitStore("shared-test"); // a second serverless instance
  a.init({ windowMs: 60_000 });
  b.init({ windowMs: 60_000 });
  await a.increment("1.2.3.4");
  await a.increment("1.2.3.4");
  const seenByB = await b.increment("1.2.3.4");
  if (db.isEmbedded) {
    assert.equal(seenByB.totalHits, 1, "in-memory demo database: each instance counts alone (single process anyway)");
  } else {
    assert.equal(seenByB.totalHits, 3, "instance B sees the hits recorded by instance A");
    await a.resetKey("1.2.3.4");
    assert.equal((await b.increment("1.2.3.4")).totalHits, 1);
  }
});

test("a password change ends every older sign-in at once, and only the new one keeps working", async () => {
  const admin = globalThis.__adminToken; // the Admin session kept from the earlier MFA test
  const created = await createUser(admin, "session.check@omniworkforce.ph", "Agent/Employee");
  const first = await login("session.check@omniworkforce.ph", "Sup3r-secret-pass");
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const oldToken = first.body.token;
  assert.equal((await call("GET", "/api/notifications", { token: oldToken })).status, 200);

  // After a page refresh the browser asks "who am I?" with the sign-in it kept for the tab.
  const me = await call("GET", "/api/users/me", { token: oldToken });
  assert.equal(me.status, 200, JSON.stringify(me.body));
  assert.equal(me.body.user.email, "session.check@omniworkforce.ph");
  assert.equal(me.body.user.role, "Agent/Employee");
  assert.deepEqual(Object.keys(me.body.user).filter((k) => /password|mfa_|locked|failed|session_version/i.test(k)), []);
  assert.equal((await call("GET", "/api/users/me")).status, 401, "no token, no answer");

  // The person changes their own password: the browser gets a fresh token, the old one dies.
  const changed = await call("PATCH", "/api/users/me/password", {
    token: oldToken,
    body: { currentPassword: "Sup3r-secret-pass", newPassword: "river-lamp-stone-47" },
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.ok(changed.body.token, "a fresh token is returned so this browser stays signed in");
  const stale = await call("GET", "/api/notifications", { token: oldToken });
  assert.equal(stale.status, 401);
  assert.equal(stale.body.code, "SESSION_ENDED");
  const staleMe = await call("GET", "/api/users/me", { token: oldToken });
  assert.equal(staleMe.status, 401, "a refresh with an ended sign-in sends the person back to the sign-in page");
  assert.equal((await call("GET", "/api/notifications", { token: changed.body.token })).status, 200);

  // The Admin Office resets the password (a lost or stolen account): that sign-in ends too.
  const reset = await call("PATCH", `/api/users/${created.id}/password`, { token: admin, body: { password: "another-long-passphrase-9" } });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal((await call("GET", "/api/notifications", { token: changed.body.token })).status, 401);

  // Signing in again works with the new password, and the old password no longer does.
  assert.equal((await login("session.check@omniworkforce.ph", "river-lamp-stone-47")).status, 401);
  assert.equal((await login("session.check@omniworkforce.ph", "another-long-passphrase-9")).status, 200);
});

test("a person who still has to set up two-step sign-in can sign out too", async () => {
  const admin = globalThis.__adminToken;
  const email = "setup.logout@omniworkforce.ph";
  await createUser(admin, email, "Payroll Officers");
  process.env.REQUIRE_MFA = "true"; // as on a real database: Payroll must enrol before doing anything else
  try {
    const limited = (await login(email, "Sup3r-secret-pass")).body;
    assert.equal(limited.mfaSetupRequired, true);
    assert.equal((await call("GET", "/api/notifications", { token: limited.token })).status, 403);
    assert.equal((await call("POST", "/api/users/logout", { token: limited.token })).status, 200);
    assert.equal((await call("GET", "/api/users/me/mfa", { token: limited.token })).status, 401, "the limited token is dead afterwards");
  } finally {
    delete process.env.REQUIRE_MFA;
  }
});

test("sign-ins issued before this feature existed (no version number) keep working until the password changes", async () => {
  const created = await createUser(globalThis.__adminToken, "legacy.token@omniworkforce.ph", "Agent/Employee");
  const legacy = jwt.sign({ id: created.id, email: created.email, role: created.role }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: "5m" });
  assert.equal((await call("GET", "/api/notifications", { token: legacy })).status, 200);
  // ...but a token that claims an older version than the account has is refused.
  await db.query("UPDATE users SET session_version = 3 WHERE id = $1", [created.id]);
  assert.equal((await call("GET", "/api/notifications", { token: legacy })).status, 401);
});

test("an Admin clearing someone's MFA also ends that person's current sign-ins", async () => {
  const admin = globalThis.__adminToken; // the Admin session kept from the earlier MFA test
  const created = await createUser(admin, "mfa.revoke@omniworkforce.ph", "Agent/Employee");
  const session = (await login("mfa.revoke@omniworkforce.ph", "Sup3r-secret-pass")).body.token;
  await enrol(session);
  const twoStep = await login("mfa.revoke@omniworkforce.ph", "Sup3r-secret-pass");
  assert.equal(twoStep.body.mfaRequired, true);
  const cleared = await call("DELETE", `/api/users/${created.id}/mfa`, { token: admin });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
  assert.equal((await call("GET", "/api/notifications", { token: session })).status, 401);
});

test("weak or guessable passwords are refused when creating an account and when changing a password", async () => {
  const admin = globalThis.__adminToken; // the Admin session kept from the earlier MFA test
  const make = (email, password) => call("POST", "/api/users", { token: admin, body: { email, role: "Agent/Employee", password } });
  assert.equal((await make("weak1@omniworkforce.ph", "short1")).status, 400);
  const common = await make("weak2@omniworkforce.ph", "Password1234");
  assert.equal(common.status, 400);
  assert.match(common.body.error, /too common/);
  const named = await make("maria.santos@omniworkforce.ph", "maria.santos-2026");
  assert.equal(named.status, 400);
  assert.match(named.body.error, /email name/);
  assert.equal((await make("strong1@omniworkforce.ph", "river-lamp-stone-47")).status, 201);

  const user = (await login("strong1@omniworkforce.ph", "river-lamp-stone-47")).body.token;
  const weakChange = await call("PATCH", "/api/users/me/password", { token: user, body: { currentPassword: "river-lamp-stone-47", newPassword: "password123456" } });
  assert.equal(weakChange.status, 400);
  assert.equal((await call("GET", "/api/notifications", { token: user })).status, 200, "a refused change must not end the session");
});
