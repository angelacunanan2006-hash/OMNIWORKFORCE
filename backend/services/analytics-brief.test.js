import test from "node:test";
import assert from "node:assert/strict";
import { buildDeterministicBrief, resolveFocus } from "./analytics-brief.js";

// Mirrors the demo data a real admin sees: 11 candidates, 10 payroll records, 2 flagged.
function makeSnapshot(overrides = {}) {
  const records = [
    { flag: "High Gross Outlier", methods: ["Z-Score", "Modified Z / MAD"], flagged: true },
    { flag: "Pending Sync", methods: [], flagged: true },
    ...Array.from({ length: 8 }, () => ({ flag: "Normal", methods: [], flagged: false })),
  ];
  return {
    role: "Admin Office",
    boardAnalytics: {
      totalPosts: 4,
      totalReactions: 18,
      avgReactionsPerPost: 4.5,
      reactionSentiment: { like: 9, love: 4, celebrate: 5 },
      departmentShare: [
        { department: "Admin Office", posts: 3, reactions: 14 },
        { department: "Payroll Officers", posts: 1, reactions: 4 },
      ],
    },
    pipelineAnalytics: {
      totalCandidates: 11,
      activePostings: 2,
      demandRatio: 5.5,
      avgReadinessScore: 77,
      stageCounts: { pending: 1, interview: 0, approval: 0, verified: 9, rejected: 1 },
      conversionRates: {
        screenToInterviewPct: 90.91,
        interviewToApprovalPct: 100,
        overallHireRatePct: 81.82,
        rejectionRatePct: 9.09,
      },
      bottleneck: { stage: "Pending Application", count: 1 },
      referralAnalytics: {
        referrerCount: 2,
        totalReferred: 6,
        overallHireRatePct: 66.67,
        referrers: [{ referred: 4, hired: 3, reliableRatePct: 30.06 }],
      },
    },
    payrollAnalytics: {
      recordCount: 10,
      syncedCount: 9,
      syncRatePct: 90,
      totalGross: 220270,
      totalNet: 190000,
      netRetentionPct: 86.26,
      statistics: { medianGross: 20485, q1Gross: 18000, q3Gross: 24000, stdDevGross: 4742.48 },
      departmentBreakdown: [
        { department: "Operations", headcount: 6, gross: 150000 },
        { department: "Support", headcount: 4, gross: 70270 },
      ],
      flaggedCount: 2,
      detection: { peerComparedCount: 0, peerGroupMinSize: 5 },
      runTrend: {
        runs: [{}, {}],
        latestNetChangePct: 4.2,
        comparedRuns: { previous: "Nov 1-15", latest: "Nov 16-30" },
        flaggedChangeCount: 1,
        changeThresholdPct: 15,
        forecast: null,
        forecastNote: "Forecasting unlocks after 3 paid payroll runs (currently 2).",
      },
      records,
    },
    ...overrides,
  };
}

const all = (b) => [b.summary, ...b.insights, ...b.recommendations, ...b.caveats].join("\n");

test("payroll focus stays on payroll and never leads with hiring", () => {
  const b = buildDeterministicBrief(makeSnapshot(), "payroll");
  assert.equal(b.focus, "payroll");
  assert.match(b.summary, /^Payroll: 2 of 10 payslips need review/);
  assert.doesNotMatch(all(b), /candidate|Pending Application|Hiring|referral/i);
});

test("payroll review queue splits unusual pay from not-synced records", () => {
  const b = buildDeterministicBrief(makeSnapshot(), "payroll");
  assert.match(b.insights[0], /1 unusually high, 1 not yet Auto-Synced/);
  assert.ok(b.recommendations.some((r) => /verify the 1 unusual payslip/.test(r)));
  assert.ok(b.recommendations.some((r) => /resolve the 1 payslip that is not yet Auto-Synced/.test(r)));
});

test("hiring focus leads with the bottleneck and gives a stage-specific action", () => {
  const b = buildDeterministicBrief(makeSnapshot(), "hiring");
  assert.equal(b.focus, "hiring");
  assert.match(b.insights[0], /"Pending Application": 1 of 1 \(100%\)/);
  assert.match(b.recommendations[0], /^Recruitment: contact the 1 applicant still in Pending Application/);
  assert.doesNotMatch(all(b), /payroll|payslip/i);
});

test("a tied backlog is reported as evenly spread, never as 'most'", () => {
  const snap = makeSnapshot();
  snap.pipelineAnalytics.stageCounts = { pending: 1, interview: 1, approval: 0, verified: 8, rejected: 1 };
  snap.pipelineAnalytics.bottleneck = { stage: "Pending Application", count: 1 };
  const b = buildDeterministicBrief(snap, "hiring");
  assert.match(b.insights[0], /spread evenly: 1 at "Pending Application" and 1 at "Screening & Interview" \(2 in total\)/);
  assert.doesNotMatch(b.insights[0], /Most/);
  assert.match(b.summary, /2 candidates are still in progress across 2 stages/);
  assert.equal(b.recommendations.filter((r) => /^Recruitment/.test(r)).length >= 2, true);
});

