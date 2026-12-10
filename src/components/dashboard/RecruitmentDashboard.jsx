import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { useAdminRows } from "../../hooks/useAdminRows";
import ListLimitNote from "../shared/ListLimitNote";
import Icon from "../shared/Icon";
import HumanAvatar from "../shared/HumanAvatar";
import StatusPill from "../shared/StatusPill";
import CandidateContactModal from "./CandidateContactModal";
import {
  AnimatedBarFill,
  AnimatedNumber,
  EASE_OUT,
  SPRING_SNAPPY,
  staggerContainer,
  staggerItem,
} from "../shared/MotionPrimitives";
import "../admin/AdminPortal.css";

function getInitials(name) {
  return (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

function classifyStage(stage = "") {
  if (/reject/i.test(stage)) return "rejected";
  if (/pending\s*admin\s*hiring\s*approval/i.test(stage)) return "approval";
  if (/hired|onboard|verified/i.test(stage)) return "verified";
  if (/interview|screen|offer/i.test(stage)) return "interview";
  return "pending";
}

const STAGE_FILTERS = [
  { id: "all", label: "All Stages" },
  { id: "pending", label: "Pending" },
  { id: "interview", label: "Interview" },
  { id: "approval", label: "Pending Approval" },
  { id: "verified", label: "Verified & Hired" },
  { id: "rejected", label: "Rejected" },
];

export default function RecruitmentDashboard({ authHeader, showToast, role }) {
  const applicants = useAdminRows("/applicants", authHeader);
  const postings = useAdminRows("/job-postings", authHeader);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [positionFilter, setPositionFilter] = useState("all");
  const [selectedCandidate, setSelectedCandidate] = useState(null);

  const activePostings = useMemo(
    () => postings.rows.filter((posting) => posting.status === "Active"),
    [postings.rows]
  );

  const positionOptions = useMemo(
    () =>
      Array.from(
        new Set(applicants.rows.map((a) => a.posting_title || a.job_offer).filter(Boolean))
      ).sort(),
    [applicants.rows]
  );

  const stageSummary = useMemo(() => {
    const counts = { pending: 0, interview: 0, approval: 0, verified: 0, rejected: 0 };
    for (const applicant of applicants.rows) {
      const bucket = classifyStage(applicant.bpo_status || "Pending Application");
      counts[bucket] += 1;
    }
    return counts;
  }, [applicants.rows]);

  const totalApplicants = applicants.rows.length;
  const hiredCount = stageSummary.verified;
  const maxPostingCount = Math.max(
    totalApplicants,
    1,
    ...activePostings.map((posting) => Number(posting.applicant_count) || 0)
  );
  const departmentCount = new Set(activePostings.map((p) => p.department).filter(Boolean)).size;
  const hireRate = totalApplicants ? Math.round((hiredCount / totalApplicants) * 100) : 0;

  const filteredApplicants = useMemo(() => {
    const query = search.trim().toLowerCase();
    return applicants.rows.filter((applicant) => {
      if (stageFilter !== "all" && classifyStage(applicant.bpo_status || "") !== stageFilter) {
        return false;
      }
      const pos = applicant.posting_title || applicant.job_offer || "";
      if (positionFilter !== "all" && pos !== positionFilter) {
        return false;
      }
      if (!query) return true;
      const hay = [
        applicant.name,
        applicant.email,
        applicant.posting_title,
        applicant.job_offer,
        applicant.bpo_status,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });
  }, [applicants.rows, search, stageFilter, positionFilter]);

  const hasFilters = Boolean(search.trim()) || stageFilter !== "all" || positionFilter !== "all";

  const toggleStageFilter = (stageKey) => {
    setStageFilter((prev) => (prev === stageKey ? "all" : stageKey));
  };

  const error = applicants.error || postings.error;

  return (
    <section className="admin-page">
      <div className="admin-page-heading">
        <div>
          <h1>Recruitment Dashboard</h1>
          <p>Review active job postings and follow candidates through the hiring pipeline.</p>
        </div>
        <div className="dashboard-header-summary">
          <span>
            <strong>{activePostings.length}</strong> open {activePostings.length === 1 ? "role" : "roles"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong>{totalApplicants}</strong> candidates
          </span>
        </div>
      </div>

      <motion.div
        className="metrics-grid admin-dashboard-metrics"
        variants={staggerContainer}
        initial="hidden"
        animate="show"
      >
        <motion.div
          className="metric-card"
          variants={staggerItem}
          whileHover={{ y: -2 }}
          transition={SPRING_SNAPPY}
        >
          <div className="metric-card-top">
            <span className="metric-card-label">Active Job Postings</span>
            <span className="metric-icon-tile blue" aria-hidden="true">
              <Icon style={{ width: 18, height: 18 }}>
                <rect x="2" y="7" width="20" height="14" rx="2" />
                <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
              </Icon>
            </span>
          </div>
          <div className="metric-value admin-metric-blue">
            {postings.loading ? "—" : <AnimatedNumber value={activePostings.length} />}
          </div>
          <div className="metric-subtext">
            {postings.loading
              ? "Loading roles…"
              : `${departmentCount} active ${departmentCount === 1 ? "department" : "departments"}`}
          </div>
          <div className="metric-bar-track">
            <AnimatedBarFill
              className="metric-bar-fill blue"
              percent={postings.rows.length ? Math.round((activePostings.length / postings.rows.length) * 100) : 0}
              delay={0.08}
            />
          </div>
        </motion.div>

        <motion.div
          className="metric-card"
          variants={staggerItem}
          whileHover={{ y: -2 }}
          transition={SPRING_SNAPPY}
        >
          <div className="metric-card-top">
            <span className="metric-card-label">Candidates in Pipeline</span>
            <span className="metric-icon-tile emerald" aria-hidden="true">
              <Icon style={{ width: 18, height: 18 }}>
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </Icon>
            </span>
          </div>
          <div className="metric-value admin-metric-emerald">
            {applicants.loading ? "—" : <AnimatedNumber value={totalApplicants} />}
          </div>
          <div className="metric-subtext">
            {applicants.loading
              ? "Syncing candidates…"
              : `${stageSummary.interview} interviewing · ${stageSummary.pending} pending`}
          </div>
          <div className="metric-bar-track">
            <AnimatedBarFill
              className="metric-bar-fill emerald"
              percent={totalApplicants > 0 ? 100 : 0}
              delay={0.14}
            />
          </div>
        </motion.div>

        <motion.div
          className="metric-card"
          variants={staggerItem}
          whileHover={{ y: -2 }}
          transition={SPRING_SNAPPY}
        >
          <div className="metric-card-top">
            <span className="metric-card-label">Verified &amp; Hired</span>
            <span className="metric-icon-tile indigo" aria-hidden="true">
              <Icon style={{ width: 18, height: 18 }}>
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </Icon>
            </span>
          </div>
          <div className="metric-value admin-metric-purple">
            {applicants.loading ? "—" : <AnimatedNumber value={hiredCount} />}
          </div>
          <div className="metric-subtext">
            {applicants.loading ? "Calculating…" : `${hireRate}% pipeline conversion`}
          </div>
          <div className="metric-bar-track">
            <AnimatedBarFill className="metric-bar-fill indigo" percent={hireRate} delay={0.2} />
          </div>
        </motion.div>
      </motion.div>

      {!applicants.loading && totalApplicants > 0 && (
        <motion.section
          className="dash-card pipeline-visual-card"
          aria-label="Pipeline stage distribution"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.12, ease: EASE_OUT }}
        >
          <div className="pipeline-visual-header">
            <div>
              <h2>Hiring Pipeline Distribution</h2>
              <p className="pipeline-visual-sub">Click any stage below to filter the candidate list.</p>
            </div>
            <span className="pipeline-visual-meta">{totalApplicants} total candidates</span>
          </div>
          <div className="pipeline-bar">
            {stageSummary.pending > 0 && (
              <AnimatedBarFill
                className="pipeline-segment pending"
                percent={(stageSummary.pending / totalApplicants) * 100}
                delay={0.14}
                title={`Pending: ${stageSummary.pending}`}
              />
            )}
            {stageSummary.interview + stageSummary.approval > 0 && (
              <AnimatedBarFill
                className="pipeline-segment interview"
                percent={((stageSummary.interview + stageSummary.approval) / totalApplicants) * 100}
                delay={0.19}
                title={`Interview / Approval: ${stageSummary.interview + stageSummary.approval}`}
              />
            )}
            {stageSummary.verified > 0 && (
              <AnimatedBarFill
                className="pipeline-segment verified"
                percent={(stageSummary.verified / totalApplicants) * 100}
                delay={0.24}
                title={`Verified & Hired: ${stageSummary.verified}`}
              />
            )}
            {stageSummary.rejected > 0 && (
              <AnimatedBarFill
                className="pipeline-segment rejected"
                percent={(stageSummary.rejected / totalApplicants) * 100}
                delay={0.29}
                title={`Rejected: ${stageSummary.rejected}`}
              />
            )}
          </div>
          <div className="pipeline-legend">
            <button
              type="button"
              className={`pipeline-legend-btn ${stageFilter === "pending" ? "active" : ""}`}
              onClick={() => toggleStageFilter("pending")}
            >
              <span className="pipeline-swatch pending" />
              <span>Pending</span>
              <strong>{stageSummary.pending}</strong>
              <span className="pipeline-pct">{Math.round((stageSummary.pending / totalApplicants) * 100)}%</span>
            </button>
            <button
              type="button"
              className={`pipeline-legend-btn ${stageFilter === "interview" ? "active" : ""}`}
              onClick={() => toggleStageFilter("interview")}
            >
              <span className="pipeline-swatch interview" />
              <span>Interview / Screening</span>
              <strong>{stageSummary.interview}</strong>
              <span className="pipeline-pct">{Math.round((stageSummary.interview / totalApplicants) * 100)}%</span>
            </button>
            {stageSummary.approval > 0 && (
              <button
                type="button"
                className={`pipeline-legend-btn ${stageFilter === "approval" ? "active" : ""}`}
                onClick={() => toggleStageFilter("approval")}
              >
                <span className="pipeline-swatch interview" />
                <span>Pending Approval</span>
                <strong>{stageSummary.approval}</strong>
                <span className="pipeline-pct">{Math.round((stageSummary.approval / totalApplicants) * 100)}%</span>
              </button>
            )}
            <button
              type="button"
              className={`pipeline-legend-btn ${stageFilter === "verified" ? "active" : ""}`}
              onClick={() => toggleStageFilter("verified")}
            >
              <span className="pipeline-swatch verified" />
              <span>Verified &amp; Hired</span>
              <strong>{stageSummary.verified}</strong>
              <span className="pipeline-pct">{Math.round((stageSummary.verified / totalApplicants) * 100)}%</span>
            </button>
            {stageSummary.rejected > 0 && (
              <button
                type="button"
                className={`pipeline-legend-btn ${stageFilter === "rejected" ? "active" : ""}`}
                onClick={() => toggleStageFilter("rejected")}
              >
                <span className="pipeline-swatch rejected" />
                <span>Rejected</span>
                <strong>{stageSummary.rejected}</strong>
                <span className="pipeline-pct">{Math.round((stageSummary.rejected / totalApplicants) * 100)}%</span>
              </button>
            )}
          </div>
        </motion.section>
      )}

      {error && (
        <div className="admin-notice admin-notice-error" role="alert">
          {error}
        </div>
      )}
      <ListLimitNote shown={applicants.rows.length} total={applicants.total} noun="applicants" />

      <section className="dash-card admin-dashboard-card">
        <div className="admin-section-heading">
          <h2>Active Job Postings</h2>
          <span className="admin-section-sub">{activePostings.length} open roles</span>
        </div>
        <p>Posting details are managed by Admin; HR can review the live pipeline here.</p>
        {postings.loading ? (
          <div className="admin-notice">Loading postings…</div>
        ) : postings.error ? null : activePostings.length === 0 ? (
          <div className="admin-notice">No active job postings are available.</div>
        ) : (
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>Job Title</th>
                  <th>Department</th>
                  <th>Applicants</th>
                  <th className="col-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {activePostings.map((posting) => {
                  const count = Number(posting.applicant_count) || 0;
                  const pct = count > 0 ? Math.max(14, Math.round((count / maxPostingCount) * 100)) : 0;
                  return (
                    <tr key={posting.id}>
                      <td>
                        <strong className="table-primary-title">{posting.title}</strong>
                      </td>
                      <td className="table-muted-cell">{posting.department}</td>
                      <td>
                        <div className="posting-share-cell">
                          <div className="posting-share-bar" aria-hidden="true">
                            <div className="posting-share-fill" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="admin-count-link">
                            {count} {count === 1 ? "candidate" : "candidates"}
                          </span>
                        </div>
                      </td>
                      <td className="col-right">
                        <StatusPill type="verified">{posting.status}</StatusPill>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="dash-card admin-dashboard-card">
        <div className="table-toolbar">
          <div>
            <h2>Candidate Pipeline Overview</h2>
            <span className="admin-section-sub">
              Showing {filteredApplicants.length} of {totalApplicants} candidates · Click any candidate for contact details
            </span>
          </div>

          <div className="table-toolbar-controls">
            <div className="stage-filter-tabs" role="tablist" aria-label="Filter candidates by stage">
              {STAGE_FILTERS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={stageFilter === tab.id}
                  className={`stage-filter-tab ${stageFilter === tab.id ? "active" : ""}`}
                  onClick={() => setStageFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {positionOptions.length > 1 && (
              <select
                className="table-filter-select"
                aria-label="Filter candidates by position"
                value={positionFilter}
                onChange={(event) => setPositionFilter(event.target.value)}
              >
                <option value="all">All Positions</option>
                {positionOptions.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            )}

            <div className="table-search-wrap">
              <span className="table-search-icon" aria-hidden="true">
                <Icon style={{ width: 15, height: 15 }}>
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </Icon>
              </span>
              <input
                type="search"
                className="table-search-input"
                placeholder="Filter candidates…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Filter candidates"
              />
            </div>

            {hasFilters && (
              <button
                type="button"
                className="filter-reset-btn"
                onClick={() => {
                  setSearch("");
                  setStageFilter("all");
                  setPositionFilter("all");
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {applicants.loading ? (
          <div className="admin-notice">Loading candidate data…</div>
        ) : applicants.error ? null : filteredApplicants.length === 0 ? (
          <div className="admin-notice">
            {totalApplicants === 0
              ? "No candidates are in the pipeline."
              : "No candidates match your filter."}
          </div>
        ) : (
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Candidate</th>
                  <th>Position</th>
                  <th className="col-right">Current Stage</th>
                </tr>
              </thead>
              <tbody>
                {filteredApplicants.map((applicant) => {
                  const stage = applicant.bpo_status || "Pending Application";
                  const statusType = classifyStage(stage);
                  return (
                    <tr
                      key={applicant.id}
                      className="candidate-row-clickable"
                      tabIndex={0}
                      role="button"
                      aria-label={`View contact details for ${applicant.name}`}
                      onClick={() => setSelectedCandidate(applicant)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedCandidate(applicant);
                        }
                      }}
                    >
                      <td>
                        <span className="admin-count-link">#{applicant.id}</span>
                      </td>
                      <td>
                        <div className="candidate-cell">
                          <span className="candidate-avatar" aria-hidden="true">
                            <HumanAvatar name={applicant.name} />
                          </span>
                          <div className="candidate-name-col">
                            <strong>{applicant.name}</strong>
                            {applicant.email && <small>{applicant.email}</small>}
                          </div>
                        </div>
                      </td>
                      <td className="table-muted-cell">
                        {applicant.posting_title || applicant.job_offer || "—"}
                      </td>
                      <td className="col-right">
                        <div className="candidate-stage-action-cell">
                          <StatusPill type={statusType}>{stage}</StatusPill>
                          <span className="candidate-row-chevron" aria-hidden="true">
                            <Icon style={{ width: 15, height: 15 }}>
                              <polyline points="9 18 15 12 9 6" />
                            </Icon>
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <CandidateContactModal
        candidate={selectedCandidate}
        onClose={() => setSelectedCandidate(null)}
        showToast={showToast}
        role={role}
        authHeader={authHeader}
        onCandidateUpdated={async (updated) => {
          await applicants.reload();
          setSelectedCandidate((prev) => (prev ? { ...prev, ...updated } : null));
        }}
      />
    </section>
  );
}
