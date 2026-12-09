import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const CHALLENGE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const VERIFIED_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const POW_DIFFICULTY_BITS = 13; // Fast in browser (~8k SHA-256 hashes), meaningful cost for bulk bots
const MAX_TRACKED_ENTRIES = 10000;

// Track consumed challenges and verified tokens in-memory to prevent replay within a single instance.
const consumedChallenges = new Map();
const consumedTokens = new Map();

const EPHEMERAL_CAPTCHA_SECRET = randomBytes(32).toString("hex");

function getSigningSecret() {
  const configured = (process.env.CAPTCHA_SECRET || process.env.JWT_SECRET || "").trim();
  if (configured) return configured;
  return EPHEMERAL_CAPTCHA_SECRET;
}

function pruneMap(map) {
  const now = Date.now();
  for (const [key, expiresAt] of map.entries()) {
    if (expiresAt <= now) map.delete(key);
  }
  while (map.size > MAX_TRACKED_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function pruneConsumed() {
  pruneMap(consumedChallenges);
  pruneMap(consumedTokens);
}

function signPayload(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySignedPayload(tokenStr) {
  if (typeof tokenStr !== "string" || !tokenStr.includes(".")) return null;
  const parts = tokenStr.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function hasLeadingZeroBits(buffer, bitCount) {
  let remaining = bitCount;
  for (let i = 0; i < buffer.length && remaining > 0; i += 1) {
    if (remaining >= 8) {
      if (buffer[i] !== 0) return false;
      remaining -= 8;
    } else {
      const mask = 0xff << (8 - remaining);
      if ((buffer[i] & mask) !== 0) return false;
      remaining = 0;
    }
  }
  return true;
}

const CHALLENGE_ICON_POOL = [
  { id: "shield", label: "Security Shield" },
  { id: "lock", label: "Padlock" },
  { id: "key", label: "Key" },
  { id: "mail", label: "Mail Envelope" },
  { id: "calendar", label: "Calendar" },
  { id: "briefcase", label: "Briefcase" },
  { id: "clock", label: "Clock" },
  { id: "bell", label: "Notification Bell" },
  { id: "folder", label: "Folder" },
  { id: "globe", label: "Globe" },
];

function shuffleList(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = randomBytes(2).readUInt16BE(0) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function hashAnswer(salt, answerId) {
  return createHash("sha256").update(`${salt}:ans:${String(answerId).trim().toLowerCase()}`).digest("hex");
}

export function createCaptchaChallenge() {
  pruneConsumed();
  const salt = randomBytes(12).toString("hex");
  const exp = Date.now() + CHALLENGE_TTL_MS;
  const options = shuffleList(CHALLENGE_ICON_POOL).slice(0, 6);
  const target = options[randomBytes(1)[0] % options.length];
  const challengeId = signPayload({
    s: salt,
    d: POW_DIFFICULTY_BITS,
    th: hashAnswer(salt, target.id),
    exp,
  });
  return {
    challengeId,
    salt,
    difficulty: POW_DIFFICULTY_BITS,
    prompt: `Select the ${target.label}`,
    targetLabel: target.label,
    options: options.map(({ id, label }) => ({ id, label })),
  };
}

export function verifyCaptchaChallenge(challengeId, nonce, answer) {
  pruneConsumed();
  if (typeof challengeId !== "string" || typeof nonce !== "string" || !nonce.trim() || nonce.length > 64) {
    return { valid: false, error: "Please complete the verification challenge." };
  }
  if (typeof answer !== "string" || !answer.trim() || answer.length > 40) {
    return { valid: false, error: "Please select the matching icon to verify." };
  }

  const payload = verifySignedPayload(challengeId);
  if (
    !payload ||
    typeof payload.s !== "string" ||
    typeof payload.d !== "number" ||
    payload.d < POW_DIFFICULTY_BITS ||
    typeof payload.th !== "string" ||
    typeof payload.exp !== "number" ||
    payload.exp <= Date.now() ||
    consumedChallenges.has(payload.s)
  ) {
    return {
      valid: false,
      expired: true,
      error: "Verification challenge expired. Loading a new one.",
    };
  }

  const digest = createHash("sha256").update(`${payload.s}:${nonce.trim()}`).digest();
  if (!hasLeadingZeroBits(digest, payload.d)) {
    return { valid: false, error: "Browser verification failed. Please retry." };
  }

  // Consume this challenge salt immediately (whether answer is right or wrong) to prevent brute-force retries on the same challenge
  consumedChallenges.set(payload.s, payload.exp);
  pruneMap(consumedChallenges);

  const submittedHash = Buffer.from(hashAnswer(payload.s, answer), "hex");
  const expectedHash = Buffer.from(payload.th, "hex");
  if (submittedHash.length !== expectedHash.length || !timingSafeEqual(submittedHash, expectedHash)) {
    return {
      valid: false,
      expired: true,
      error: "Incorrect icon selected. Please try the new challenge.",
    };
  }

  const verifiedPayload = signPayload({
    jti: randomBytes(10).toString("hex"),
    exp: Date.now() + VERIFIED_TOKEN_TTL_MS,
  });
  return { valid: true, token: `local-captcha-${verifiedPayload}` };
}

export function consumeVerifiedCaptchaToken(token) {
  pruneConsumed();
  if (typeof token !== "string" || !token.startsWith("local-captcha-")) return false;
  const signed = token.slice("local-captcha-".length);
  const payload = verifySignedPayload(signed);
  if (!payload || typeof payload.jti !== "string" || typeof payload.exp !== "number" || payload.exp <= Date.now()) {
    return false;
  }
  if (consumedTokens.has(payload.jti)) {
    return false;
  }
  consumedTokens.set(payload.jti, payload.exp);
  pruneMap(consumedTokens);
  return true;
}