test("a stage holding under half of the backlog is called the largest, not 'most'", () => {
  const snap = makeSnapshot();
  snap.pipelineAnalytics.stageCounts = { pending: 2, interview: 1, approval: 1, verified: 6, rejected: 1 };
  const b = buildDeterministicBrief(snap, "hiring");
  assert.match(b.insights[0], /^The largest backlog is at "Pending Application": 2 of 4 in-progress candidates \(50%\)/);
  assert.match(b.summary, /the largest backlog is at "Pending Application"/);
});

test("pending-sync action uses the right verb for plural counts", () => {
  const snap = makeSnapshot();
  snap.payrollAnalytics.syncedCount = 7;
  const b = buildDeterministicBrief(snap, "payroll");
  assert.ok(b.recommendations.some((r) => /resolve the 3 payslips that are not yet Auto-Synced/.test(r)));
});

test("output is plain language and uses correct singular/plural grammar", () => {
  for (const focus of ["all", "hiring", "payroll", "board"]) {
    const text = all(buildDeterministicBrief(makeSnapshot(), focus));
    assert.doesNotMatch(text, /σ|z-score|\(s\)/i, `focus ${focus} leaked jargon or "(s)"`);
  }
});

test("briefing carries aggregates only: no emails or personal identifiers", () => {
  const text = all(buildDeterministicBrief(makeSnapshot(), "all"));
  assert.doesNotMatch(text, /@|EMP-|employeeCode/);
});

test("combined view covers hiring and payroll headlines within sane limits", () => {
  const b = buildDeterministicBrief(makeSnapshot(), "all");
  assert.equal(b.focus, "all");
  assert.match(b.summary, /Hiring:.*Payroll:/);
  assert.ok(b.insights.length <= 6 && b.recommendations.length <= 5);
});

test("a role without payroll access falls back to the combined view", () => {
  const snap = makeSnapshot({ payrollAnalytics: null });
  assert.equal(resolveFocus(snap, "payroll"), "all");
  const b = buildDeterministicBrief(snap, "payroll");
  assert.equal(b.focus, "all");
  assert.doesNotMatch(all(b), /payslip/i);
});

test("unknown focus values are treated as the combined view", () => {
  assert.equal(resolveFocus(makeSnapshot(), "../../etc/passwd"), "all");
});

test("small payroll samples are called out instead of over-claimed", () => {
  const snap = makeSnapshot();
  snap.payrollAnalytics.recordCount = 3;
  snap.payrollAnalytics.syncedCount = 3;
  snap.payrollAnalytics.flaggedCount = 0;
  snap.payrollAnalytics.records = [];
  const b = buildDeterministicBrief(snap, "payroll");
  assert.ok(b.caveats.some((c) => /Only 3 payroll records/.test(c)));
  assert.match(b.summary, /all 3 payslips look consistent/);
});

test("with enough staff but no peer group, the caveat explains the baseline used", () => {
  const b = buildDeterministicBrief(makeSnapshot(), "payroll");
  assert.ok(b.caveats.some((c) => /whole organization instead of its peers/.test(c)));
});

test("forecast is reported with its range and confidence when available", () => {
  const snap = makeSnapshot();
  snap.payrollAnalytics.runTrend.forecast = { next: 200000, low: 180000, high: 220000, confidence: "medium", basedOn: 5 };
  const b = buildDeterministicBrief(snap, "payroll");
  assert.ok(b.insights.some((i) => /projected at about ₱200,000 net \(95% range ₱180,000 to ₱220,000, medium confidence, based on 5 paid runs\)/.test(i)));
  assert.ok(b.recommendations.some((r) => /budget roughly ₱200,000/.test(r)));
});

test("healthy payroll says so and recommends proceeding", () => {
  const snap = makeSnapshot();
  snap.payrollAnalytics.flaggedCount = 0;
  snap.payrollAnalytics.syncedCount = 10;
  snap.payrollAnalytics.records = snap.payrollAnalytics.records.map((r) => ({ ...r, flag: "Normal", methods: [], flagged: false }));
  const b = buildDeterministicBrief(snap, "payroll");
  assert.match(b.summary, /all 10 payslips look consistent/);
  assert.match(b.recommendations[0], /proceed with the normal approval/);
});

test("empty pipeline and empty payroll give a clear starting point", () => {
  const snap = makeSnapshot();
  snap.pipelineAnalytics.totalCandidates = 0;
  snap.payrollAnalytics.recordCount = 0;
  assert.match(buildDeterministicBrief(snap, "hiring").summary, /no candidates are in the pipeline yet/);
  assert.match(buildDeterministicBrief(snap, "payroll").summary, /no payroll records yet/);
});

test("every brief reports its source, focus and timestamp for the UI", () => {
  const b = buildDeterministicBrief(makeSnapshot(), "board", new Date("2026-12-09T12:00:00Z"));
  assert.equal(b.source, "statistical-engine");
  assert.equal(b.focus, "board");
  assert.equal(b.generatedAt, "2026-12-09T12:00:00.000Z");
  assert.match(b.insights[0], /4 announcements received 18 reactions \(4\.5 per post\)/);
});
