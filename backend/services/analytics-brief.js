/**
 * Deterministic "AI Data Analyst Briefing" builder.
 *
 * Pure functions only (no database, no network) so they are easy to test and so the
 * briefing still works, with identical quality guarantees, when Gemini is unavailable.
 * The same output is also handed to Gemini as "verified findings" so the model can
 * prioritise and explain them instead of inventing numbers.
 *
 * Design rules:
 *  - The selected focus tab decides what is shown (the Payroll tab never leads with hiring).
 *  - Plain language for HR / payroll staff: "unusually high", not "|z| >= 1.5".
 *  - Every finding carries an exact figure taken from the analytics snapshot.
 *  - Actions are specific (who / what / how many) and only appear when the data supports them.
 *  - Small samples are called out as caveats instead of being over-claimed.
 *  - Aggregates only: no names, emails, employee codes or referrer identities.
 */

export const BRIEF_FOCUS_OPTIONS = ["all", "hiring", "payroll", "board"];

export const FOCUS_LABELS = {
  all: "All metrics",
  hiring: "Hiring funnel",
  payroll: "Payroll & variance",
  board: "Board engagement",
};

const SMALL_SAMPLE_CANDIDATES = 10;
const SMALL_SAMPLE_PAYROLL = 5;
const SMALL_SAMPLE_REFERRALS = 5;

const peso = (value) => `₱${Math.round(Number(value) || 0).toLocaleString("en-US")}`;
const pct = (value) => `${Number(value) || 0}%`;
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const signed = (value) => `${value > 0 ? "+" : ""}${value}%`;

const STAGE_ACTIONS = {
  "Pending Application": (n) =>
    `Recruitment: contact the ${plural(n, "applicant")} still in Pending Application and collect the missing requirements.`,
  "Screening & Interview": (n) =>
    `Recruitment/HR: schedule or complete interviews for the ${plural(n, "candidate")} in Screening & Interview.`,
  "Pending Admin Approval": (n) =>
    `Admin Office: clear the ${plural(n, "approval")} waiting in Pending Admin Approval so hires can be verified.`,
};

function readinessBand(score) {
  if (score >= 80) return "strong";
  if (score >= 60) return "moderate";
  return "low";
}

