/**
 * Time-based one-time passwords (RFC 6238 / RFC 4226), compatible with Google Authenticator,
 * Microsoft Authenticator, Authy, 1Password and similar apps (SHA-1, 6 digits, 30 s).
 *
 * Implemented with Node's built-in crypto (no third-party dependency) and checked against the
 * official RFC 6238 test vectors in totp.test.js.
 */
import crypto from "node:crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input) {
  const clean = String(input || "").toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const idx = BASE32.indexOf(char);
    if (idx === -1) throw new Error("Invalid base32 character");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** 160-bit random secret, base32 encoded (what authenticator apps expect). */
export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function hotp(key, counter, digits) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(message).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function totpAt(secretBase32, timeMs = Date.now(), { digits = TOTP_DIGITS, period = TOTP_PERIOD_SECONDS } = {}) {
  return hotp(base32Decode(secretBase32), Math.floor(timeMs / 1000 / period), digits);
}

/**
 * Checks a user-entered code. Accepts the current 30-second step and +/- `window` steps to
 * tolerate clock drift. Steps at or below `lastStep` are rejected so one code can never be
 * used twice (replay protection). Returns the matched step number, or null.
 */
export function verifyTotp(
  secretBase32,
  code,
  { now = Date.now(), window = 1, lastStep = 0, digits = TOTP_DIGITS, period = TOTP_PERIOD_SECONDS } = {}
) {
  const clean = String(code ?? "").replace(/\s+/g, "");
  if (!new RegExp(`^\\d{${digits}}$`).test(clean)) return null;
  const key = base32Decode(secretBase32);
  const currentStep = Math.floor(now / 1000 / period);
  let matched = null;
  for (let offset = -window; offset <= window; offset += 1) {
    const step = currentStep + offset;
    if (step <= lastStep) continue;
    const expected = Buffer.from(hotp(key, step, digits));
    // Compare every candidate (no early exit) so timing does not reveal which step matched.
    if (crypto.timingSafeEqual(expected, Buffer.from(clean))) matched = step;
  }
  return matched;
}

export function otpauthUrl({ issuer, account, secret }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
