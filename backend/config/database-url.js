// Reading and checking DATABASE_URL without ever printing it (it contains the password).

export function cleanDatabaseUrl(raw) {
  return String(raw || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
}

export function isValidPostgresUrl(raw) {
  if (!raw || typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!/^postgres(ql)?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = (parsed.hostname || "").toLowerCase();
    if (!host || host === "base" || host === "host" || host === "hostname") {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// A short, value-free hint for the owner. Never include any part of the URL in it.
export function explainBadDatabaseUrl(raw) {
  const value = cleanDatabaseUrl(raw);
  if (!value) return "";
  if (!/^postgres(ql)?:\/\//i.test(value)) {
    return "it must start with postgresql://";
  }
  if (/[\[\]]/.test(value)) {
    return "it still has square brackets [ ]; remove them and type the real password there";
  }
  if (/\s/.test(value)) {
    return "it has a space or a line break inside; it must be one single line";
  }
  return (
    "the address could not be read; the usual cause is a password containing / ? # @ or similar symbols. " +
    "Use a password with letters and numbers only"
  );
}