function hiringSection(p) {
  const insights = [];
  const actions = [];
  const caveats = [];
  const counts = p.stageCounts || {};
  const total = p.totalCandidates || 0;

  if (total === 0) {
    return {
      headline: "Hiring: no candidates are in the pipeline yet.",
      insights: ["No candidates are in the hiring pipeline yet, so there is nothing to analyse."],
      actions: ["Recruitment: publish a job posting and share referral links to start filling the pipeline."],
      caveats,
    };
  }

  const activeTotal = (counts.pending || 0) + (counts.interview || 0) + (counts.approval || 0);
  const hired = counts.verified || 0;
  const rejected = counts.rejected || 0;

  // Stages that still hold in-progress candidates. A tie must not be reported as "most".
  const activeStages = [
    { stage: "Pending Application", count: counts.pending || 0 },
    { stage: "Screening & Interview", count: counts.interview || 0 },
    { stage: "Pending Admin Approval", count: counts.approval || 0 },
  ];
  const topCount = Math.max(...activeStages.map((s) => s.count));
  const tied = topCount > 0 ? activeStages.filter((s) => s.count === topCount) : [];
  let backlogHeadline = null;

  if (tied.length === 1) {
    const share = Math.round((topCount / activeTotal) * 100);
    insights.push(
      share > 50
        ? `Most in-progress candidates are waiting at "${tied[0].stage}": ${topCount} of ${activeTotal} (${share}%).`
        : `The largest backlog is at "${tied[0].stage}": ${topCount} of ${activeTotal} in-progress candidates (${share}%).`
    );
    backlogHeadline =
      share > 50
        ? `most candidates are waiting at "${tied[0].stage}"`
        : `the largest backlog is at "${tied[0].stage}"`;
  } else if (tied.length > 1) {
    insights.push(
      `In-progress candidates are spread evenly: ${tied.map((t) => `${t.count} at "${t.stage}"`).join(" and ")} (${activeTotal} in total).`
    );
    backlogHeadline = `${plural(activeTotal, "candidate")} ${activeTotal === 1 ? "is" : "are"} still in progress across ${tied.length} stages`;
  }
  for (const t of tied.slice(0, 2)) {
    const action = STAGE_ACTIONS[t.stage];
    if (action) actions.push(action(t.count));
  }

  insights.push(
    `${plural(total, "candidate")} across ${plural(p.activePostings, "open role")} (${p.demandRatio} per role): ` +
      `${hired} verified/hired (${pct(p.conversionRates?.overallHireRatePct)}) and ${rejected} rejected (${pct(p.conversionRates?.rejectionRatePct)}).`
  );

  insights.push(
    `${pct(p.conversionRates?.screenToInterviewPct)} of candidates reach an interview, and ${pct(p.conversionRates?.interviewToApprovalPct)} of those reach admin approval.`
  );

  insights.push(
    `Average candidate readiness is ${p.avgReadinessScore}/100 (${readinessBand(p.avgReadinessScore)}).`
  );
  if (p.avgReadinessScore < 60) {
    actions.push(
      "Recruitment: raise readiness by completing missing profile details and linking each candidate to a job posting."
    );
  }

  const referral = p.referralAnalytics;
  if (referral?.referrerCount > 0) {
    const top = referral.referrers[0];
    insights.push(
      `Referrals: ${plural(referral.totalReferred, "candidate")} referred by ${plural(referral.referrerCount, "staff member")}, ` +
        `${pct(referral.overallHireRatePct)} hired overall. The most dependable referrer converts at least ${pct(top.reliableRatePct)} (${top.hired} of ${top.referred}).`
    );
    if (referral.totalReferred < SMALL_SAMPLE_REFERRALS) {
      caveats.push(
        `Only ${plural(referral.totalReferred, "referral")} so far, so the referral ranking will shift quickly as more arrive.`
      );
    }
  }

  if (p.activePostings > 0 && p.demandRatio < 2) {
    actions.push(
      `Recruitment: applicant volume is low (${p.demandRatio} per open role); promote the referral links to widen the pipeline.`
    );
  }
  if (actions.length === 0) {
    actions.push("Recruitment: no bottleneck detected; keep the current screening pace and review again next cycle.");
  }

  if (total < SMALL_SAMPLE_CANDIDATES) {
    caveats.push(
      `Small sample: with ${plural(total, "candidate")}, each person moves the percentages noticeably, so treat rates as indicative.`
    );
  }

  const hiredSoFar = `${pct(p.conversionRates?.overallHireRatePct)} of ${plural(total, "candidate")} are hired so far`;
  const headline = backlogHeadline
    ? `Hiring: ${backlogHeadline}, and ${hiredSoFar}.`
    : `Hiring: no stage is backed up; ${hiredSoFar}.`;

  return { headline, insights, actions, caveats };
}

