import { useMemo, useState } from "react";
import { adminApiRequest, useAdminRows } from "../../hooks/useAdminRows";
import ListLimitNote from "../shared/ListLimitNote";
import { ROLES } from "../../constants/roles";
import Icon from "../shared/Icon";
import StatusPill from "../shared/StatusPill";
import CandidateContactModal from "./CandidateContactModal";
import "../admin/AdminPortal.css";
import { friendlyMessage } from "../../utils/loadFailure";

const HR_STAGES = [
  "Pending Application",
  "Initial Screening",
  "Operations Interview",
  "Client Interview",
  "Offer Extended",
  "Pending Admin Hiring Approval",
  "Rejected",
];

const ADMIN_STAGES = [
  "Pending Application",
  "Initial Screening",
  "Operations Interview",
  "Client Interview",
  "Offer Extended",
  "Pending Admin Hiring Approval",
  "Verified by Admin",
  "Hired & Onboarded",
  "Rejected",
];

const ADMIN_LOCKED_HIRE = /hired|onboard|verified\s*by\s*admin/i;

function classifyHrStage(stage = "") {
  if (/reject/i.test(stage)) return "rejected";
  if (/pending\s*admin\s*hiring\s*approval/i.test(stage)) return "approval";
  if (/hired|onboard|verified/i.test(stage)) return "verified";
  if (/interview|screen|offer/i.test(stage)) return "interview";
  return "pending";
}

const HR_STAGE_FILTERS = [
  { id: "all", label: "All Stages" },
  { id: "pending", label: "Pending" },
  { id: "interview", label: "Interview" },
  { id: "approval", label: "Pending Approval" },
  { id: "verified", label: "Verified & Hired" },
  { id: "rejected", label: "Rejected" },
];

