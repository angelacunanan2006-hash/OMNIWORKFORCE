#!/usr/bin/env node
/**
 * Asks the live site whether it is healthy. Used by the scheduled "Uptime check" workflow, and you can
 * run it yourself:
 *   SITE_URL=https://omniworkforce.vercel.app node scripts/check-site.mjs
 * It checks three things: the web page loads, the server answers (/api/health), and the server can
 * reach its database (/api/ready). It prints only status words and timings, never any data.
 * Exit code 0 = healthy, 1 = something is wrong (so a scheduled run shows up as failed).
 */
import { pathToFileURL } from "node:url";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function once(fetchImpl, url, timeoutMs) {
  const started = Date.now();
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": "omniworkforce-uptime-check" } });
  const text = await response.text();
  return { status: response.status, text, ms: Date.now() - started };
}

export const CHECKS = [
  {
    name: "web page",
    path: "/",
    ok: ({ status, text }) => status === 200 && /<div id="root"|<html/i.test(text),
    why: ({ status }) => `answered with status ${status}`,
  },
  {
    name: "server",
    path: "/api/health",
    ok: ({ status, text }) => status === 200 && safeJson(text)?.status === "ok",
    why: ({ status }) => `answered with status ${status}`,
  },
  {
    name: "database",
    path: "/api/ready",
    ok: ({ status, text }) => status === 200 && safeJson(text)?.status === "ready" && safeJson(text)?.database === "ok",
    why: ({ status }) => `answered with status ${status}`,
  },
];

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Runs every check, retrying a failed one a few times (a cold start is slow, not broken). */
export async function runChecks({ baseUrl, fetchImpl = fetch, attempts = 3, delayMs = 8000, timeoutMs = 25000, log = console.log } = {}) {
  const root = String(baseUrl || "").replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(root)) throw new Error("SITE_URL must start with http:// or https://");
  const failures = [];
  for (const check of CHECKS) {
    let last = "no answer";
    let passed = false;
    for (let attempt = 1; attempt <= attempts && !passed; attempt += 1) {
      try {
        const result = await once(fetchImpl, `${root}${check.path}`, timeoutMs);
        if (check.ok(result)) {
          log(`  OK    ${check.name} (${result.ms} ms)`);
          passed = true;
        } else {
          last = check.why(result);
        }
      } catch (error) {
        last = error?.name === "TimeoutError" ? `did not answer within ${timeoutMs / 1000} seconds` : `could not be reached (${error?.cause?.code || error?.name || "error"})`;
      }
      if (!passed && attempt < attempts) await sleep(delayMs);
    }
    if (!passed) {
      log(`  FAIL  ${check.name} ${last}`);
      failures.push({ name: check.name, reason: last });
    }
  }
  return { healthy: failures.length === 0, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const baseUrl = process.env.SITE_URL || "https://omniworkforce.vercel.app";
  console.log(`OmniWorkforce uptime check: ${baseUrl}\n`);
  const { healthy } = await runChecks({ baseUrl });
  console.log(healthy ? "\nThe site is healthy." : "\nThe site is NOT healthy.");
  process.exit(healthy ? 0 : 1);
}
