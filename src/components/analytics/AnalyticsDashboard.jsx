import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import Icon from "../shared/Icon";
import {
  AnimatedBarFill,
  EASE_OUT,
  SPRING_SNAPPY,
  staggerContainer,
  staggerItem,
} from "../shared/MotionPrimitives";
import "./AnalyticsDashboard.css";
import { friendlyMessage } from "../../utils/loadFailure";

function formatPeso(amount) {
  return `₱${Math.round(Number(amount) || 0).toLocaleString("en-PH")}`;
}

export default function AnalyticsDashboard({ authHeader, role, showToast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // AI Brief state
  const [aiFocus, setAiFocus] = useState("all");
  const [aiBrief, setAiBrief] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Interactive table filters
  const [candidateStageFilter, setCandidateStageFilter] = useState("all");
  const [candidateSearch, setCandidateSearch] = useState("");
  const [anomalyFilter, setAnomalyFilter] = useState("all");

  const loadAnalytics = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/analytics/overview", {
        headers: { ...(authHeader || {}) },
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(json?.error || "Could not load workforce analytics.");
      }
      setData(json);
    } catch (err) {
      setError(friendlyMessage(err, "Could not load workforce analytics."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
    setAiBrief(null);
  }, [authHeader, role]);

  const runAiBrief = async (focusOverride) => {
    const targetFocus = focusOverride || aiFocus;
    setAiLoading(true);
    try {
      const response = await fetch("/api/analytics/ai-brief", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader || {}),
        },
        body: JSON.stringify({ focus: targetFocus }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(json?.error || "Could not generate AI analysis.");
      }
      setAiBrief(json);
      showToast?.("AI executive analysis updated.");
    } catch (err) {
      showToast?.(friendlyMessage(err, "Could not generate AI analysis."));
    } finally {
      setAiLoading(false);
    }
  };

  const filteredCandidates = useMemo(() => {
    const rows = data?.pipelineAnalytics?.rankedCandidates || [];
    const q = candidateSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (candidateStageFilter !== "all" && row.bucket !== candidateStageFilter) return false;
      if (!q) return true;
      return `${row.candidate} ${row.position} ${row.department} ${row.stage}`.toLowerCase().includes(q);
    });
  }, [data, candidateStageFilter, candidateSearch]);

  const filteredPayrollRecords = useMemo(() => {
    const rows = data?.payrollAnalytics?.records || [];
    if (anomalyFilter === "flagged") return rows.filter((r) => r.flagged);
    return rows;
  }, [data, anomalyFilter]);

  const pipeline = data?.pipelineAnalytics || null;
  const payroll = data?.payrollAnalytics || null;
  const board = data?.boardAnalytics || null;
  const security = data?.securityPosture || null;

  const focusOptions = useMemo(() => {
    const opts = [{ id: "all", label: "All Metrics" }];
    if (pipeline) opts.push({ id: "hiring", label: "Hiring Funnel" });
    if (payroll) opts.push({ id: "payroll", label: "Payroll & Variance" });
    opts.push({ id: "board", label: "Board Engagement" });
    return opts;
  }, [pipeline, payroll]);

  const maxDeptGross = useMemo(() => {
    const list = payroll?.departmentBreakdown || [];
    return Math.max(1, ...list.map((d) => Number(d.gross) || 0));
  }, [payroll]);

  const maxRunNet = useMemo(() => {
    const runs = payroll?.runTrend?.runs || [];
    return Math.max(1, ...runs.map((run) => Number(run.net) || 0));
  }, [payroll]);

  return (
    <section className="analytics-page">
      <div className="analytics-header">
        <div>
          <h1>Data Analysis &amp; AI Insights</h1>
          <p>
            Live algorithmic scoring, statistical variance analysis, and PII-scrubbed AI briefings scoped to{" "}
            <strong>{role}</strong>.
          </p>
        </div>
        <div className="analytics-header-actions">
          <button
            type="button"
            className="analytics-secondary-btn"
            disabled={loading}
            onClick={loadAnalytics}
          >
            {loading ? "Refreshing…" : "Refresh Data"}
          </button>
          <button
            type="button"
            className="btn-primary analytics-primary-btn"
            disabled={aiLoading || loading}
            onClick={() => runAiBrief()}
          >
            <Icon style={{ width: 15, height: 15 }}>
              <rect x="3" y="11" width="18" height="10" rx="2" />
              <circle cx="12" cy="5" r="2" />
              <path d="M12 7v4" />
            </Icon>
            <span>{aiLoading ? "Analyzing…" : "Generate AI Analysis"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="admin-notice admin-notice-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="analytics-skeleton-grid">
          <div className="analytics-skeleton-card" />
          <div className="analytics-skeleton-card" />
          <div className="analytics-skeleton-card" />
          <div className="analytics-skeleton-card" />
        </div>
      ) : data ? (
        <>
          {/* KPI Summary Grid */}
          <motion.div
            className="analytics-kpi-grid"
            variants={staggerContainer}
            initial="hidden"
            animate="show"
          >
            {pipeline && (
              <motion.div className="analytics-kpi-card" variants={staggerItem}>
                <span className="analytics-kpi-label">Hire Conversion Rate</span>
                <strong className="analytics-kpi-value">{pipeline.conversionRates.overallHireRatePct}%</strong>
                <span className="analytics-kpi-meta">
                  {pipeline.stageCounts.verified} of {pipeline.totalCandidates} candidates · {pipeline.demandRatio} per role
                </span>
              </motion.div>
            )}

            {pipeline && (
              <motion.div className="analytics-kpi-card" variants={staggerItem}>
                <span className="analytics-kpi-label">Avg Candidate Readiness</span>
                <strong className="analytics-kpi-value">{pipeline.avgReadinessScore}/100</strong>
                <span className="analytics-kpi-meta">
                  Weighted stage, posting match &amp; completeness score
                </span>
              </motion.div>
            )}

            {payroll && (
              <motion.div className="analytics-kpi-card" variants={staggerItem}>
                <span className="analytics-kpi-label">Mean Monthly Gross</span>
                <strong className="analytics-kpi-value">{formatPeso(payroll.statistics.meanGross)}</strong>
                <span className="analytics-kpi-meta">
                  Median {formatPeso(payroll.statistics.medianGross)} · σ {formatPeso(payroll.statistics.stdDevGross)}
                </span>
              </motion.div>
            )}

            <motion.div className="analytics-kpi-card" variants={staggerItem}>
              <span className="analytics-kpi-label">Board Engagement Avg</span>
              <strong className="analytics-kpi-value">{board?.avgReactionsPerPost ?? 0}</strong>
              <span className="analytics-kpi-meta">
                {board?.totalReactions ?? 0} reactions across {board?.totalPosts ?? 0} announcements
              </span>
            </motion.div>

            {!pipeline && !payroll && (
              <motion.div className="analytics-kpi-card" variants={staggerItem}>
                <span className="analytics-kpi-label">Open Internal Roles</span>
                <strong className="analytics-kpi-value">{data.openJobPostings}</strong>
                <span className="analytics-kpi-meta">
                  {data.totalJobPostings} total tracked job postings
                </span>
              </motion.div>
            )}
          </motion.div>

          {/* AI Executive Analysis Panel */}
          <section className="dash-card analytics-section-card">
            <div className="analytics-section-head">
              <div>
                <h2>AI Data Analyst Briefing</h2>
                <p>
                  Generates structured insights from aggregated, PII-redacted statistics only—no personal emails, phone numbers, or IDs leave the server.
                </p>
              </div>
              <div className="analytics-focus-controls">
                <div className="stage-filter-tabs" role="tablist" aria-label="AI analysis focus">
                  {focusOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={aiFocus === opt.id}
                      className={`stage-filter-tab ${aiFocus === opt.id ? "active" : ""}`}
                      onClick={() => {
                        setAiFocus(opt.id);
                        // A briefing is already on screen: refresh it for the newly selected area
                        // so the tab and the text always match.
                        if (aiBrief && opt.id !== aiFocus) runAiBrief(opt.id);
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {aiBrief ? (
              <motion.div
                className="analytics-ai-output"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: EASE_OUT }}
              >
                <div className="analytics-ai-meta">
                  <span className="analytics-ai-badge">
                    {aiBrief.source === "gemini-ai" ? "Gemini AI analysis" : "Statistical engine"}
                  </span>
                  <span>
                    {(focusOptions.find((opt) => opt.id === aiBrief.focus) || focusOptions[0]).label}
                  </span>
                  {aiBrief.generatedAt && (
                    <span>
                      {new Date(aiBrief.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                  {aiLoading && <span>Refreshing…</span>}
                </div>
                <p className="analytics-ai-summary">{aiBrief.summary}</p>
                <div className="analytics-ai-columns">
                  <div>
                    <h3>Key Findings</h3>
                    <ul>
                      {aiBrief.insights.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h3>Recommended Actions</h3>
                    <ul>
                      {aiBrief.recommendations.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                {Array.isArray(aiBrief.caveats) && aiBrief.caveats.length > 0 && (
                  <div className="analytics-ai-caveats" role="note">
                    <strong>Data notes</strong>
                    <ul>
                      {aiBrief.caveats.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </motion.div>
            ) : (
              <div className="analytics-ai-empty">
                <p>
                  Select a focus area above and click <strong>Generate AI Analysis</strong> to synthesize hiring bottlenecks, statistical payroll variance, and engagement velocity.
                </p>
                <motion.button
                  type="button"
                  className="analytics-secondary-btn"
                  disabled={aiLoading}
                  onClick={() => runAiBrief()}
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING_SNAPPY}
                >
                  {aiLoading ? "Running Analysis…" : "Run AI Analysis Now"}
                </motion.button>
              </div>
            )}
          </section>

          {/* Hiring Funnel & Weighted Candidate Readiness Algorithm */}
          {pipeline && (
            <div className="analytics-two-col">
              <section className="dash-card analytics-section-card">
                <div className="analytics-section-head">
                  <div>
                    <h2>Hiring Funnel &amp; Bottleneck Algorithm</h2>
                    <p>Stage-by-stage progression and active candidate concentration.</p>
                  </div>
                </div>

                <div className="analytics-funnel-list">
                  {[
                    { label: "Pending Application", count: pipeline.stageCounts.pending, color: "amber" },
                    { label: "Screening & Interview", count: pipeline.stageCounts.interview, color: "blue" },
                    { label: "Pending Admin Approval", count: pipeline.stageCounts.approval, color: "indigo" },
                    { label: "Verified & Hired", count: pipeline.stageCounts.verified, color: "emerald" },
                    { label: "Rejected", count: pipeline.stageCounts.rejected, color: "red" },
                  ].map((stage) => {
                    const pct = pipeline.totalCandidates
                      ? Math.round((stage.count / pipeline.totalCandidates) * 100)
                      : 0;
                    return (
                      <div className="analytics-bar-row" key={stage.label}>
                        <div className="analytics-bar-row-head">
                          <span>{stage.label}</span>
                          <strong>
                            {stage.count} · {pct}%
                          </strong>
                        </div>
                        <div className="analytics-bar-track">
                          <AnimatedBarFill
                            className={`analytics-bar-fill ${stage.color}`}
                            percent={pct}
                            delay={0.05}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="analytics-stat-footer">
                  <div>
                    <span>Screen → Interview</span>
                    <strong>{pipeline.conversionRates.screenToInterviewPct}%</strong>
                  </div>
                  <div>
                    <span>Interview → Approval</span>
                    <strong>{pipeline.conversionRates.interviewToApprovalPct}%</strong>
                  </div>
                  <div>
                    <span>Bottleneck Stage</span>
                    <strong>{pipeline.bottleneck ? `${pipeline.bottleneck.stage} (${pipeline.bottleneck.count})` : "Balanced"}</strong>
                  </div>
                </div>
              </section>

              <section className="dash-card analytics-section-card">
                <div className="analytics-section-head">
                  <div>
                    <h2>Weighted Candidate Readiness Ranking</h2>
                    <p>
                      Deterministic 0–100 score = stage (0–50) + posting match (0–20) + profile completeness (0–20) +
                      payroll sync (0–10). The four numbers under each score show its parts.
                    </p>
                  </div>
                </div>

                <div className="analytics-table-controls">
                  <div className="stage-filter-tabs" role="tablist" aria-label="Filter ranked candidates">
                    {[
                      { id: "all", label: "All" },
                      { id: "approval", label: "Approval" },
                      { id: "interview", label: "Interview" },
                      { id: "pending", label: "Pending" },
                      { id: "verified", label: "Hired" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={candidateStageFilter === tab.id}
                        className={`stage-filter-tab ${candidateStageFilter === tab.id ? "active" : ""}`}
                        onClick={() => setCandidateStageFilter(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="search"
                    className="table-search-input analytics-mini-search"
                    placeholder="Filter candidates…"
                    value={candidateSearch}
                    onChange={(event) => setCandidateSearch(event.target.value)}
                    aria-label="Filter ranked candidates"
                  />
                </div>

                {filteredCandidates.length === 0 ? (
                  <div className="admin-notice">No candidates match this filter.</div>
                ) : (
                  <div className="table-responsive">
                    <table>
                      <thead>
                        <tr>
                          <th>Candidate</th>
                          <th>Score</th>
                          <th>Current Stage</th>
                          <th>Recommended Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredCandidates.slice(0, 8).map((row) => (
                          <tr key={row.id}>
                            <td>
                              <strong>{row.candidate}</strong>
                              <div className="analytics-cell-sub">{row.position}</div>
                            </td>
                            <td className="analytics-mono-cell">
                              <strong>{row.readinessScore}</strong>/100
                              {row.scoreBreakdown && (
                                <div
                                  className="analytics-cell-sub"
                                  title={`Stage ${row.scoreBreakdown.stage}/${row.scoreBreakdown.max.stage} + Posting match ${row.scoreBreakdown.posting}/${row.scoreBreakdown.max.posting} + Profile ${row.scoreBreakdown.completeness}/${row.scoreBreakdown.max.completeness} + Payroll sync ${row.scoreBreakdown.sync}/${row.scoreBreakdown.max.sync}`}
                                >
                                  {row.scoreBreakdown.stage} + {row.scoreBreakdown.posting} +{" "}
                                  {row.scoreBreakdown.completeness} + {row.scoreBreakdown.sync}
                                </div>
                              )}
                            </td>
                            <td>{row.stage}</td>
                            <td className="analytics-cell-sub">{row.recommendedAction}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* Referral Force effectiveness ranked by Wilson score lower bound */}
          {pipeline?.referralAnalytics && (
            <section className="dash-card analytics-section-card">
              <div className="analytics-section-head">
                <div>
                  <h2>Referral Force Effectiveness</h2>
                  <p>
                    Ranks referrers by the <strong>{pipeline.referralAnalytics.method}</strong> of their hire rate.
                    The reliable rate is what we can be about 95% sure a referrer truly achieves, so one lucky hire
                    cannot outrank a consistent performer.
                  </p>
                </div>
              </div>

              {pipeline.referralAnalytics.referrers.length === 0 ? (
                <div className="admin-notice">No referred candidates recorded yet.</div>
              ) : (
                <>
                  <div className="analytics-payroll-stats">
                    <div>
                      <span>Active Referrers</span>
                      <strong>{pipeline.referralAnalytics.referrerCount}</strong>
                    </div>
                    <div>
                      <span>Referred Candidates</span>
                      <strong>{pipeline.referralAnalytics.totalReferred}</strong>
                    </div>
                    <div>
                      <span>Hired via Referral</span>
                      <strong>{pipeline.referralAnalytics.totalHired}</strong>
                    </div>
                    <div>
                      <span>Overall Referral Hire Rate</span>
                      <strong>{pipeline.referralAnalytics.overallHireRatePct}%</strong>
                    </div>
                  </div>

                  <div className="table-responsive" style={{ marginTop: 14 }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Rank</th>
                          <th>Referrer</th>
                          <th className="col-right">Referred</th>
                          <th className="col-right">Hired</th>
                          <th className="col-right">Raw Rate</th>
                          <th className="col-right">Reliable Rate (95%)</th>
                          <th>Evidence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pipeline.referralAnalytics.referrers.map((ref) => (
                          <tr key={ref.referrerId}>
                            <td className="analytics-mono-cell">
                              <strong>#{ref.rank}</strong>
                            </td>
                            <td>
                              <strong>{ref.label}</strong>
                              <div className="analytics-cell-sub">
                                {ref.inProgress} in progress · {ref.rejected} rejected
                              </div>
                            </td>
                            <td className="col-right analytics-mono-cell">{ref.referred}</td>
                            <td className="col-right analytics-mono-cell">{ref.hired}</td>
                            <td className="col-right analytics-mono-cell">{ref.hireRatePct}%</td>
                            <td className="col-right analytics-mono-cell">
                              <strong>{ref.reliableRatePct}%</strong>
                              <div className="analytics-cell-sub">up to {ref.upperBoundPct}%</div>
                            </td>
                            <td>
                              <span className={`analytics-status-text ${ref.referred >= 10 ? "ok" : "warn"}`}>
                                {ref.referred >= 10 ? "Solid sample" : "Small sample"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          )}

          {/* Payroll Statistical Distribution & Multi-Method Anomaly Detection (ADMIN & PAYROLL ONLY) */}
          {payroll && (
            <section className="dash-card analytics-section-card">
              <div className="analytics-section-head">
                <div>
                  <h2>Payroll Statistical Analysis &amp; Multi-Method Anomaly Detection</h2>
                  <p>
                    Computes mean, median, standard deviation (σ), and IQR, then flags gross pay when at least 2 of 3
                    methods agree (Z-score, modified Z/MAD, IQR fence) or when sync is pending. Staff are compared with
                    their role peer group once it has {payroll.detection?.peerGroupMinSize ?? 5}+ members. A flag means
                    statistically unusual, not necessarily wrong, so each one explains itself.
                  </p>
                </div>
                <div className="stage-filter-tabs" role="tablist" aria-label="Filter payroll anomaly table">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={anomalyFilter === "all"}
                    className={`stage-filter-tab ${anomalyFilter === "all" ? "active" : ""}`}
                    onClick={() => setAnomalyFilter("all")}
                  >
                    All Records ({payroll.recordCount})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={anomalyFilter === "flagged"}
                    className={`stage-filter-tab ${anomalyFilter === "flagged" ? "active" : ""}`}
                    onClick={() => setAnomalyFilter("flagged")}
                  >
                    Flagged ({payroll.flaggedCount})
                  </button>
                </div>
              </div>

              <div className="analytics-payroll-stats">
                <div>
                  <span>Total Gross</span>
                  <strong>{formatPeso(payroll.totalGross)}</strong>
                </div>
                <div>
                  <span>Total Net Payout</span>
                  <strong>{formatPeso(payroll.totalNet)}</strong>
                </div>
                <div>
                  <span>Net Retention</span>
                  <strong>{payroll.netRetentionPct}%</strong>
                </div>
                <div>
                  <span>IQR (Q1–Q3)</span>
                  <strong>
                    {formatPeso(payroll.statistics.q1Gross)} – {formatPeso(payroll.statistics.q3Gross)}
                  </strong>
                </div>
                <div>
                  <span>Auto-Sync Rate</span>
                  <strong>{payroll.syncRatePct}%</strong>
                </div>
              </div>

              {payroll.departmentBreakdown.length > 0 && (
                <div className="analytics-dept-bars">
                  {payroll.departmentBreakdown.map((dept) => (
                    <div className="analytics-bar-row" key={dept.department}>
                      <div className="analytics-bar-row-head">
                        <span>
                          {dept.department} · {dept.headcount} staff
                        </span>
                        <strong>{formatPeso(dept.gross)} gross</strong>
                      </div>
                      <div className="analytics-bar-track">
                        <AnimatedBarFill
                          className="analytics-bar-fill blue"
                          percent={Math.round((dept.gross / maxDeptGross) * 100)}
                          delay={0.05}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="table-responsive" style={{ marginTop: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Employee Code</th>
                      <th>Department &amp; Role</th>
                      <th className="col-right">Gross Pay</th>
                      <th className="col-right">Net Pay</th>
                      <th className="col-right">Z-Score</th>
                      <th className="col-right">Robust Z (MAD)</th>
                      <th>Algorithm Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPayrollRecords.length === 0 ? (
                      <tr>
                        <td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: 20 }}>
                          No flagged anomalies detected—all records are within expected statistical range.
                        </td>
                      </tr>
                    ) : (
                      filteredPayrollRecords.map((rec) => (
                        <tr key={rec.employeeCode}>
                          <td className="analytics-mono-cell">
                            <strong>{rec.employeeCode}</strong>
                          </td>
                          <td>
                            <strong>{rec.position}</strong>
                            <div className="analytics-cell-sub">{rec.department}</div>
                          </td>
                          <td className="col-right analytics-mono-cell">{formatPeso(rec.gross)}</td>
                          <td className="col-right analytics-mono-cell">{formatPeso(rec.net)}</td>
                          <td className="col-right analytics-mono-cell">
                            {rec.zScore > 0 ? `+${rec.zScore.toFixed(2)}σ` : `${rec.zScore.toFixed(2)}σ`}
                          </td>
                          <td className="col-right analytics-mono-cell">
                            {rec.modifiedZ > 0 ? `+${rec.modifiedZ.toFixed(2)}` : rec.modifiedZ.toFixed(2)}
                          </td>
                          <td>
                            <span className={`analytics-status-text ${rec.flagged ? "warn" : "ok"}`}>
                              {rec.flag}
                            </span>
                            <div className="analytics-cell-sub">
                              {rec.reason || `Within normal range · ${rec.baseline}`}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {payroll.runTrend && (
                <div className="analytics-run-trend" style={{ marginTop: 22 }}>
                  <div className="analytics-section-head">
                    <div>
                      <h2>Payroll Run Trend &amp; Forecast</h2>
                      <p>
                        Net payout per finalized (Paid) run, with a linear-regression forecast and 95% prediction
                        interval for the next run.
                      </p>
                    </div>
                  </div>

                  {payroll.runTrend.runs.length === 0 ? (
                    <div className="admin-notice">No paid payroll runs yet, so there is no trend to analyze.</div>
                  ) : (
                    <>
                      <div className="analytics-funnel-list">
                        {payroll.runTrend.runs.map((run) => (
                          <div className="analytics-bar-row" key={run.runId}>
                            <div className="analytics-bar-row-head">
                              <span>
                                {run.label} · {run.headcount} payslips
                              </span>
                              <strong>
                                {formatPeso(run.net)} net
                                {run.netChangePct != null && (
                                  <span className={`analytics-status-text ${Math.abs(run.netChangePct) >= 10 ? "warn" : "ok"}`}>
                                    {" "}
                                    ({run.netChangePct > 0 ? "+" : ""}
                                    {run.netChangePct}%)
                                  </span>
                                )}
                              </strong>
                            </div>
                            <div className="analytics-bar-track">
                              <AnimatedBarFill
                                className="analytics-bar-fill emerald"
                                percent={Math.round((run.net / maxRunNet) * 100)}
                                delay={0.05}
                              />
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="analytics-stat-footer">
                        <div>
                          <span>Next Run Forecast</span>
                          <strong>
                            {payroll.runTrend.forecast ? formatPeso(payroll.runTrend.forecast.next) : "Not enough data"}
                          </strong>
                          {payroll.runTrend.forecast ? (
                            <small>
                              95% range {formatPeso(payroll.runTrend.forecast.low)} –{" "}
                              {formatPeso(payroll.runTrend.forecast.high)} · {payroll.runTrend.forecast.confidence}{" "}
                              confidence (R² {payroll.runTrend.forecast.r2}, {payroll.runTrend.forecast.basedOn} runs)
                            </small>
                          ) : (
                            <small>{payroll.runTrend.forecastNote}</small>
                          )}
                        </div>
                        <div>
                          <span>Payslip Changes ≥ {payroll.runTrend.changeThresholdPct}%</span>
                          <strong>{payroll.runTrend.flaggedChangeCount}</strong>
                          {payroll.runTrend.comparedRuns && (
                            <small>
                              {payroll.runTrend.comparedRuns.latest} vs {payroll.runTrend.comparedRuns.previous}
                            </small>
                          )}
                        </div>
                      </div>

                      {payroll.runTrend.employeeChanges.length > 0 && (
                        <div className="table-responsive" style={{ marginTop: 14 }}>
                          <table>
                            <thead>
                              <tr>
                                <th>Employee Code</th>
                                <th className="col-right">Previous Net</th>
                                <th className="col-right">Latest Net</th>
                                <th className="col-right">Change</th>
                              </tr>
                            </thead>
                            <tbody>
                              {payroll.runTrend.employeeChanges.slice(0, 5).map((change) => (
                                <tr key={change.employeeCode}>
                                  <td className="analytics-mono-cell">
                                    <strong>{change.employeeCode}</strong>
                                  </td>
                                  <td className="col-right analytics-mono-cell">{formatPeso(change.previousNet)}</td>
                                  <td className="col-right analytics-mono-cell">{formatPeso(change.latestNet)}</td>
                                  <td className="col-right analytics-mono-cell">
                                    <span className={`analytics-status-text ${change.flagged ? "warn" : "ok"}`}>
                                      {change.changePct > 0 ? "+" : ""}
                                      {change.changePct}%
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Main Board Engagement Algorithm + Data Security Governance */}
          <div className="analytics-two-col">
            <section className="dash-card analytics-section-card">
              <div className="analytics-section-head">
                <div>
                  <h2>Main Board Time-Decay Engagement</h2>
                  <p>Ranks announcements by weighted reactions divided by age decay.</p>
                </div>
              </div>

              <div className="analytics-sentiment-row">
                <div>
                  <span>Like (1.0x)</span>
                  <strong>{board?.reactionSentiment?.like ?? 0}</strong>
                </div>
                <div>
                  <span>Celebrate (1.5x)</span>
                  <strong>{board?.reactionSentiment?.celebrate ?? 0}</strong>
                </div>
                <div>
                  <span>Insightful (2.0x)</span>
                  <strong>{board?.reactionSentiment?.insightful ?? 0}</strong>
                </div>
              </div>

              {board?.trendingPosts?.length ? (
                <div className="analytics-trending-list">
                  {board.trendingPosts.map((post, idx) => (
                    <div className="analytics-trending-row" key={post.id}>
                      <span className="analytics-rank-num">{idx + 1}</span>
                      <div className="analytics-trending-copy">
                        <p>{post.excerpt}</p>
                        <small>
                          {post.department} · {post.totalReactions} reactions · Score {post.engagementScore}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="admin-notice">No Main Board announcements recorded yet.</div>
              )}
            </section>

            {security && (
              <section className="dash-card analytics-section-card">
                <div className="analytics-section-head">
                  <div>
                    <h2>Data Security &amp; Access Controls</h2>
                    <p>Active server-side safeguards verified for your current session.</p>
                  </div>
                </div>

                <div className="analytics-security-meta">
                  <span>Signed-in Role: <strong>{security.authenticatedRole}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>Scope: <strong>{security.accessScope}</strong></span>
                </div>

                <div className="analytics-security-list">
                  {security.controls.map((ctrl) => (
                    <div className="analytics-security-item" key={ctrl.name}>
                      <div className="analytics-security-item-head">
                        <strong>{ctrl.name}</strong>
                        <span className={`analytics-status-text ${ctrl.level === "warn" ? "warn" : "ok"}`}>{ctrl.status}</span>
                      </div>
                      <p>{ctrl.detail}</p>
                    </div>
                  ))}
                </div>

                {security.roleDistribution?.length > 0 && (
                  <div className="analytics-role-audit">
                    <h3>Active Account Distribution by Role</h3>
                    <div className="analytics-role-grid">
                      {security.roleDistribution.map((entry) => (
                        <div key={entry.role} className="analytics-role-stat">
                          <span>{entry.role}</span>
                          <strong>{entry.count}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