export default function HRDashboard({ authHeader, showToast, role }) {
  const applicants = useAdminRows("/applicants", authHeader);
  const postings = useAdminRows("/job-postings", authHeader);
  const [updating, setUpdating] = useState("");
  const [actionError, setActionError] = useState("");
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [positionFilter, setPositionFilter] = useState("all");

  const isAdmin = role === ROLES.ADMIN;
  const editableStages = isAdmin ? ADMIN_STAGES : HR_STAGES;

  const positionOptions = useMemo(
    () =>
      Array.from(
        new Set(applicants.rows.map((a) => a.posting_title || a.job_offer).filter(Boolean))
      ).sort(),
    [applicants.rows]
  );

  const filteredApplicants = useMemo(() => {
    const query = search.trim().toLowerCase();
    return applicants.rows.filter((applicant) => {
      if (stageFilter !== "all" && classifyHrStage(applicant.bpo_status || "") !== stageFilter) {
        return false;
      }
      const pos = applicant.posting_title || applicant.job_offer || "";
      if (positionFilter !== "all" && pos !== positionFilter) {
        return false;
      }
      if (!query) return true;
      return [applicant.id, applicant.name, applicant.email, pos, applicant.bpo_status]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [applicants.rows, search, stageFilter, positionFilter]);

  const hasFilters = Boolean(search.trim()) || stageFilter !== "all" || positionFilter !== "all";

  const updateApplicant = async (applicant, changes, message) => {
    setUpdating(String(applicant.id));
    setActionError("");
    try {
      const updated = await adminApiRequest(`/applicants/${applicant.id}`, authHeader, {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      await applicants.reload();
      if (selectedCandidate && String(selectedCandidate.id) === String(applicant.id)) {
        setSelectedCandidate((prev) => (prev ? { ...prev, ...updated } : null));
      }
      showToast(message);
    } catch (error) {
      setActionError(friendlyMessage(error, "Could not update applicant."));
    } finally {
      setUpdating("");
    }
  };

  const loading = applicants.loading || postings.loading;
  const error = applicants.error || postings.error || actionError;

  return (
    <section className="admin-page">
      <div className="admin-page-heading">
        <div>
          <h1>HR &amp; Recruitment Candidate Database</h1>
          <p>
            Click any candidate for full contact details.{" "}
            {isAdmin
              ? "Admin Office has full stage and hiring approval authority."
              : "Review stages and submit qualified candidates for Admin Office hiring approval."}
          </p>
        </div>
      </div>
      <div className="metrics-grid admin-metrics-grid">
        <div className="metric-card">
          <div className="metric-header">Active Sourcing Pipeline</div>
          <div className="metric-value admin-metric-blue">
            {applicants.loading ? "—" : applicants.rows.length}
          </div>
        </div>
        <div className="metric-card">
          <div className="metric-header">Active Job Postings</div>
          <div className="metric-value">
            {postings.loading ? "—" : postings.rows.filter((posting) => posting.status === "Active").length}
          </div>
        </div>
      </div>
      {error && <div className="admin-notice admin-notice-error" role="alert">{error}</div>}
      <ListLimitNote shown={applicants.rows.length} total={applicants.total} noun="applicants" />
      <div className="dash-card admin-table-card">
        <div className="table-toolbar admin-table-card-toolbar">
          <div>
            <h2>Candidates</h2>
            <span className="admin-section-sub">
              Showing {filteredApplicants.length} of {applicants.rows.length} candidates
            </span>
          </div>
          <div className="table-toolbar-controls">
            <div className="stage-filter-tabs" role="tablist" aria-label="Filter HR candidates by stage">
              {HR_STAGE_FILTERS.map((tab) => (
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
                aria-label="Filter HR candidates by position"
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
                placeholder="Search candidates…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search HR candidates"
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
        {loading ? (
          <div className="admin-notice">Loading applicant data…</div>
        ) : !filteredApplicants.length ? (
          <div className="admin-notice">
            {applicants.rows.length === 0
              ? "No applicants are available."
              : "No candidates match your active filter."}
          </div>
        ) : (
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>Candidate ID</th>
                  <th>Name</th>
                  <th>Position</th>
                  <th>Current Stage</th>
                  <th>Assign Posting</th>
                </tr>
              </thead>
              <tbody>
                {filteredApplicants.map((applicant) => {
                  const stage = applicant.bpo_status || "Pending Application";
                  const lockedByAdmin = !isAdmin && ADMIN_LOCKED_HIRE.test(stage);
                  return (
                    <tr
                      key={applicant.id}
                      className="candidate-row-clickable"
                      onClick={() => setSelectedCandidate(applicant)}
                    >
                      <td>
                        <span className="admin-count-link">#{applicant.id}</span>
                      </td>
                      <td>
                        <div className="candidate-name-col">
                          <strong>{applicant.name}</strong>
                          {applicant.email && <small>{applicant.email}</small>}
                        </div>
                      </td>
                      <td>{applicant.posting_title || applicant.job_offer || "—"}</td>
                      <td onClick={(event) => event.stopPropagation()}>
                        {lockedByAdmin ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <StatusPill type="verified">{stage}</StatusPill>
                            <small style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>
                              Approved by Admin
                            </small>
                          </div>
                        ) : (
                          <select
                            aria-label={`Update stage for ${applicant.name}`}
                            className="admin-stage-select"
                            disabled={updating === String(applicant.id)}
                            value={editableStages.includes(stage) ? stage : "Pending Application"}
                            onChange={(event) =>
                              updateApplicant(
                                applicant,
                                { bpo_status: event.target.value },
                                event.target.value === "Pending Admin Hiring Approval"
                                  ? `Submitted ${applicant.name} to Admin Office for hiring approval.`
                                  : `Updated ${applicant.name}'s recruitment stage.`
                              )
                            }
                          >
                            {editableStages.map((optionStage) => (
                              <option key={optionStage}>{optionStage}</option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <select
                          aria-label={`Assign posting for ${applicant.name}`}
                          className="admin-stage-select"
                          disabled={updating === String(applicant.id)}
                          value={applicant.job_posting_id || ""}
                          onChange={(event) =>
                            updateApplicant(
                              applicant,
                              { job_posting_id: event.target.value || null },
                              event.target.value
                                ? `Assigned ${applicant.name} to a job posting.`
                                : `Removed ${applicant.name} from the posting.`
                            )
                          }
                        >
                          <option value="">Not assigned</option>
                          {postings.rows
                            .filter(
                              (posting) =>
                                posting.status === "Active" ||
                                String(posting.id) === String(applicant.job_posting_id)
                            )
                            .map((posting) => (
                              <option key={posting.id} value={posting.id}>
                                {posting.title} — {posting.department}
                              </option>
                            ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