function payrollSection(pay) {
  const insights = [];
  const actions = [];
  const caveats = [];
  const n = pay.recordCount || 0;

  if (n === 0) {
    return {
      headline: "Payroll: there are no payroll records yet.",
      insights: ["No payroll records exist yet, so there is nothing to analyse."],
      actions: ["Payroll: create a payroll run to start tracking variance."],
      caveats,
    };
  }

  const records = Array.isArray(pay.records) ? pay.records : [];
  // An unusual-pay flag needs at least 2 of the 3 statistical methods to agree.
  const outlierCount = records.filter((r) => Array.isArray(r.methods) && r.methods.length >= 2).length;
  const highCount = records.filter((r) => /High/.test(r.flag || "")).length;
  const lowCount = records.filter((r) => /Low/.test(r.flag || "")).length;
  const pendingSync = Math.max(0, n - (pay.syncedCount ?? n));
  const flagged = pay.flaggedCount || 0;

  // 1. Review queue: the most decision-relevant finding.
  if (flagged === 0) {
    insights.push(`All ${plural(n, "payslip")} look consistent and are synced; nothing needs review before disbursement.`);
    actions.push("Payroll: proceed with the normal approval and disbursement steps.");
  } else {
    const parts = [];
    if (highCount) parts.push(`${highCount} unusually high`);
    if (lowCount) parts.push(`${lowCount} unusually low`);
    if (pendingSync) parts.push(`${pendingSync} not yet Auto-Synced`);
    const detail = parts.length ? ` (${parts.join(", ")})` : "";
    insights.push(`${flagged} of ${n} payslip${n === 1 ? "" : "s"} need review${detail}; the rest look normal.`);
    if (outlierCount > 0) {
      actions.push(
        `Payroll: verify the ${plural(outlierCount, "unusual payslip")} (hours, allowances, deductions) before disbursement.`
      );
    }
    if (pendingSync > 0) {
      actions.push(
        `Payroll: resolve the ${plural(pendingSync, "payslip")} that ${pendingSync === 1 ? "is" : "are"} not yet Auto-Synced before the cutoff.`
      );
    }
  }

  // 2. Run-over-run movement and forecast.
  const trend = pay.runTrend;
  if (trend?.runs?.length >= 2 && trend.latestNetChangePct != null && trend.comparedRuns) {
    insights.push(
      `Net payout for ${trend.comparedRuns.latest} moved ${signed(trend.latestNetChangePct)} versus ${trend.comparedRuns.previous}; ` +
        `${plural(trend.flaggedChangeCount, "employee")} changed by ${trend.changeThresholdPct}% or more.`
    );
    if (trend.flaggedChangeCount > 0) {
      actions.push(
        `Payroll: confirm the ${plural(trend.flaggedChangeCount, "payslip")} whose net pay shifted ${trend.changeThresholdPct}%+ since the last paid run.`
      );
    }
  }
  const forecast = trend?.forecast;
  if (forecast) {
    insights.push(
      `The next run is projected at about ${peso(forecast.next)} net (95% range ${peso(forecast.low)} to ${peso(forecast.high)}, ` +
        `${forecast.confidence} confidence, based on ${forecast.basedOn} paid runs).`
    );
    actions.push(
      `Payroll/Admin: budget roughly ${peso(forecast.next)} for the next run and compare it with actuals once it is processed.`
    );
  } else if (trend?.forecastNote) {
    caveats.push(trend.forecastNote);
  }

  // 3. Totals in plain language (median and the middle half, not standard deviation).
  const s = pay.statistics || {};
  insights.push(
    `${plural(n, "payslip record")} total ${peso(pay.totalGross)} gross and ${peso(pay.totalNet)} net (${pct(pay.netRetentionPct)} take-home). ` +
      `The typical payslip is ${peso(s.medianGross)}, and half of all payslips fall between ${peso(s.q1Gross)} and ${peso(s.q3Gross)}.`
  );

  // 4. Cost concentration.
  const depts = Array.isArray(pay.departmentBreakdown) ? pay.departmentBreakdown : [];
  if (depts.length >= 2 && pay.totalGross > 0) {
    const top = depts[0];
    insights.push(
      `${top.department} is the largest cost center at ${Math.round((top.gross / pay.totalGross) * 100)}% of gross pay (${plural(top.headcount, "staff member")}).`
    );
  }

  // Honest limits of the statistics.
  if (n < SMALL_SAMPLE_PAYROLL) {
    caveats.push(
      `Only ${plural(n, "payroll record")}: with so few payslips, "unusual" flags are indicative, not conclusive.`
    );
  } else if (pay.detection && pay.detection.peerComparedCount === 0) {
    caveats.push(
      `No role group has ${pay.detection.peerGroupMinSize}+ staff yet, so each payslip was compared with the whole organization instead of its peers.`
    );
  }

  const headline =
    flagged === 0
      ? `Payroll: all ${plural(n, "payslip")} look consistent, so disbursement can proceed.`
      : `Payroll: ${flagged} of ${n} payslip${n === 1 ? "" : "s"} need review before disbursement.`;

  return { headline, insights, actions, caveats };
}

