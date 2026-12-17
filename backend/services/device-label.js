// A short, readable name for a browser sign-in, such as "Chrome on Android". Only what a person needs to tell
// their own devices apart; the full browser string is never stored.
export function deviceLabel(userAgent) {
  const ua = String(userAgent || "").slice(0, 400);
  if (!ua) return "Unknown device";

  let os = "";
  if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/CrOS/i.test(ua)) os = "ChromeOS";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "Mac";
  else if (/Linux|X11/i.test(ua)) os = "Linux";

  // Order matters: Edge, Opera and Samsung Internet also say "Chrome"; Chrome on iPhone says "CriOS".
  let browser = "";
  if (/EdgA?\/|Edge\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/SamsungBrowser/i.test(ua)) browser = "Samsung Internet";
  else if (/Firefox\/|FxiOS/i.test(ua)) browser = "Firefox";
  else if (/CriOS|Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && /Version\//i.test(ua)) browser = "Safari";

  if (browser && os) return `${browser} on ${os}`;
  if (browser) return browser;
  if (os) return `Browser on ${os}`;
  return "Unknown device";
}
