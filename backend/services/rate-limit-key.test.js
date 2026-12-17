import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "rate-key-test-secret-0123456789abcdef";
const { apiRateKey } = await import("./rate-limit-key.js");

const sign = (payload, secret = process.env.JWT_SECRET, options = { algorithm: "HS256", expiresIn: "5m" }) => jwt.sign(payload, secret, options);
const req = (token, ip = "203.0.113.7") => ({ ip, headers: token ? { authorization: `Bearer ${token}` } : {} });

test("two people on the same internet address are counted separately", () => {
  const a = apiRateKey(req(sign({ id: 1 })));
  const b = apiRateKey(req(sign({ id: 2 })));
  assert.equal(a, "user:1|203.0.113.7");
  assert.equal(b, "user:2|203.0.113.7");
  assert.notEqual(a, b);
});

test("one person on one address is one counter, however many tokens or tabs they use", () => {
  assert.equal(apiRateKey(req(sign({ id: 5 }))), apiRateKey(req(sign({ id: 5, jti: "another-sign-in" }))));
});

test("a person is not counted together with strangers on the same address", () => {
  assert.notEqual(apiRateKey(req(sign({ id: 5 }), "198.51.100.1")), apiRateKey(req(null, "198.51.100.1")));
});

test("no token, a bad token, a forged token or a second-step token fall back to the internet address", () => {
  const ip = "203.0.113.7";
  assert.equal(apiRateKey(req(null, ip)), `ip:${ip}`);
  assert.equal(apiRateKey(req("not-a-token", ip)), `ip:${ip}`);
  assert.equal(apiRateKey(req(sign({ id: 9 }, "some-other-secret-0123456789"), ip)), `ip:${ip}`);
  assert.equal(apiRateKey(req(sign({ id: 9, purpose: "mfa" }), ip)), `ip:${ip}`);
  assert.equal(apiRateKey(req(sign({ id: 9 }, process.env.JWT_SECRET, { algorithm: "HS384", expiresIn: "5m" }), ip)), `ip:${ip}`);
  assert.equal(apiRateKey(req(sign({ id: 9 }, process.env.JWT_SECRET, { algorithm: "HS256", expiresIn: -10 }), ip)), `ip:${ip}`);
});

test("a machine address with IPv6 is grouped by its network, not by one number", () => {
  // One household or office usually gets a whole IPv6 range, so a single machine cannot dodge the limit by changing
  // the last digits of its address.
  const one = apiRateKey({ ip: "2001:db8:abcd:12:1:2:3:4", headers: {} });
  const other = apiRateKey({ ip: "2001:db8:abcd:12:9:9:9:9", headers: {} });
  assert.equal(one, other);
  assert.match(one, /^ip:2001:db8:abcd:/);
});