function boardSection(b) {
  const insights = [];
  const actions = [];
  const caveats = [];

  if (!b || b.totalPosts === 0) {
    return {
      headline: "Main Board: there are no announcements yet.",
      insights: ["The Main Board has no announcements yet."],
      actions: ["Admin/HR/Payroll: publish a first announcement so staff have something to react to."],
      caveats,
    };
  }

  insights.push(
    `${plural(b.totalPosts, "announcement")} received ${plural(b.totalReactions, "reaction")} (${b.avgReactionsPerPost} per post).`
  );

  const sentiment = Object.entries(b.reactionSentiment || {}).filter(([, count]) => count > 0);
  if (sentiment.length > 0 && b.totalReactions > 0) {
    sentiment.sort((a, c) => c[1] - a[1]);
    const [name, count] = sentiment[0];
    insights.push(`The most common reaction is "${name}" (${Math.round((count / b.totalReactions) * 100)}% of reactions).`);
  }

  const share = Array.isArray(b.departmentShare) ? b.departmentShare : [];
  if (share.length >= 2) {
    insights.push(`${share[0].department} posts the most: ${share[0].posts} of ${b.totalPosts} announcements.`);
  }

  if (b.avgReactionsPerPost < 2) {
    actions.push(
      "Admin/HR/Payroll: engagement is low; post shorter updates with a clear question or milestone to prompt reactions."
    );
  } else {
    actions.push("Admin/HR/Payroll: keep the posting cadence and repeat the formats that earn the most reactions.");
  }
  if (b.totalPosts < 5) {
    caveats.push(`Only ${plural(b.totalPosts, "post")} so far, so engagement averages are not stable yet.`);
  }

  return {
    headline: `Main Board: ${plural(b.totalPosts, "announcement")} averaging ${b.avgReactionsPerPost} reactions each.`,
    insights,
    actions,
    caveats,
  };
}

/** Focus the caller asked for, or "all" when that section is not available to this role. */
export function resolveFocus(snapshot, focus) {
  const requested = BRIEF_FOCUS_OPTIONS.includes(focus) ? focus : "all";
  if (requested === "hiring" && !snapshot.pipelineAnalytics) return "all";
  if (requested === "payroll" && !snapshot.payrollAnalytics) return "all";
  return requested;
}

export function buildDeterministicBrief(snapshot, focus = "all", now = new Date()) {
  const effectiveFocus = resolveFocus(snapshot, focus);
  const hiring = snapshot.pipelineAnalytics ? hiringSection(snapshot.pipelineAnalytics) : null;
  const payroll = snapshot.payrollAnalytics ? payrollSection(snapshot.payrollAnalytics) : null;
  const board = snapshot.boardAnalytics ? boardSection(snapshot.boardAnalytics) : null;

  let sections;
  if (effectiveFocus === "hiring") sections = [hiring];
  else if (effectiveFocus === "payroll") sections = [payroll];
  else if (effectiveFocus === "board") sections = [board];
  else sections = [hiring, payroll, board];
  sections = sections.filter(Boolean);

  const single = sections.length === 1;
  const perSectionInsights = single ? 5 : 2;
  const perSectionActions = single ? 4 : 2;

  const insights = sections.flatMap((s) => s.insights.slice(0, perSectionInsights)).slice(0, 6);
  const recommendations = sections.flatMap((s) => s.actions.slice(0, perSectionActions)).slice(0, 5);
  const caveats = Array.from(new Set(sections.flatMap((s) => s.caveats))).slice(0, 3);

  // In the combined view the headline covers hiring and payroll (the urgent areas);
  // the board only leads when it is the only area this role can see.
  const urgent = sections.filter((s) => s !== board);
  const summary = (single || urgent.length === 0 ? sections : urgent).map((s) => s.headline).join(" ");

  return {
    source: "statistical-engine",
    focus: effectiveFocus,
    generatedAt: now.toISOString(),
    summary,
    insights,
    recommendations,
    caveats,
  };
}

/**
 * Instruction that keeps the model on the selected tab.
 */
export function focusInstruction(focus) {
  switch (focus) {
    case "hiring":
      return "Concentrate ONLY on the hiring pipeline, conversion, readiness and referrals. Do not discuss payroll or the board.";
    case "payroll":
      return "Concentrate ONLY on payroll: review queue, run-over-run change, forecast and cost concentration. Do not discuss hiring or the board.";
    case "board":
      return "Concentrate ONLY on Main Board engagement. Do not discuss hiring or payroll.";
    default:
      return "Cover the most important point from each available area (hiring, payroll, board), most urgent first.";
  }
}
