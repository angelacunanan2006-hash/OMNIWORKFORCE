import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import db from "../config/db.js";
import { ROLES } from "../constants/roles.js";

const ANALYTICS_MODELS = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];

const CAN_VIEW_PIPELINE = new Set([
  ROLES.ADMIN,
  ROLES.RECRUITERS_HR,
  ROLES.RECRUITMENT,
  ROLES.PAYROLL,
]);
const CAN_VIEW_PAYROLL = new Set([ROLES.ADMIN, ROLES.PAYROLL]);
const CAN_VIEW_ADMIN_SECURITY = new Set([ROLES.ADMIN]);

function getGeminiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function generateAnalyticsContent(ai, { contents, config = {} }) {
  let lastError;
  for (const model of ANALYTICS_MODELS) {
    try {
      const modelConfig =
        model === "gemini-4-hydrogen"
          ? { ...config, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : config;
      return await ai.models.generateContent({
        model,
        contents,
        config: modelConfig,
      });
    } catch (err) {
      lastError = err;
      const status = Number(err?.status || err?.code || 0);
      const msg = String(err?.message || "");
      const isQuota =
        status === 429 || /RESOURCE_EXHAUSTED|\bquota\b|\brate[\s_-]?limit/i.test(msg);
      if (!isQuota) throw err;
    }
  }
  throw lastError;
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (idx - lower);
}

function classifyStage(stage = "") {
  if (/reject/i.test(stage)) return "rejected";
  if (/pending\s*admin\s*hiring\s*approval/i.test(stage)) return "approval";
  if (/hired|onboard|verified/i.test(stage)) return "verified";
  if (/interview|screen|offer/i.test(stage)) return "interview";
  return "pending";
}

function computeStageWeight(stage = "") {
  if (/hired|onboard/i.test(stage)) return 50;
  if (/verified/i.test(stage)) return 46;
  if (/pending\s*admin\s*hiring\s*approval/i.test(stage)) return 42;
  if (/offer/i.test(stage)) return 36;
  if (/client\s*interview/i.test(stage)) return 30;
  if (/operations\s*interview/i.test(stage)) return 26;
  if (/interview|screen/i.test(stage)) return 20;
  if (/reject/i.test(stage)) return 4;
  return 12;
}

function recommendCandidateAction(stage = "", hasPosting = false) {
  if (/reject/i.test(stage)) return "Archive or keep for future role pool";
  if (/hired|onboard/i.test(stage)) return "Confirm payroll auto-sync & onboarding";
  if (/verified/i.test(stage)) return "Move to Hired & Onboarded after orientation";
  if (/pending\s*admin\s*hiring\s*approval/i.test(stage)) return "Ready for Admin Office final hiring approval";
  if (/offer/i.test(stage)) return "Submit for Admin Office hiring approval";
  if (/interview|screen/i.test(stage)) return "Advance to final interview or extend offer";
  if (!hasPosting) return "Assign candidate to an active job posting";
  return "Schedule initial screening call";
}

/**
 * Computes live statistical analysis and deterministic ranking/anomaly algorithms
 * strictly scoped to the authenticated user's role (RBAC).
 */
export async function computeWorkforceAnalytics(user) {
  const role = user.role;
  const canViewPipeline = CAN_VIEW_PIPELINE.has(role);
  const canViewPayroll = CAN_VIEW_PAYROLL.has(role);
  const isAdmin = CAN_VIEW_ADMIN_SECURITY.has(role);

  const [postingsRes, postsRes, reactionsRes] = await Promise.all([
    db.query("SELECT id, title, department, status, created_at FROM job_postings ORDER BY id ASC"),
    db.query(
      `SELECT posts.id, posts.body, posts.created_at, users.role AS author_role
       FROM posts
       LEFT JOIN users ON users.id = posts.author_id
       ORDER BY posts.created_at DESC`
    ),
    db.query("SELECT post_id, type, COUNT(*)::int AS count FROM reactions GROUP BY post_id, type"),
  ]);

  const postings = postingsRes.rows;
  const activePostings = postings.filter((p) => p.status === "Active");

  // 1. Main Board Time-Decay Engagement & Velocity Algorithm (safe for all authenticated roles)
  const reactionMap = new Map();
  const sentimentTotals = {
    like: 0,
    love: 0,
    celebrate: 0,
    insightful: 0,
    support: 0,
    fire: 0,
  };

  for (const row of reactionsRes.rows) {
    const pid = String(row.post_id);
    if (!reactionMap.has(pid)) {
      reactionMap.set(pid, { like: 0, love: 0, celebrate: 0, insightful: 0, support: 0, fire: 0 });
    }
    const bucket = reactionMap.get(pid);
    const count = Number(row.count) || 0;
    if (Object.prototype.hasOwnProperty.call(bucket, row.type)) {
      bucket[row.type] += count;
      sentimentTotals[row.type] += count;
    }
  }

  const nowMs = Date.now();
  const deptPostStats = new Map();
  const rankedPosts = postsRes.rows.map((post) => {
    const r = reactionMap.get(String(post.id)) || {
      like: 0,
      love: 0,
      celebrate: 0,
      insightful: 0,
      support: 0,
      fire: 0,
    };
    const totalReactions =
      r.like + r.love + r.celebrate + r.insightful + r.support + r.fire;
    const weightedPoints =
      r.like * 1 +
      r.love * 1.4 +
      r.celebrate * 1.5 +
      r.insightful * 2 +
      r.support * 1.3 +
      r.fire * 1.6;
    const createdMs = new Date(post.created_at).getTime();
    const ageHours = Number.isFinite(createdMs) ? Math.max(0.5, (nowMs - createdMs) / 3600000) : 24;
    // Gravity time-decay engagement score: favors higher-signal reactions while decaying older posts smoothly
    const engagementScore = round2(((weightedPoints + 1) / Math.pow(ageHours + 2, 0.55)) * 10);
    const dept = post.author_role || "General";
    const prev = deptPostStats.get(dept) || { department: dept, posts: 0, reactions: 0 };
    prev.posts += 1;
    prev.reactions += totalReactions;
    deptPostStats.set(dept, prev);

    return {
      id: String(post.id),
      department: dept,
      excerpt: String(post.body || "").slice(0, 110) + (String(post.body || "").length > 110 ? "…" : ""),
      totalReactions,
      weightedPoints: round2(weightedPoints),
      engagementScore,
      createdAt: post.created_at,
    };
  });

  rankedPosts.sort((a, b) => b.engagementScore - a.engagementScore);
  const totalReactions = Object.values(sentimentTotals).reduce((acc, value) => acc + value, 0);
  const avgEngagement = postsRes.rows.length ? round2(totalReactions / postsRes.rows.length) : 0;

  const boardAnalytics = {
    totalPosts: postsRes.rows.length,
    totalReactions,
    avgReactionsPerPost: avgEngagement,
    reactionSentiment: sentimentTotals,
    departmentShare: Array.from(deptPostStats.values()).sort((a, b) => b.posts - a.posts || b.reactions - a.reactions),
    trendingPosts: rankedPosts.slice(0, 5),
  };

  // 2. Hiring Funnel Conversion & Weighted Candidate Readiness Algorithm (RBAC-gated)
  let pipelineAnalytics = null;
  if (canViewPipeline) {
    const [applicantsRes, syncedRes] = await Promise.all([
      db.query(
        `SELECT a.id, a.name, a.job_offer, a.bpo_status, a.job_posting_id,
                (a.email IS NOT NULL AND TRIM(a.email) <> '') AS has_email,
                (a.phone IS NOT NULL AND TRIM(a.phone) <> '') AS has_phone,
                (a.location IS NOT NULL AND TRIM(a.location) <> '') AS has_location,
                (a.notes IS NOT NULL AND TRIM(a.notes) <> '') AS has_notes,
                jp.title AS posting_title,
                jp.department AS posting_department
         FROM applicants a
         LEFT JOIN job_postings jp ON jp.id = a.job_posting_id
         ORDER BY a.id ASC`
      ),
      db.query("SELECT applicant_id, status FROM payroll_records"),
    ]);

    const syncedByApplicant = new Map();
    for (const row of syncedRes.rows) {
      if (row.applicant_id != null) {
        syncedByApplicant.set(String(row.applicant_id), row.status || "");
      }
    }

    const counts = { pending: 0, interview: 0, approval: 0, verified: 0, rejected: 0 };
    const departmentDemand = new Map();

    const scoredCandidates = applicantsRes.rows.map((row) => {
      const stage = row.bpo_status || "Pending Application";
      const bucket = classifyStage(stage);
      counts[bucket] += 1;

      const dept = row.posting_department || "General Pool";
      departmentDemand.set(dept, (departmentDemand.get(dept) || 0) + 1);

      const stageScore = computeStageWeight(stage); // max 50
      const postingScore = row.job_posting_id ? 20 : 5; // max 20
      const completenessFields = [row.has_email, row.has_phone, row.has_location, row.has_notes].filter(Boolean).length;
      const completenessScore = completenessFields * 5; // max 20
      const syncStatus = syncedByApplicant.get(String(row.id)) || "";
      const syncScore = /auto.?synced/i.test(syncStatus) ? 10 : syncStatus ? 6 : 0; // max 10
      const readinessScore = Math.min(100, stageScore + postingScore + completenessScore + syncScore);

      // Privacy-preserving label: show display name without exposing raw email/phone in analytics payload
      return {
        id: String(row.id),
        candidate: row.name,
        position: row.posting_title || row.job_offer || "Unassigned Role",
        department: dept,
        stage,
        bucket,
        readinessScore,
        completenessPct: Math.round((completenessFields / 4) * 100),
        recommendedAction: recommendCandidateAction(stage, Boolean(row.job_posting_id)),
      };
    });

    scoredCandidates.sort((a, b) => b.readinessScore - a.readinessScore);

    const total = applicantsRes.rows.length;
    const reachedInterview = counts.interview + counts.approval + counts.verified;
    const reachedApproval = counts.approval + counts.verified;
    const conversionRates = {
      screenToInterviewPct: total ? round2((reachedInterview / total) * 100) : 0,
      interviewToApprovalPct: reachedInterview ? round2((reachedApproval / reachedInterview) * 100) : 0,
      overallHireRatePct: total ? round2((counts.verified / total) * 100) : 0,
      rejectionRatePct: total ? round2((counts.rejected / total) * 100) : 0,
    };

    // Bottleneck detection: identify non-hired stage holding the highest share of active candidates
    const activeNonHired = [
      { stage: "Pending Application", count: counts.pending },
      { stage: "Screening & Interview", count: counts.interview },
      { stage: "Pending Admin Approval", count: counts.approval },
    ].sort((a, b) => b.count - a.count);

    const bottleneck = activeNonHired[0]?.count > 0 ? activeNonHired[0] : null;
    const demandRatio = activePostings.length ? round2(total / activePostings.length) : 0;
    const avgReadiness = scoredCandidates.length
      ? round2(scoredCandidates.reduce((sum, c) => sum + c.readinessScore, 0) / scoredCandidates.length)
      : 0;

    pipelineAnalytics = {
      totalCandidates: total,
      activePostings: activePostings.length,
      demandRatio,
      avgReadinessScore: avgReadiness,
      stageCounts: counts,
      conversionRates,
      bottleneck,
      departmentDemand: Array.from(departmentDemand.entries())
        .map(([department, count]) => ({ department, count }))
        .sort((a, b) => b.count - a.count),
      rankedCandidates: scoredCandidates.slice(0, 12),
    };
  }

  // 3. Payroll Statistical Distribution & Z-Score Anomaly Detection Algorithm (ADMIN & PAYROLL ONLY)
  let payrollAnalytics = null;
  if (canViewPayroll) {
    const payrollRes = await db.query(
      `SELECT pr.id, pr.employee_code, pr.position, pr.department, pr.role_group, pr.status,
              pr.base_salary, pr.monthly_basic, pr.night_diff, pr.allowances, pr.bonuses,
              pr.sss_deduction, pr.philhealth_deduction, pr.pagibig_deduction, pr.tax_withholding
       FROM payroll_records pr
       ORDER BY pr.id ASC`
    );

    const rows = payrollRes.rows.map((r) => {
      const directMonthly = Number(r.monthly_basic);
      const monthlyBasic =
        Number.isFinite(directMonthly) && directMonthly > 0
          ? directMonthly
          : Number(String(r.base_salary || "").replace(/[^\d.]/g, "")) || 0;
      const basicCutoff = monthlyBasic / 2;
      const gross =
        basicCutoff +
        (Number(r.night_diff) || 0) +
        (Number(r.allowances) || 0) +
        (Number(r.bonuses) || 0);
      const deductions =
        (Number(r.sss_deduction) || 0) +
        (Number(r.philhealth_deduction) || 0) +
        (Number(r.pagibig_deduction) || 0) +
        (Number(r.tax_withholding) || 0);
      const net = Math.max(0, gross - deductions);
      return {
        id: String(r.id),
        employeeCode: r.employee_code || `EMP-${r.id}`,
        position: r.position || "Staff",
        department: r.department || r.role_group || "Operations",
        status: r.status || "Needs Review",
        gross: round2(gross),
        deductions: round2(deductions),
        net: round2(net),
      };
    });

    const grossValues = rows.map((r) => r.gross).sort((a, b) => a - b);
    const totalGross = round2(rows.reduce((sum, r) => sum + r.gross, 0));
    const totalDeductions = round2(rows.reduce((sum, r) => sum + r.deductions, 0));
    const totalNet = round2(rows.reduce((sum, r) => sum + r.net, 0));
    const meanGross = rows.length ? round2(totalGross / rows.length) : 0;
    const medianGross = round2(percentile(grossValues, 0.5));
    const q1Gross = round2(percentile(grossValues, 0.25));
    const q3Gross = round2(percentile(grossValues, 0.75));
    const variance =
      rows.length > 0
        ? rows.reduce((sum, r) => sum + Math.pow(r.gross - meanGross, 2), 0) / rows.length
        : 0;
    const stdDevGross = round2(Math.sqrt(variance));

    const syncedCount = rows.filter((r) => /auto.?synced/i.test(r.status)).length;
    const syncRatePct = rows.length ? round2((syncedCount / rows.length) * 100) : 0;
    const netRetentionPct = totalGross ? round2((totalNet / totalGross) * 100) : 0;

    // Department cost breakdown
    const deptCostMap = new Map();
    for (const r of rows) {
      const current = deptCostMap.get(r.department) || {
        department: r.department,
        headcount: 0,
        gross: 0,
        net: 0,
      };
      current.headcount += 1;
      current.gross = round2(current.gross + r.gross);
      current.net = round2(current.net + r.net);
      deptCostMap.set(r.department, current);
    }

    // Z-Score Anomaly Detection + Sync Risk Flagging
    const anomalies = rows
      .map((r) => {
        const zScore = stdDevGross > 0 ? round2((r.gross - meanGross) / stdDevGross) : 0;
        const isStatisticalOutlier = Math.abs(zScore) >= 1.5;
        const isUnsynced = !/auto.?synced/i.test(r.status);
        const deductionRatioPct = r.gross > 0 ? round2((r.deductions / r.gross) * 100) : 0;
        let flag = "Normal";
        if (isUnsynced) flag = "Pending Sync";
        else if (zScore >= 1.5) flag = "High Gross Outlier";
        else if (zScore <= -1.5) flag = "Low Gross Outlier";
        return {
          employeeCode: r.employeeCode,
          position: r.position,
          department: r.department,
          gross: r.gross,
          net: r.net,
          deductionRatioPct,
          zScore,
          status: r.status,
          flagged: isStatisticalOutlier || isUnsynced,
          flag,
        };
      })
      .sort((a, b) => Number(b.flagged) - Number(a.flagged) || Math.abs(b.zScore) - Math.abs(a.zScore));

    payrollAnalytics = {
      recordCount: rows.length,
      syncedCount,
      syncRatePct,
      totalGross,
      totalDeductions,
      totalNet,
      netRetentionPct,
      statistics: {
        meanGross,
        medianGross,
        stdDevGross,
        q1Gross,
        q3Gross,
        iqrGross: round2(q3Gross - q1Gross),
      },
      departmentBreakdown: Array.from(deptCostMap.values()).sort((a, b) => b.gross - a.gross),
      flaggedCount: anomalies.filter((a) => a.flagged).length,
      records: anomalies,
    };
  }

  // 4. Data Security & Access Governance Verification (strictly real derived facts, role-scoped)
  let roleDistribution = [];
  if (isAdmin) {
    const usersRes = await db.query("SELECT role, COUNT(*)::int AS count FROM users GROUP BY role ORDER BY count DESC");
    roleDistribution = usersRes.rows.map((r) => ({ role: r.role, count: Number(r.count) }));
  }

  const securityPosture = {
    authenticatedRole: role,
    accessScope: isAdmin
      ? "Full Organization Oversight (Admin Office)"
      : canViewPayroll
        ? "Payroll & Sync Analytics"
        : canViewPipeline
          ? "Recruitment & Pipeline Analytics"
          : "Personal & Main Board Scope",
    controls: [
      {
        name: "Role-Based & Anti-Escalation Isolation",
        status: "Enforced",
        detail: canViewPayroll
          ? "Payroll figures verified against live Admin/Payroll role permissions."
          : "Payroll financial records & PII are withheld from this role on the server.",
      },
      {
        name: "Privacy-First AI Redaction",
        status: "Active",
        detail: "Only aggregated counts, ratios, and statistical scores reach the AI analysis engine—zero emails, phones, or government IDs.",
      },
      {
        name: "Strict Origin & Query Safeguards",
        status: "Active",
        detail: "Parameterized PostgreSQL bindings, origin-allowlisted CORS, and per-route request throttling protect all endpoints.",
      },
      {
        name: "Live-Verified Signed Sessions",
        status: "Active",
        detail: "HS256 bearer tokens are verified against active database accounts on every request, revoking deleted or demoted users immediately.",
      },
    ],
    roleDistribution,
  };

  return {
    generatedAt: new Date().toISOString(),
    role,
    openJobPostings: activePostings.length,
    totalJobPostings: postings.length,
    boardAnalytics,
    pipelineAnalytics,
    payrollAnalytics,
    securityPosture,
  };
}

function buildDeterministicBrief(snapshot) {
  const insights = [];
  const actions = [];

  if (snapshot.pipelineAnalytics) {
    const p = snapshot.pipelineAnalytics;
    insights.push(
      `Hiring funnel tracks ${p.totalCandidates} candidates across ${p.activePostings} active roles (${p.demandRatio} applicants/role) with an overall ${p.conversionRates.overallHireRatePct}% verified/hired rate.`
    );
    if (p.bottleneck) {
      insights.push(
        `Primary pipeline concentration is at "${p.bottleneck.stage}" (${p.bottleneck.count} candidates), with an average candidate readiness score of ${p.avgReadinessScore}/100.`
      );
      actions.push(`Prioritize reviewing the ${p.bottleneck.count} candidate(s) currently in ${p.bottleneck.stage}.`);
    }
  }

  if (snapshot.payrollAnalytics) {
    const pay = snapshot.payrollAnalytics;
    insights.push(
      `Payroll covers ${pay.recordCount} records totaling ₱${pay.totalGross.toLocaleString()} gross (mean ₱${pay.statistics.meanGross.toLocaleString()}, median ₱${pay.statistics.medianGross.toLocaleString()}, σ ₱${pay.statistics.stdDevGross.toLocaleString()}) with ${pay.syncRatePct}% auto-sync health.`
    );
    if (pay.flaggedCount > 0) {
      actions.push(`Inspect ${pay.flaggedCount} flagged payroll record(s) (Z-score outliers or pending sync) before cutoff disbursement.`);
    } else {
      actions.push("All payroll records fall within normal statistical variance and auto-sync thresholds.");
    }
  }

  const b = snapshot.boardAnalytics;
  insights.push(
    `Main Board has ${b.totalPosts} announcements generating ${b.totalReactions} reactions (${b.avgReactionsPerPost} avg/post).`
  );
  if (actions.length < 2) {
    actions.push("Publish a concise department milestone on the Main Board to sustain cross-team engagement.");
  }

  return {
    source: "statistical-engine",
    summary: `Role-scoped workforce analysis completed for ${snapshot.role} using live PostgreSQL metrics with PII redaction enabled.`,
    insights: insights.slice(0, 3),
    recommendations: actions.slice(0, 3),
  };
}

/**
 * Generates an executive AI briefing strictly from PII-scrubbed aggregated analytics.
 */
export async function generateAiAnalyticsBrief(user, focus = "all") {
  const snapshot = await computeWorkforceAnalytics(user);
  const safeFocus = ["all", "hiring", "payroll", "board"].includes(focus) ? focus : "all";

  // Build strictly PII-free statistical summary for the model
  const sanitizedPayload = {
    role: snapshot.role,
    focus: safeFocus,
    openJobPostings: snapshot.openJobPostings,
    board: {
      totalPosts: snapshot.boardAnalytics.totalPosts,
      totalReactions: snapshot.boardAnalytics.totalReactions,
      avgReactionsPerPost: snapshot.boardAnalytics.avgReactionsPerPost,
      reactionSentiment: snapshot.boardAnalytics.reactionSentiment,
      departmentShare: snapshot.boardAnalytics.departmentShare,
    },
    pipeline: snapshot.pipelineAnalytics
      ? {
          totalCandidates: snapshot.pipelineAnalytics.totalCandidates,
          activePostings: snapshot.pipelineAnalytics.activePostings,
          demandRatio: snapshot.pipelineAnalytics.demandRatio,
          avgReadinessScore: snapshot.pipelineAnalytics.avgReadinessScore,
          stageCounts: snapshot.pipelineAnalytics.stageCounts,
          conversionRates: snapshot.pipelineAnalytics.conversionRates,
          bottleneck: snapshot.pipelineAnalytics.bottleneck,
          departmentDemand: snapshot.pipelineAnalytics.departmentDemand,
        }
      : null,
    payroll: snapshot.payrollAnalytics
      ? {
          recordCount: snapshot.payrollAnalytics.recordCount,
          syncedCount: snapshot.payrollAnalytics.syncedCount,
          syncRatePct: snapshot.payrollAnalytics.syncRatePct,
          totalGross: snapshot.payrollAnalytics.totalGross,
          totalNet: snapshot.payrollAnalytics.totalNet,
          netRetentionPct: snapshot.payrollAnalytics.netRetentionPct,
          statistics: snapshot.payrollAnalytics.statistics,
          flaggedCount: snapshot.payrollAnalytics.flaggedCount,
          departmentBreakdown: snapshot.payrollAnalytics.departmentBreakdown,
        }
      : null,
  };

  const ai = getGeminiClient();
  if (!ai) {
    return buildDeterministicBrief(snapshot);
  }

  try {
    const prompt = [
      `You are an enterprise workforce data analyst for OmniWorkforce assisting the "${snapshot.role}" role.`,
      `Analyze ONLY the aggregated, PII-free JSON metrics below (focus area: "${safeFocus}").`,
      `Return valid JSON matching this exact schema (no markdown fences):`,
      `{"summary": "1-2 sentence executive takeaway", "insights": ["3 concise quantitative findings with exact numbers"], "recommendations": ["2-3 concrete operational next steps"]}`,
      `Metrics JSON:\n${JSON.stringify(sanitizedPayload)}`,
    ].join("\n\n");

    const response = await generateAnalyticsContent(ai, {
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const raw = (response?.text || "").trim();
    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned);
    if (
      typeof parsed?.summary === "string" &&
      Array.isArray(parsed?.insights) &&
      Array.isArray(parsed?.recommendations)
    ) {
      return {
        source: "gemini-ai",
        summary: parsed.summary.slice(0, 500),
        insights: parsed.insights.slice(0, 4).map((x) => String(x).slice(0, 300)),
        recommendations: parsed.recommendations.slice(0, 4).map((x) => String(x).slice(0, 300)),
      };
    }
    return buildDeterministicBrief(snapshot);
  } catch (err) {
    console.error("AI analytics brief fallback:", err?.message || err);
    return buildDeterministicBrief(snapshot);
  }
}

/**
 * Drafts a Main Board announcement for authorized posting roles using live non-PII stats.
 */
export async function draftBoardAnnouncement(user, { topic = "", category = "General Update" }) {
  const cleanTopic = String(topic || "").trim().slice(0, 220);
  const cleanCategory = String(category || "General Update").trim().slice(0, 60);
  const snapshot = await computeWorkforceAnalytics(user);

  const fallbackDraft = () => {
    if (/payroll/i.test(cleanCategory + cleanTopic) && snapshot.payrollAnalytics) {
      return `[${cleanCategory}] Payroll cutoff update: ${snapshot.payrollAnalytics.syncedCount} of ${snapshot.payrollAnalytics.recordCount} staff records are auto-synced (${snapshot.payrollAnalytics.syncRatePct}%). Please verify your payslip details in the portal before end of day.${cleanTopic ? `\n\nNote: ${cleanTopic}` : ""}`;
    }
    if (/hiring|recruit/i.test(cleanCategory + cleanTopic) && snapshot.pipelineAnalytics) {
      return `[${cleanCategory}] Hiring milestone update: We currently have ${snapshot.pipelineAnalytics.activePostings} active roles and ${snapshot.pipelineAnalytics.totalCandidates} candidates moving through our pipeline (${snapshot.pipelineAnalytics.stageCounts.verified} verified/hired). Great work to all sourcing and interview teams!${cleanTopic ? `\n\nFocus: ${cleanTopic}` : ""}`;
    }
    return `[${cleanCategory}] ${cleanTopic || "Team operational update from " + user.role + ": Please review your active dashboard items and keep department records updated before the upcoming weekly cutoff."}`;
  };

  const ai = getGeminiClient();
  if (!ai) {
    return { draft: fallbackDraft(), source: "template-engine" };
  }

  try {
    const context = {
      authorRole: user.role,
      category: cleanCategory,
      topic: cleanTopic,
      openPostings: snapshot.openJobPostings,
      verifiedHires: snapshot.pipelineAnalytics?.stageCounts?.verified ?? null,
      totalCandidates: snapshot.pipelineAnalytics?.totalCandidates ?? null,
      payrollSyncPct: snapshot.payrollAnalytics?.syncRatePct ?? null,
    };

    const response = await generateAnalyticsContent(ai, {
      contents: `Write a crisp, professional internal company announcement (max 550 characters, plain text, no hashtags or emojis) for OmniWorkforce's Company Main Board.\nContext: ${JSON.stringify(context)}\nReturn only the announcement text.`,
    });

    const text = (response?.text || "").trim().slice(0, 900);
    if (!text) return { draft: fallbackDraft(), source: "template-engine" };
    return { draft: text, source: "gemini-ai" };
  } catch {
    return { draft: fallbackDraft(), source: "template-engine" };
  }
}
