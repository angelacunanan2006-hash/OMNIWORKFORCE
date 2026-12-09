/**
 * The Gemini path of the AI briefing, with the Google client replaced by a fake (no key, no
 * network). Proves: the prompt is focus-aware and contains aggregates only (no personal data),
 * good answers are used and bounded, and every kind of failure falls back to the statistics
 * engine instead of breaking the page.
 *
 * Run with: node --experimental-test-module-mocks --test <this file>
 */
import test, { before, mock } from "node:test";
import assert from "node:assert/strict";

delete process.env.DATABASE_URL;
delete process.env.VERCEL;
process.env.GEMINI_API_KEY = "fake-key-for-tests";

const calls = [];
let behavior = () => ({ text: "{}" });

class FakeGoogleGenAI {
  models = {
    generateContent: async (args) => {
      calls.push(args);
      return behavior(args);
    },
  };
}
mock.module("@google/genai", {
  namedExports: { GoogleGenAI: FakeGoogleGenAI, ThinkingLevel: { LOW: "LOW" } },
});

const { bootstrapDatabase } = await import("../config/bootstrapDemo.js");
const db = (await import("../config/db.js")).default;
const { generateAiAnalyticsBrief, computeWorkforceAnalytics } = await import("./analytics.service.js");

let admin;
let personalValues = [];

before(async () => {
  await bootstrapDatabase();
  admin = (await db.query("SELECT id, role FROM users WHERE role = 'Admin Office' LIMIT 1")).rows[0];
  // Every name, email, phone and employee code stored in the demo data must stay out of the prompt.
  for (const table of ["applicants", "payroll_records", "payslips", "users"]) {
    const { rows } = await db.query(`SELECT * FROM ${table}`);
    for (const row of rows) {
      for (const [key, value] of Object.entries(row)) {
        if (/name|email|phone|code/i.test(key) && typeof value === "string" && value.trim().length >= 4) {
          personalValues.push(value.trim());
        }
      }
    }
  }
  personalValues = [...new Set(personalValues)];
});

const good = JSON.stringify({
  summary: "Two payslips need review before payroll is released.",
  insights: ["2 of 10 payslips need review.", "Net payout moved -2.02%.", "Typical payslip is ₱20,485."],
  recommendations: ["Payroll: verify the 1 unusual payslip before disbursement."],
});

test("a good Gemini answer is used, and keeps the engine's data-quality notes", async () => {
  calls.length = 0;
  behavior = () => ({ text: good });
  const brief = await generateAiAnalyticsBrief(admin, "payroll");
  assert.equal(brief.source, "gemini-ai");
  assert.equal(brief.focus, "payroll");
  assert.equal(brief.summary, "Two payslips need review before payroll is released.");
  assert.equal(brief.insights.length, 3);
  assert.ok(Array.isArray(brief.caveats), "caveats still come from the statistics engine");
  assert.ok(brief.generatedAt);
});

test("the prompt is focus-aware and grounds the model in verified findings", async () => {
  calls.length = 0;
  behavior = () => ({ text: good });
  await generateAiAnalyticsBrief(admin, "payroll");
  const prompt = calls[0].contents;
  assert.match(prompt, /Concentrate ONLY on payroll/);
  assert.match(prompt, /Verified findings/);
  assert.match(prompt, /Never invent numbers/);
  assert.match(prompt, /plain language/);
  assert.equal(calls[0].config.responseMimeType, "application/json");

  calls.length = 0;
  await generateAiAnalyticsBrief(admin, "hiring");
  assert.match(calls[0].contents, /Concentrate ONLY on the hiring pipeline/);
});

test("the prompt contains aggregates only: no names, emails, phone numbers or employee codes", async () => {
  calls.length = 0;
  behavior = () => ({ text: good });
  for (const focus of ["all", "hiring", "payroll", "board"]) await generateAiAnalyticsBrief(admin, focus);
  assert.ok(personalValues.length > 5, "the check only means something if there is personal data to look for");
  const everything = calls.map((c) => c.contents).join("\n");
  const leaked = personalValues.filter((value) => everything.includes(value));
  assert.deepEqual(leaked, [], `personal data reached the AI prompt: ${leaked.slice(0, 3).join(", ")}`);
  assert.doesNotMatch(everything, /@[a-z0-9-]+\.[a-z]{2,}/i, "no email-looking text in the prompt");
});

