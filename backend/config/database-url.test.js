import test from "node:test";
import assert from "node:assert/strict";
import { cleanDatabaseUrl, explainBadDatabaseUrl, isValidPostgresUrl } from "./database-url.js";

const GOOD = "postgresql://postgres.abcdefgh:Plain1234Pass@aws-1-us-east-2.pooler.supabase.com:6543/postgres";

test("a normal pooled address is accepted, with or without quotes", () => {
  assert.equal(isValidPostgresUrl(cleanDatabaseUrl(GOOD)), true);
  assert.equal(isValidPostgresUrl(cleanDatabaseUrl(`"${GOOD}"`)), true);
});

test("empty, example and wrong-scheme values are not valid", () => {
  assert.equal(isValidPostgresUrl(""), false);
  assert.equal(isValidPostgresUrl("https://example.com"), false);
  assert.equal(isValidPostgresUrl("postgres://user:pass@host:5432/app"), false);
});

test("a slash in the password breaks the address, and the hint says so without echoing it", () => {
  const bad = "postgresql://postgres.abcdefgh:Pa/ss1234@aws-1-us-east-2.pooler.supabase.com:6543/postgres";
  assert.equal(isValidPostgresUrl(bad), false);
  const hint = explainBadDatabaseUrl(bad);
  assert.match(hint, /letters and numbers/);
  assert.ok(!hint.includes("Pa/ss1234") && !hint.includes("abcdefgh"));
});

test("hints for leftover brackets, wrong start and line breaks", () => {
  assert.match(explainBadDatabaseUrl("postgresql://u:[YOUR-PASSWORD]@h.example.com:6543/postgres"), /square brackets/);
  assert.match(explainBadDatabaseUrl("mysql://u:p@h:3306/x"), /start with postgresql/);
  assert.match(explainBadDatabaseUrl("postgresql://u:p@h.example.com:6543/postgres\nextra"), /single line|one single line/);
  assert.equal(explainBadDatabaseUrl(""), "");
});
