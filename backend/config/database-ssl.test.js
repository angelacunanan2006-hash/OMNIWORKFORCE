import test from "node:test";
import assert from "node:assert/strict";
import { normalizePem, poolSslSettings } from "./database-ssl.js";

const PEM = "-----BEGIN CERTIFICATE-----\nMIIBfakefakefake\n-----END CERTIFICATE-----";
const URL_ = "postgresql://postgres.abc:Plain1234Pass@aws-1-us-east-2.pooler.supabase.com:6543/postgres";

test("without a CA the connection is encrypted but the certificate is not checked (today's behaviour)", () => {
  assert.deepEqual(poolSslSettings(URL_, true, ""), { connectionString: URL_, ssl: { rejectUnauthorized: false }, verified: false });
  assert.deepEqual(poolSslSettings(URL_, true, undefined).ssl, { rejectUnauthorized: false });
});

test("with a CA certificate the chain and host name are verified", () => {
  const settings = poolSslSettings(URL_, true, PEM);
  assert.equal(settings.verified, true);
  assert.equal(settings.ssl.rejectUnauthorized, true);
  assert.equal(settings.ssl.ca, PEM);
  assert.equal(settings.connectionString, URL_);
});

test("a CA pasted with literal backslash-n line breaks is accepted", () => {
  const pasted = PEM.replace(/\n/g, "\\n");
  assert.equal(normalizePem(pasted), PEM);
  assert.equal(poolSslSettings(URL_, true, pasted).verified, true);
});

test("something that is not a certificate never switches verification on, and never off silently", () => {
  assert.equal(normalizePem("hunter2"), "");
  assert.equal(poolSslSettings(URL_, true, "hunter2").verified, false);
});

test("an sslmode written in the URL cannot override the explicit CA", () => {
  const settings = poolSslSettings(`${URL_}?sslmode=require&application_name=owf`, true, PEM);
  assert.equal(settings.connectionString, `${URL_}?application_name=owf`);
  assert.equal(poolSslSettings(`${URL_}?sslmode=require`, true, PEM).connectionString, URL_);
});

test("a local database without TLS is untouched", () => {
  assert.deepEqual(poolSslSettings("postgres://u:p@localhost:5432/db", false, PEM), {
    connectionString: "postgres://u:p@localhost:5432/db",
    ssl: false,
    verified: false,
  });
});