test("markdown fences around the JSON are tolerated", async () => {
  behavior = () => ({ text: "```json\n" + good + "\n```" });
  assert.equal((await generateAiAnalyticsBrief(admin, "all")).source, "gemini-ai");
});

test("oversized answers are cut to safe limits", async () => {
  behavior = () => ({
    text: JSON.stringify({
      summary: "s".repeat(2000),
      insights: Array.from({ length: 9 }, () => "i".repeat(900)),
      recommendations: Array.from({ length: 9 }, () => "r".repeat(900)),
    }),
  });
  const brief = await generateAiAnalyticsBrief(admin, "all");
  assert.ok(brief.summary.length <= 500);
  assert.ok(brief.insights.length <= 4 && brief.insights.every((x) => x.length <= 300));
  assert.ok(brief.recommendations.length <= 4 && brief.recommendations.every((x) => x.length <= 300));
});

test("malformed, empty or wrongly shaped answers fall back to the statistics engine", async () => {
  const badAnswers = [
    "this is not json",
    "",
    JSON.stringify({ summary: "x", insights: [], recommendations: [] }),
    JSON.stringify({ summary: 5, insights: "no", recommendations: null }),
    JSON.stringify([1, 2, 3]),
  ];
  for (const text of badAnswers) {
    behavior = () => ({ text });
    const brief = await generateAiAnalyticsBrief(admin, "payroll");
    assert.equal(brief.source, "statistical-engine", `answer ${JSON.stringify(text).slice(0, 30)}`);
    assert.equal(brief.focus, "payroll");
    assert.match(brief.summary, /^Payroll:/);
  }
});

test("a failing model never breaks the page", async () => {
  behavior = () => {
    throw Object.assign(new Error("boom"), { status: 500 });
  };
  const brief = await generateAiAnalyticsBrief(admin, "hiring");
  assert.equal(brief.source, "statistical-engine");
  assert.match(brief.summary, /^Hiring:/);
});

test("when the first model is out of quota the next model is tried", async () => {
  calls.length = 0;
  let n = 0;
  behavior = () => {
    n += 1;
    if (n === 1) throw Object.assign(new Error("RESOURCE_EXHAUSTED: quota"), { status: 429 });
    return { text: good };
  };
  const brief = await generateAiAnalyticsBrief(admin, "all");
  assert.equal(brief.source, "gemini-ai");
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].model, calls[1].model);
});

test("with no API key the engine answers on its own", async () => {
  const saved = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "MY_GEMINI_API_KEY";
  calls.length = 0;
  const brief = await generateAiAnalyticsBrief(admin, "all");
  process.env.GEMINI_API_KEY = saved;
  assert.equal(brief.source, "statistical-engine");
  assert.equal(calls.length, 0, "no request is sent to Google without a real key");
});

test("the Admin's security panel shows real facts, including weak ones", async () => {
  const { securityPosture } = await computeWorkforceAnalytics(admin);
  const row = (part) => securityPosture.controls.find((c) => c.name.includes(part));
  assert.ok(securityPosture.controls.every((c) => c.level === "ok" || c.level === "warn"));
  // Nobody has enrolled in this fresh in-memory database, so the panel must NOT say "Enforced".
  assert.equal(row("Two-Step").level, "warn");
  assert.match(row("Two-Step").detail, /None of the \d+ Admin Office and Payroll account/);
  assert.equal(row("Database").status, "Temporary");
  assert.equal(row("Rate Limits").level, "warn");
  assert.match(row("Audit").detail, /events? recorded/);
});

test("other roles do not see infrastructure or audit facts", async () => {
  const { rows } = await db.query("SELECT id, role FROM users WHERE role <> 'Admin Office' LIMIT 1");
  const { securityPosture } = await computeWorkforceAnalytics(rows[0]);
  assert.equal(securityPosture.controls.find((c) => /Database|Audit|Two-Step/.test(c.name)), undefined);
});
