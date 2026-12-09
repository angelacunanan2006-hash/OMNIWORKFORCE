// One place that decides whether a new password is acceptable. Follows the spirit of NIST
// SP 800-63B: length matters most, and passwords that attackers try first are refused.
// (No forced "one capital, one symbol" rules - they push people to predictable patterns.)

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

// The passwords that guessing tools try first, plus names this app is known by. Compared
// after lower-casing and removing spaces/punctuation, so "Pass-Word 123" is caught too.
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd", "p4ssw0rd",
  "qwerty", "qwerty123", "qwertyuiop", "qwerty1234", "asdfghjkl", "zxcvbnm", "1q2w3e4r", "1qaz2wsx",
  "letmein", "letmein123", "welcome", "welcome1", "welcome123", "admin", "admin123", "administrator",
  "iloveyou", "monkey", "dragon", "football", "baseball", "superman", "trustno1", "sunshine",
  "princess", "abc123", "abcd1234", "changeme", "changeme123", "default", "secret", "secret123",
  "test", "test123", "test1234", "testing123", "guest", "login", "master", "hello123", "pass1234",
  "omniworkforce", "omniworkforce1", "omniworkforce123", "omniworkforce2024", "omniworkforce2025",
  "omniworkforce2026", "workforce", "workforce123", "payroll", "payroll123", "recruiter", "recruiter123",
  "philippines", "manila123", "bpo12345", "company123", "number1", "iloveyou1", "internet",
]);

const normalise = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function isRepetitiveOrSequential(plain) {
  if (/^(.)\1+$/.test(plain)) return true; // aaaaaaaaaa
  const runs = ["01234567890123456789", "98765432109876543210", "abcdefghijklmnopqrstuvwxyz", "zyxwvutsrqponmlkjihgfedcba", "qwertyuiopasdfghjklzxcvbnm"];
  return runs.some((run) => run.includes(plain) && plain.length >= 8);
}

/**
 * @param {unknown} password
 * @param {{email?: string}} [context] the account's email, so a password built from it is refused
 * @returns {string|null} a plain-English reason the password is refused, or null when it is fine
 */
export function validatePassword(password, { email } = {}) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
  }
  const plain = normalise(password);
  if (COMMON.has(plain) || COMMON.has(plain.replace(/\d+$/, ""))) {
    return "That password is too common. Choose something harder to guess, such as three or four unrelated words.";
  }
  if (isRepetitiveOrSequential(plain)) {
    return "That password is a repeated or keyboard pattern. Choose something harder to guess.";
  }
  const local = normalise(String(email || "").split("@")[0]);
  if (local.length >= 4 && plain.includes(local)) {
    return "Your password must not contain your email name.";
  }
  return null;
}
