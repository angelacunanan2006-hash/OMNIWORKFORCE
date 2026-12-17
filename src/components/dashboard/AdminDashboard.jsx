import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { adminApiRequest, useAdminRows } from "../../hooks/useAdminRows";
import ListLimitNote from "../shared/ListLimitNote";
import { ROLES } from "../../constants/roles";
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
import { friendlyMessage } from "../../utils/loadFailure";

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

const ADMIN_STAGE_FILTERS = [
  { id: "all", label: "All Stages" },
  { id: "pending", label: "Pending" },
  { id: "interview", label: "Interview" },
  { id: "approval", label: "Pending Approval" },
  { id: "verified", label: "Verified & Hired" },
  { id: "rejected", label: "Rejected" },
];

export default function AdminDashboard({ authHeader, showToast, role = ROLES.ADMIN }) {
  const applicants = useAdminRows("/applicants", authHeader);
  const payroll = useAdminRows("/payroll", authHeader);
  const postings = useAdminRows("/job-postings", authHeader);
  const [postingFormOpen, setPostingFormOpen] = useState(false);
  const [postingTitle, setPostingTitle] = useState("");
  const [postingDepartment, setPostingDepartment] = useState("");
  const [postingDescription, setPostingDescription] = useState("");
  const [savingPosting, setSavingPosting] = useState(false);
  const [postingError, setPostingError] = useState("");
  const [updatingPosting, setUpdatingPosting] = useState("");
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [positionFilter, setPositionFilter] = useState("all");
  const [postingDeptFilter, setPostingDeptFilter] = useState("all");
  const [selectedCandidate, setSelectedCandidate] = useState(null);

  const activePostings = useMemo(
    () => postings.rows.filter((posting) => posting.status === "Active"),
    [postings.rows]
  );

  const postingDepartments = useMemo(
    () => Array.from(new Set(activePostings.map((p) => p.department).filter(Boolean))).sort(),
    [activePostings]
  );

  const filteredActivePostings = useMemo(() => {
    if (postingDeptFilter === "all") return activePostings;
    return activePostings.filter((p) => p.department === postingDeptFilter);
  }, [activePostings, postingDeptFilter]);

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

  const syncedCount = payroll.rows.filter((record) => /auto.?synced/i.test(record.status || "")).length;
  const syncPct = payroll.rows.length ? Math.round((syncedCount / payroll.rows.length) * 100) : 0;
  const loading = applicants.loading || payroll.loading || postings.loading;
  const totalApplicants = applicants.rows.length;
  const maxPostingCount = Math.max(
    totalApplicants,
    1,
    ...activePostings.map((posting) => Number(posting.applicant_count) || 0)
  );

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

  const hasActiveCandidateFilters = Boolean(search.trim()) || stageFilter !== "all" || positionFilter !== "all";
  const toggleStageFilter = (stageKey) => {
    setStageFilter((prev) => (prev === stageKey ? "all" : stageKey));
  };

  const createPosting = async (event) => {
    event.preventDefault();
    setSavingPosting(true);
    setPostingError("");
    try {
      await adminApiRequest("/job-postings", authHeader, {
        method: "POST",
        body: JSON.stringify({
          title: postingTitle.trim(),
          department: postingDepartment.trim(),
          description: postingDescription.trim(),
        }),
      });
      setPostingTitle("");
      setPostingDepartment("");
      setPostingDescription("");
      setPostingFormOpen(false);
      showToast("Job posting created.");
      await postings.reload();
    } catch (error) {
      setPostingError(friendlyMessage(error, "Could not create job posting."));
    } finally {
      setSavingPosting(false);
    }
  };

  const updatePostingStatus = async (posting, status) => {
    setUpdatingPosting(String(posting.id));
    setPostingError("");
    try {
      await adminApiRequest(`/job-postings/${posting.id}`, authHeader, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await postings.reload();
      showToast(`Posting marked ${status.toLowerCase()}.`);
    } catch (error) {
      setPostingError(friendlyMessage(error, "Could not update job posting."));
    } finally {
      setUpdatingPosting("");
    }
  };

  const error = applicants.error || payroll.error || postings.error;

  return (
    <section className="admin-page">
      <div className="admin-page-heading">
        <div>
          <h1>Recruitment Dashboard &amp; ATS Pipeline</h1>
          <p>Track active job postings, applicant activity, and payroll sync status.</p>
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
            {loading ? "—" : <AnimatedNumber value={activePostings.length} />}
          </div>
          <div className="metric-subtext">
            {loading ? "Loading…" : `${postings.rows.length} total postings tracked`}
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
              ? "Syncing…"
              : `${stageSummary.verified} verified · ${stageSummary.interview} interviewing`}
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
            <span className="metric-card-label">Auto-Synced Payroll Records</span>
            <span className="metric-icon-tile indigo" aria-hidden="true">
              <Icon style={{ width: 18, height: 18 }}>
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </Icon>
            </span>
          </div>
          <div className="metric-value admin-metric-purple">
            {payroll.loading ? "—" : payroll.rows.length ? <AnimatedNumber value={syncPct} suffix="%" /> : "—"}
          </div>
          <div className="metric-subtext">
            {payroll.loading
              ? "Checking payroll…"
              : `${syncedCount} of ${payroll.rows.length} records synced`}
          </div>
          <div className="metric-bar-track">
            <AnimatedBarFill className="metric-bar-fill indigo" percent={syncPct} delay={0.2} />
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
              <p className="pipeline-visual-sub">Click any stage below to filter the candidate table.</p>
            </div>
            <span className="pipeline-visual-meta">{totalApplicants} total candidates</span>
          </div>
          <div className="pipeline-bar">
            {stageSummary.pending > 0 && (
              <AnimatedBarFill
                className="pipeline-segment pending"
                percent={(stageSummary.pending / totalApplicants) * 100}
                delay={0.14}
              />
            )}
            {stageSummary.interview + stageSummary.approval > 0 && (
              <AnimatedBarFill
                className="pipeline-segment interview"
                percent={((stageSummary.interview + stageSummary.approval) / totalApplicants) * 100}
                delay={0.19}
              />
            )}
            {stageSummary.verified > 0 && (
              <AnimatedBarFill
                className="pipeline-segment verified"
                percent={(stageSummary.verified / totalApplicants) * 100}
                delay={0.24}
              />
            )}
            {stageSummary.rejected > 0 && (
              <AnimatedBarFill
                className="pipeline-segment rejected"
                percent={(stageSummary.rejected / totalApplicants) * 100}
                delay={0.29}
              />
            )}
          </div>
          <div className="pipeline-legend">
            <button
              type="button"
              className={`pipeline-legend-btn ${stageFilter === "pending" ? "active" : ""}`}
              onClick={() => toggleStageFilter("pending")}
            >
              <span className="pipeline-swatch pending" /> Pending <strong>{stageSummary.pending}</strong>
            </button>
            <button
              type="button"
              className={`pipeline-legend-btn ${stageFilter === "interview" ? "active" : ""}`}
              onClick={() => toggleStageFilter("interview")}
            >
              <span className="pipeline-swatch interview" /> Interview / Screening <strong>{stageSummary.interview}</strong>
            </button>
            {stageSummary.approval > 0 && (
              <button
                type="button"
                className={`pipeline-legend-btn ${stageFilter === "approval" ? "active" : ""}`}
                onClick={() => toggleStageFilter("approval")}
              >
                <span className="pipeline-swatch interview" /> Pending Approval <strong>{stageSummary.approval}</strong>
              </button>
            )}
            <button
              type="button"
              className={`pipeline-legend-btn ${stageFilter === "verified" ? "active" : ""}`}
              onClick={() => toggleStageFilter("verified")}
            >
              <span className="pipeline-swatch verified" /> Verified &amp; Hired <strong>{stageSummary.verified}</strong>
            </button>
            {stageSummary.rejected > 0 && (
              <button
                type="button"
                className={`pipeline-legend-btn ${stageFilter === "rejected" ? "active" : ""}`}
                onClick={() => toggleStageFilter("rejected")}
              >
                <span className="pipeline-swatch rejected" /> Rejected <strong>{stageSummary.rejected}</strong>
              </button>
            )}
          </div>
        </motion.section>
      )}

      {error && <div className="admin-notice admin-notice-error" role="alert">{error}</div>}
      <ListLimitNote shown={applicants.rows.length} total={applicants.total} noun="applicants" />
      <ListLimitNote shown={payroll.rows.length} total={payroll.total} noun="payroll records" />
      {postingError && <div className="admin-notice admin-notice-error" role="alert">{postingError}</div>}

      <section className="dash-card admin-dashboard-card">
        <div className="admin-section-heading">
          <h2>Active Job Postings</h2>
          <div className="table-toolbar-controls">
            {postingDepartments.length > 1 && (
              <select
                className="table-filter-select"
                aria-label="Filter postings by department"
                value={postingDeptFilter}
                onChange={(event) => setPostingDeptFilter(event.target.value)}
              >
                <option value="all">All Departments</option>
                {postingDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            )}
            <motion.button
              className="btn-primary btn-small admin-heading-action"
              type="button"
              onClick={() => setPostingFormOpen((open) => !open)}
              whileTap={{ scale: 0.96 }}
            >
              {postingFormOpen ? "Cancel" : "+ Create Posting"}
            </motion.button>
          </div>
        </div>
        <p>Applicants are counted when they are linked to a posting in the HR pipeline.</p>
        <AnimatePresence initial={false}>
          {postingFormOpen && (
            <motion.form
              className="admin-posting-form"
              onSubmit={createPosting}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
            >
              <label>
                Job title
                <input required value={postingTitle} onChange={(event) => setPostingTitle(event.target.value)} />
              </label>
              <label>
                Department
                <input required value={postingDepartment} onChange={(event) => setPostingDepartment(event.target.value)} />
              </label>
              <label>
                Description
                <textarea value={postingDescription} onChange={(event) => setPostingDescription(event.target.value)} rows="2" />
              </label>
              <motion.button
                className="btn-primary btn-small"
                type="submit"
                disabled={savingPosting}
                whileTap={{ scale: 0.96 }}
              >
                {savingPosting ? "Saving…" : "Save Posting"}
              </motion.button>
            </motion.form>
          )}
        </AnimatePresence>
        {postings.loading ? (
          <div className="admin-notice">Loading postings…</div>
        ) : postings.error ? null : activePostings.length === 0 ? (
          <div className="admin-notice">No active job postings. Create a posting to start tracking applications.</div>
        ) : (
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>Job Title</th>
                  <th>Department</th>
                  <th>Applicants</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredActivePostings.map((posting) => {
                  const count = Number(posting.applicant_count) || 0;
                  const pct = Math.round((count / maxPostingCount) * 100);
                  return (
                    <tr key={posting.id}>
                      <td><strong>{posting.title}</strong></td>
                      <td>{posting.department}</td>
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
                      <td>
                        <select
                          aria-label={`Change status for ${posting.title}`}
                          className="admin-stage-select"
                          disabled={updatingPosting === String(posting.id)}
                          value={posting.status}
                          onChange={(event) => updatePostingStatus(posting, event.target.value)}
                        >
                          <option>Active</option>
                          <option>Paused</option>
                          <option>Closed</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {postings.rows.some((posting) => posting.status !== "Active") && (
          <details className="admin-inactive-postings">
            <summary>Paused or closed postings</summary>
            <div className="table-responsive">
              <table>
                <thead>
                  <tr>
                    <th>Job Title</th>
                    <th>Department</th>
                    <th>Applicants</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {postings.rows
                    .filter((posting) => posting.status !== "Active")
                    .map((posting) => (
                      <tr key={posting.id}>
                        <td><strong>{posting.title}</strong></td>
                        <td>{posting.department}</td>
                        <td>{posting.applicant_count} candidates</td>
                        <td>
                          <select
                            aria-label={`Change status for ${posting.title}`}
                            className="admin-stage-select"
                            disabled={updatingPosting === String(posting.id)}
                            value={posting.status}
                            onChange={(event) => updatePostingStatus(posting, event.target.value)}
                          >
                            <option>Active</option>
                            <option>Paused</option>
                            <option>Closed</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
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
              {ADMIN_STAGE_FILTERS.map((tab) => (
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
            {hasActiveCandidateFilters && (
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
          <div className="admin-notice">Loading applicant data…</div>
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
                  <th>Current Stage</th>
                </tr>
              </thead>
              <tbody>
                {filteredApplicants.map((applicant) => {
                  const stage = applicant.bpo_status || "Pending Application";
                  const statusType = /reject/i.test(stage)
                    ? "rejected"
                    : /hired|onboard|verified/i.test(stage)
                      ? "verified"
                      : /interview|screen|offer/i.test(stage)
                        ? "interview"
                        : "pending";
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
                      <td><span className="admin-count-link">#{applicant.id}</span></td>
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
                      <td>{applicant.posting_title || applicant.job_offer || "—"}</td>
                      <td>
                        <div className="candidate-stage-action-cell" style={{ justifyContent: "flex-start" }}>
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
