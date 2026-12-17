import { useEffect, useMemo, useRef, useState } from "react";
import { ALL_ROLES, ROLES } from "../../constants/roles";
import { adminApiRequest, useAdminRows } from "../../hooks/useAdminRows";
import Icon from "../shared/Icon";
import ListLimitNote from "../shared/ListLimitNote";
import PersonalDataPanel from "./PersonalDataPanel";
import HumanAvatar from "../shared/HumanAvatar";
import StatusPill from "../shared/StatusPill";
import CandidateContactModal from "../dashboard/CandidateContactModal";
import "./AdminPortal.css";
import PayrollWorkspace from "../payroll/PayrollWorkspace";
import BpoPayrollOverview from "../payroll/BpoPayrollOverview";
import { friendlyMessage } from "../../utils/loadFailure";
import useFallbackRefresh, { OPEN_CHAT_REFRESH_MS, sameItems } from "../../hooks/useFallbackRefresh";

const CANDIDATE_STAGES = [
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

const STAGE_FILTER_TABS = [
  { id: "all", label: "All Stages" },
  { id: "pending", label: "Pending" },
  { id: "interview", label: "Interview" },
  { id: "approval", label: "Pending Approval" },
  { id: "verified", label: "Verified & Hired" },
  { id: "rejected", label: "Rejected" },
];

function classifyCandidateStage(stage = "") {
  if (/reject/i.test(stage)) return "rejected";
  if (/pending\s*admin\s*hiring\s*approval/i.test(stage)) return "approval";
  if (/hired|onboard|verified/i.test(stage)) return "verified";
  if (/interview|screen|offer/i.test(stage)) return "interview";
  return "pending";
}

function PageHeading({ title, description, action }) {
  return (
    <div className="admin-page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}

function RequestState({ loading, error, empty, children }) {
  if (loading) return <div className="admin-notice">Loading data…</div>;
  if (error) return <div className="admin-notice admin-notice-error" role="alert">{error}</div>;
  if (empty) return <div className="admin-notice">{empty}</div>;
  return children;
}

function StagePill({ stage }) {
  const type = /hired|onboard|verified/i.test(stage)
    ? "verified"
    : /interview|approval|offer|screen/i.test(stage)
      ? "interview"
      : /reject/i.test(stage)
        ? "rejected"
        : "pending";
  return <StatusPill type={type}>{stage}</StatusPill>;
}

function getInitials(email = "") {
  const localPart = email.split("@")[0] || "?";
  return localPart.split(/[._-]/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("");
}

function getDisplayName(email = "") {
  const localPart = email.split("@")[0] || email;
  return localPart.split(/[._-]/).filter(Boolean).map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");
}

const HR_ASSIGNABLE_ROLES = [ROLES.EMPLOYEE, ROLES.RECRUITMENT, ROLES.RECRUITERS_HR];

export function AdminUsersPage({
  authHeader,
  showToast,
  currentRole = ROLES.ADMIN,
  currentEmail = "",
  heading = "System Users & Staff Directory",
  description = "Admin view: accounts across every department.",
}) {
  const { rows: users, loading, error, reload } = useAdminRows("/users", authHeader);
  const isAdmin = currentRole === ROLES.ADMIN;
  const assignableRoles = isAdmin ? ALL_ROLES : HR_ASSIGNABLE_ROLES;

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [selectedUser, setSelectedUser] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState("");
  const [saving, setSaving] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(isAdmin ? ALL_ROLES[0] : ROLES.EMPLOYEE);
  const [password, setPassword] = useState("");
  const [editRole, setEditRole] = useState("");
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState("");

  useEffect(() => {
    if (!assignableRoles.includes(role)) {
      setRole(assignableRoles[0]);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (selectedUser) {
      setEditRole(selectedUser.role || ALL_ROLES[0]);
      setResetPasswordValue("");
      setProfileError("");
    }
  }, [selectedUser]);

  const roleCounts = useMemo(() => {
    const map = { all: users.length };
    for (const user of users) {
      map[user.role] = (map[user.role] || 0) + 1;
    }
    return map;
  }, [users]);

  const visibleUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter((user) => {
      if (roleFilter !== "all" && user.role !== roleFilter) return false;
      return !query || `${user.email} ${user.role}`.toLowerCase().includes(query);
    });
  }, [users, search, roleFilter]);

  const createAccount = async (event) => {
    event.preventDefault();
    setSaving(true);
    setCreateError("");
    try {
      await adminApiRequest("/users", authHeader, {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), role, password }),
      });
      setEmail("");
      setPassword("");
      setCreateOpen(false);
      showToast("Account created.");
      await reload();
    } catch (requestError) {
      setCreateError(friendlyMessage(requestError, "Could not create account."));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateUserRole = async () => {
    if (!selectedUser || !editRole || editRole === selectedUser.role) return;
    setProfileSaving(true);
    setProfileError("");
    try {
      const updated = await adminApiRequest(`/users/${selectedUser.id}`, authHeader, {
        method: "PATCH",
        body: JSON.stringify({ role: editRole }),
      });
      setSelectedUser((prev) => (prev ? { ...prev, ...updated } : null));
      showToast(`Updated role for ${selectedUser.email} to ${editRole}.`);
      await reload();
    } catch (requestError) {
      setProfileError(friendlyMessage(requestError, "Could not update user role."));
    } finally {
      setProfileSaving(false);
    }
  };

  const handleResetUserPassword = async (event) => {
    event.preventDefault();
    if (!selectedUser || resetPasswordValue.length < 10) {
      setProfileError("New password must be at least 10 characters.");
      return;
    }
    setProfileSaving(true);
    setProfileError("");
    try {
      await adminApiRequest(`/users/${selectedUser.id}/password`, authHeader, {
        method: "PATCH",
        body: JSON.stringify({ password: resetPasswordValue }),
      });
      setResetPasswordValue("");
      showToast(`Password reset for ${selectedUser.email}.`);
    } catch (requestError) {
      setProfileError(friendlyMessage(requestError, "Could not reset password."));
    } finally {
      setProfileSaving(false);
    }
  };

  const canManageSelectedUser =
    isAdmin &&
    selectedUser &&
    selectedUser.email?.toLowerCase() !== currentEmail?.toLowerCase();

  return (
    <section className="admin-page">
      <PageHeading
        title={heading}
        description={description}
        action={<button className="btn-primary btn-small admin-heading-action" onClick={() => setCreateOpen((open) => !open)}>+ Create Account</button>}
      />
      {createOpen && (
        <form className="dash-card admin-create-form" onSubmit={createAccount}>
          <h2>Create account</h2>
          <div className="admin-form-grid">
            <label>Email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label>Role<select value={role} onChange={(event) => setRole(event.target.value)}>{assignableRoles.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Temporary password<input required minLength={10} placeholder="At least 10 characters" type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          </div>
          {createError && <div className="admin-inline-error" role="alert">{createError}</div>}
          <div className="admin-form-actions">
            <button className="btn-primary btn-small" disabled={saving} type="submit">{saving ? "Creating…" : "Create Account"}</button>
            <button className="admin-secondary-btn" type="button" onClick={() => { setCreateOpen(false); setCreateError(""); }}>Cancel</button>
          </div>
        </form>
      )}
      {selectedUser && (
        <section className="dash-card admin-profile-card">
          <button className="admin-close-btn" aria-label="Close profile" onClick={() => setSelectedUser(null)}>×</button>
          <div className="admin-avatar"><HumanAvatar name={selectedUser.email} /></div>
          <h2>{getDisplayName(selectedUser.email)}</h2>
          <p>{selectedUser.email}</p>
          <StatusPill type="interview">{selectedUser.role}</StatusPill>
          <small>Account created {selectedUser.created_at ? new Date(selectedUser.created_at).toLocaleDateString() : "date unavailable"}</small>
          {canManageSelectedUser && (
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--border)", display: "grid", gap: 12, textAlign: "left", width: "100%", maxWidth: 460 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <label style={{ flex: 1, minWidth: 180, display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 600 }}>
                  Assign Role
                  <select
                    className="admin-stage-select"
                    value={editRole}
                    disabled={profileSaving}
                    onChange={(event) => setEditRole(event.target.value)}
                  >
                    {ALL_ROLES.map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                <button
                  type="button"
                  className="admin-secondary-btn"
                  disabled={profileSaving || editRole === selectedUser.role}
                  onClick={handleUpdateUserRole}
                >
                  Save Role
                </button>
              </div>
              <form onSubmit={handleResetUserPassword} style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <label style={{ flex: 1, minWidth: 180, display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 600 }}>
                  Reset Password
                  <input
                    type="password"
                    minLength={10}
                    required
                    placeholder="New password (min 10 chars)"
                    value={resetPasswordValue}
                    disabled={profileSaving}
                    onChange={(event) => setResetPasswordValue(event.target.value)}
                    style={{ height: 34, padding: "0 10px", borderRadius: 8, border: "1px solid var(--border)" }}
                  />
                </label>
                <button
                  type="submit"
                  className="btn-primary btn-small"
                  disabled={profileSaving || resetPasswordValue.length < 10}
                >
                  Reset Password
                </button>
              </form>
              {profileError && <div className="admin-inline-error" role="alert">{profileError}</div>}
            </div>
          )}
        </section>
      )}
      {isAdmin && (
        <PersonalDataPanel authHeader={authHeader} showToast={showToast} initialEmail={selectedUser?.email || ""} onErased={() => { setSelectedUser(null); reload(); }} />
      )}
      <div className="admin-filter-bar">
        <div className="stage-filter-tabs" role="tablist" aria-label="Filter users by role">
          <button
            type="button"
            role="tab"
            aria-selected={roleFilter === "all"}
            className={`stage-filter-tab ${roleFilter === "all" ? "active" : ""}`}
            onClick={() => setRoleFilter("all")}
          >
            All Roles ({roleCounts.all || 0})
          </button>
          {ALL_ROLES.map((roleItem) => (
            <button
              key={roleItem}
              type="button"
              role="tab"
              aria-selected={roleFilter === roleItem}
              className={`stage-filter-tab ${roleFilter === roleItem ? "active" : ""}`}
              onClick={() => setRoleFilter(roleItem)}
            >
              {roleItem} ({roleCounts[roleItem] || 0})
            </button>
          ))}
        </div>
        <div className="table-toolbar-controls">
          <input
            className="admin-search"
            style={{ width: "min(100%, 260px)", height: 36 }}
            type="search"
            placeholder="Search name, email, or role…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {(search.trim() || roleFilter !== "all") && (
            <button
              type="button"
              className="filter-reset-btn"
              onClick={() => {
                setSearch("");
                setRoleFilter("all");
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>
      <RequestState loading={loading} error={error} empty={visibleUsers.length ? "" : "No user accounts match this filter."}>
        <div className="admin-user-grid">
          {visibleUsers.map((user) => (
            <article className="dash-card admin-user-card" key={user.id}>
              <div className="admin-avatar"><HumanAvatar name={user.email} /></div>
              <h2>{getDisplayName(user.email)}</h2>
              <p>{user.role}</p>
              <div className="admin-user-email">{user.email}</div>
              <button className="admin-secondary-btn admin-profile-button" onClick={() => setSelectedUser(user)}>Inspect Profile</button>
            </article>
          ))}
        </div>
      </RequestState>
    </section>
  );
}

export function AdminPayrollDashboard({ authHeader, showToast }) {
  return <BpoPayrollOverview authHeader={authHeader} showToast={showToast} />;
}

export function AdminHrDashboard({ authHeader, showToast }) {
  const { rows: applicants, loading, error, reload, total: applicantTotal, loadMore: loadMoreApplicants, loadingMore: loadingMoreApplicants } = useAdminRows("/applicants", authHeader);
  const [updating, setUpdating] = useState("");
  const [actionError, setActionError] = useState("");
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [positionFilter, setPositionFilter] = useState("all");

  const positionOptions = useMemo(
    () =>
      Array.from(
        new Set(applicants.map((a) => a.posting_title || a.job_offer).filter(Boolean))
      ).sort(),
    [applicants]
  );

  const visibleApplicants = useMemo(() => {
    const query = search.trim().toLowerCase();
    return applicants.filter((applicant) => {
      if (stageFilter !== "all" && classifyCandidateStage(applicant.bpo_status || "") !== stageFilter) {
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
  }, [applicants, search, stageFilter, positionFilter]);

  const hasFilters = Boolean(search.trim()) || stageFilter !== "all" || positionFilter !== "all";

  const updateStage = async (applicant, bpo_status) => {
    setUpdating(String(applicant.id));
    setActionError("");
    try {
      const updated = await adminApiRequest(`/applicants/${applicant.id}`, authHeader, {
        method: "PATCH",
        body: JSON.stringify({ bpo_status }),
      });
      showToast(
        bpo_status === "Hired & Onboarded"
          ? `Approved and hired ${applicant.name}.`
          : `Updated ${applicant.name}'s recruitment stage.`
      );
      await reload();
      if (selectedCandidate && String(selectedCandidate.id) === String(applicant.id)) {
        setSelectedCandidate((prev) => (prev ? { ...prev, ...updated } : null));
      }
    } catch (requestError) {
      setActionError(friendlyMessage(requestError, "Could not update candidate stage."));
    } finally {
      setUpdating("");
    }
  };

  return (
    <section className="admin-page">
      <PageHeading
        title="HR & Recruitment Candidate Database"
        description="Click any candidate to inspect full contact details and approve or decline hiring decisions."
      />
      {actionError && <div className="admin-notice admin-notice-error" role="alert">{actionError}</div>}
      <div className="dash-card admin-table-card">
        <div className="table-toolbar admin-table-card-toolbar">
          <div>
            <h2>Candidates</h2>
            <span className="admin-section-sub">
              Showing {visibleApplicants.length} of {applicants.length} candidates
            </span>
          </div>
          <div className="table-toolbar-controls">
            <div className="stage-filter-tabs" role="tablist" aria-label="Filter candidates by stage">
              {STAGE_FILTER_TABS.map((tab) => (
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
                placeholder="Search candidates…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search candidates"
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
        <ListLimitNote shown={applicants.length} total={applicantTotal} noun="applicants" onLoadMore={loadMoreApplicants} loading={loadingMoreApplicants} />
        <RequestState loading={loading} error={error} empty={visibleApplicants.length ? "" : (applicants.length ? "No candidates match your filter." : "No applicants are available.")}>
          <div className="table-responsive"><table>
            <thead><tr><th>Candidate ID</th><th>Name</th><th>Position</th><th>Current Stage</th><th>Hiring Decision</th><th>Update Stage</th></tr></thead>
            <tbody>{visibleApplicants.map((applicant) => {
              const stage = applicant.bpo_status || "Pending Application";
              const isHired = /hired|onboard/i.test(stage);
              return (
                <tr
                  key={applicant.id}
                  className="candidate-row-clickable"
                  onClick={() => setSelectedCandidate(applicant)}
                >
                  <td><span className="admin-count-link">#{applicant.id}</span></td>
                  <td>
                    <div className="candidate-name-col">
                      <strong>{applicant.name}</strong>
                      {applicant.email && <small>{applicant.email}</small>}
                    </div>
                  </td>
                  <td>{applicant.posting_title || applicant.job_offer || "—"}</td>
                  <td><StagePill stage={stage} /></td>
                  <td onClick={(event) => event.stopPropagation()}>
                    {isHired ? (
                      <span className="candidate-approved-note">Approved &amp; Hired</span>
                    ) : (
                      <button
                        type="button"
                        className="candidate-approve-btn"
                        style={{ padding: "6px 11px", fontSize: "0.75rem" }}
                        disabled={updating === String(applicant.id)}
                        onClick={() => updateStage(applicant, "Hired & Onboarded")}
                      >
                        Approve &amp; Hire
                      </button>
                    )}
                  </td>
                  <td onClick={(event) => event.stopPropagation()}>
                    <select
                      className="admin-stage-select"
                      aria-label={`Update stage for ${applicant.name}`}
                      disabled={updating === String(applicant.id)}
                      value={CANDIDATE_STAGES.includes(stage) ? stage : "Pending Application"}
                      onChange={(event) => updateStage(applicant, event.target.value)}
                    >
                      {CANDIDATE_STAGES.map((optionStage) => <option key={optionStage}>{optionStage}</option>)}
                    </select>
                  </td>
                </tr>
              );
            })}</tbody>
          </table></div>
        </RequestState>
      </div>

      <CandidateContactModal
        candidate={selectedCandidate}
        onClose={() => setSelectedCandidate(null)}
        showToast={showToast}
        role={ROLES.ADMIN}
        authHeader={authHeader}
        onCandidateUpdated={async (updated) => {
          await reload();
          setSelectedCandidate((prev) => (prev ? { ...prev, ...updated } : null));
        }}
      />
    </section>
  );
}

export function AdminAtsSync({ authHeader, showToast }) {
  const { rows: payroll, loading: payrollLoading, error: payrollError, total: payrollTotal, loadMore: loadMorePayroll, loadingMore: loadingMorePayroll } = useAdminRows("/payroll", authHeader);
  const { rows: applicants, loading: applicantsLoading, error: applicantsError, reload: reloadApplicants, total: applicantTotal, loadMore: loadMoreApplicants, loadingMore: loadingMoreApplicants } = useAdminRows("/applicants", authHeader);
  const [activeTab, setActiveTab] = useState("payslips");
  const [search, setSearch] = useState("");
  const [syncFilter, setSyncFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");
  const [selectedApplicant, setSelectedApplicant] = useState(null);
  const applicantById = useMemo(() => new Map(applicants.map((applicant) => [String(applicant.id), applicant])), [applicants]);
  const isLoading = payrollLoading || (activeTab !== "payslips" && applicantsLoading);
  const error = payrollError || (activeTab === "recruitment" ? applicantsError : "");
  const visiblePayroll = payroll.filter((record) => {
    const isSynced = /auto.?synced/i.test(record.status || "");
    if (syncFilter === "synced" && !isSynced) return false;
    if (syncFilter === "pending" && isSynced) return false;
    const applicant = applicantById.get(String(record.applicant_id));
    const query = search.trim().toLowerCase();
    return !query || `${record.employee_code} ${record.applicant_name} ${record.position} ${applicant?.email || ""}`.toLowerCase().includes(query);
  });
  const visibleApplicants = applicants.filter((applicant) => {
    if (stageFilter !== "all" && classifyCandidateStage(applicant.bpo_status || "") !== stageFilter) {
      return false;
    }
    return !search.trim() || `${applicant.id} ${applicant.name} ${applicant.posting_title || ""} ${applicant.job_offer || ""} ${applicant.bpo_status}`.toLowerCase().includes(search.trim().toLowerCase());
  });

  return (
    <section className="admin-page">
      <PageHeading title="ATS & Payroll Sync Data" description="Review connected payroll records and recruitment stages." />
      <div className="admin-tabs" role="tablist" aria-label="ATS and payroll views">
        {[["payslips", "Payslips"], ["monitoring", "Monitoring Table"], ["recruitment", "Recruitment Process"]].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={activeTab === id} className={activeTab === id ? "active" : ""} onClick={() => setActiveTab(id)}>{label}</button>
        ))}
      </div>
      {activeTab !== "payslips" && (
        <div className="admin-filter-bar">
          {activeTab === "monitoring" ? (
            <div className="stage-filter-tabs" role="tablist" aria-label="Filter payroll sync status">
              {[
                { id: "all", label: "All Records" },
                { id: "synced", label: "Auto-Synced" },
                { id: "pending", label: "Needs Review" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={syncFilter === tab.id}
                  className={`stage-filter-tab ${syncFilter === tab.id ? "active" : ""}`}
                  onClick={() => setSyncFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="stage-filter-tabs" role="tablist" aria-label="Filter recruitment candidates by stage">
              {STAGE_FILTER_TABS.map((tab) => (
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
          )}
          <div className="table-toolbar-controls">
            <input
              className="admin-search"
              style={{ width: "min(100%, 260px)", height: 36 }}
              type="search"
              placeholder="Search employee, ID, or position…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {(search.trim() || syncFilter !== "all" || stageFilter !== "all") && (
              <button
                type="button"
                className="filter-reset-btn"
                onClick={() => {
                  setSearch("");
                  setSyncFilter("all");
                  setStageFilter("all");
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      )}
      {activeTab === "payslips" ? <PayrollWorkspace authHeader={authHeader} showToast={showToast} /> : <div className="dash-card admin-table-card">
        {activeTab === "recruitment" ? <ListLimitNote shown={applicants.length} total={applicantTotal} noun="applicants" onLoadMore={loadMoreApplicants} loading={loadingMoreApplicants} /> : <ListLimitNote shown={payroll.length} total={payrollTotal} noun="payroll records" onLoadMore={loadMorePayroll} loading={loadingMorePayroll} />}
        <RequestState loading={isLoading} error={error} empty={activeTab === "recruitment" ? (visibleApplicants.length ? "" : "No applicants are available.") : (visiblePayroll.length ? "" : "No payroll records are available.")}>
          {activeTab === "monitoring" && <div className="table-responsive"><table><thead><tr><th>Employee ID</th><th>Full Name</th><th>Contact</th><th>Last Synced</th><th>Sync Status</th></tr></thead><tbody>
            {visiblePayroll.map((record) => { const applicant = applicantById.get(String(record.applicant_id)); return <tr key={record.id}><td><strong>{record.employee_code || "—"}</strong></td><td>{record.applicant_name || "Name unavailable"}</td><td>{applicant?.email || "—"}</td><td>{record.created_at ? new Date(record.created_at).toLocaleString() : "—"}</td><td><StatusPill type={/auto.?synced/i.test(record.status || "") ? "verified" : "pending"}>{record.status || "Needs review"}</StatusPill></td></tr>; })}
          </tbody></table></div>}
          {activeTab === "recruitment" && <div className="table-responsive"><table><thead><tr><th>Candidate ID</th><th>Full Name</th><th>Position</th><th>Recruitment Stage</th><th>Action</th></tr></thead><tbody>
            {visibleApplicants.map((applicant) => <tr key={applicant.id} className="candidate-row-clickable" onClick={() => setSelectedApplicant(applicant)}><td><span className="admin-count-link">#{applicant.id}</span></td><td><strong>{applicant.name}</strong></td><td>{applicant.posting_title || applicant.job_offer || "—"}</td><td><StagePill stage={applicant.bpo_status || "Pending Application"} /></td><td><button className="admin-secondary-btn" onClick={(event) => { event.stopPropagation(); setSelectedApplicant(applicant); }}>Review &amp; Approve</button></td></tr>)}
          </tbody></table></div>}
        </RequestState>
      </div>}

      <CandidateContactModal
        candidate={selectedApplicant}
        onClose={() => setSelectedApplicant(null)}
        showToast={showToast}
        role={ROLES.ADMIN}
        authHeader={authHeader}
        onCandidateUpdated={async (updated) => {
          await reloadApplicants();
          setSelectedApplicant((prev) => (prev ? { ...prev, ...updated } : null));
        }}
      />
    </section>
  );
}

function conversationTitle(conversation, currentUserEmail) {
  if (conversation.is_group) return conversation.name;
  const other = conversation.members?.find((member) => member.email.toLowerCase() !== currentUserEmail.toLowerCase());
  return other ? getDisplayName(other.email) : "Direct message";
}

function formatChatTime(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function AdminTeamMessenger({ authHeader, loggedInEmail = "", socket, colleaguesPath = "/users" }) {
  const { rows: colleagues, loading, error } = useAdminRows(colleaguesPath, authHeader);
  const [conversations, setConversations] = useState([]);
  const [messages, setMessages] = useState([]);
  const [selectedConversationId, setSelectedConversationId] = useState("");
  const [conversationLoading, setConversationLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [chatError, setChatError] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [sending, setSending] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [sidebarQuery, setSidebarQuery] = useState("");
  const messagesEndRef = useRef(null);
  const initialSelectedRef = useRef(false);

  const selectedConversation = conversations.find((item) => String(item.id) === String(selectedConversationId));

  const loadConversations = async () => {
    try {
      const rows = await adminApiRequest("/conversations", authHeader);
      setConversations(rows);
      if (!initialSelectedRef.current && rows.length > 0) {
        initialSelectedRef.current = true;
        setSelectedConversationId((prev) => prev || String(rows[0].id));
      }
      setChatError("");
      return rows;
    } catch (requestError) {
      setChatError(friendlyMessage(requestError, "Could not load conversations."));
      return [];
    } finally {
      setConversationLoading(false);
    }
  };

  const loadMessages = async (conversationId) => {
    setMessagesLoading(true);
    setChatError("");
    try {
      const rows = await adminApiRequest(`/conversations/${conversationId}/messages`, authHeader);
      setMessages(rows);
      await adminApiRequest(`/conversations/${conversationId}/read`, authHeader, { method: "PATCH" });
      await loadConversations();
    } catch (requestError) {
      setChatError(friendlyMessage(requestError, "Could not load conversation messages."));
    } finally {
      setMessagesLoading(false);
    }
  };

  useEffect(() => {
    loadConversations();
  }, [authHeader]);

  useEffect(() => {
    if (selectedConversationId) loadMessages(selectedConversationId);
    else setMessages([]);
  }, [selectedConversationId, authHeader]);

  useEffect(() => {
    if (!socket) return undefined;
    const onNewMessage = (message) => {
      if (String(message.conversation_id) === String(selectedConversationId)) {
        setMessages((items) => items.some((item) => String(item.id) === String(message.id)) ? items : [...items, message]);
        adminApiRequest(`/conversations/${message.conversation_id}/read`, authHeader, { method: "PATCH" })
          .then(() => loadConversations())
          .catch((requestError) => setChatError(friendlyMessage(requestError, "Could not update message status.")));
      } else {
        loadConversations();
      }
    };
    const onNewConversation = () => loadConversations();
    socket.on("message:new", onNewMessage);
    socket.on("conversation:new", onNewConversation);
    return () => {
      socket.off("message:new", onNewMessage);
      socket.off("conversation:new", onNewConversation);
    };
  }, [socket, selectedConversationId, authHeader]);

  // The hosted website has no live connection. Quietly look for new conversations once a minute, and for new
  // messages in the open conversation every few seconds; nothing is redrawn or scrolled when nothing changed,
  // and a failed refresh says nothing.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  useFallbackRefresh(socket, async () => {
    const rows = await adminApiRequest("/conversations", authHeader);
    setConversations((current) =>
      sameItems(current, rows, (c) => `${c.id}|${c.name}|${c.unread_count ?? ""}|${c.last_message?.id ?? ""}|${c.updated_at ?? ""}`) ? current : rows
    );
  });
  useFallbackRefresh(
    socket,
    async () => {
      const openId = selectedConversationId;
      const latest = await adminApiRequest(`/conversations/${openId}/messages`, authHeader);
      if (sameItems(messagesRef.current, latest, (m) => String(m.id))) return;
      setMessages(latest);
      await adminApiRequest(`/conversations/${openId}/read`, authHeader, { method: "PATCH" });
      setConversations(await adminApiRequest("/conversations", authHeader));
    },
    { enabled: Boolean(selectedConversationId), intervalMs: OPEN_CHAT_REFRESH_MS }
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const filteredConversations = useMemo(() => {
    const query = sidebarQuery.trim().toLowerCase();
    if (!query) return conversations;
    return conversations.filter((conv) => {
      const title = conversationTitle(conv, loggedInEmail).toLowerCase();
      const preview = (conv.last_message?.body || "").toLowerCase();
      return title.includes(query) || preview.includes(query);
    });
  }, [conversations, sidebarQuery, loggedInEmail]);

  const filteredColleagues = useMemo(() => {
    const query = sidebarQuery.trim().toLowerCase();
    const others = colleagues.filter((user) => user.email?.toLowerCase() !== loggedInEmail.toLowerCase());
    if (!query) return others;
    return others.filter(
      (user) =>
        getDisplayName(user.email).toLowerCase().includes(query) ||
        (user.email || "").toLowerCase().includes(query) ||
        (user.role || "").toLowerCase().includes(query)
    );
  }, [colleagues, sidebarQuery, loggedInEmail]);

  const selectConversation = (conversation) => setSelectedConversationId(String(conversation.id));

  const startDirectMessage = async (user) => {
    setChatError("");
    try {
      const conversation = await adminApiRequest("/conversations", authHeader, {
        method: "POST",
        body: JSON.stringify({ member_ids: [user.id] }),
      });
      await loadConversations();
      selectConversation(conversation);
    } catch (requestError) {
      setChatError(friendlyMessage(requestError, "Could not start conversation."));
    }
  };

  const createGroup = async (event) => {
    event.preventDefault();
    if (groupMembers.length < 2) {
      setChatError("Choose at least two colleagues for a group conversation.");
      return;
    }
    setCreatingGroup(true);
    setChatError("");
    try {
      const conversation = await adminApiRequest("/conversations", authHeader, {
        method: "POST",
        body: JSON.stringify({ name: groupName.trim(), member_ids: groupMembers }),
      });
      setGroupOpen(false);
      setGroupName("");
      setGroupMembers([]);
      await loadConversations();
      selectConversation(conversation);
    } catch (requestError) {
      setChatError(friendlyMessage(requestError, "Could not create group conversation."));
    } finally {
      setCreatingGroup(false);
    }
  };

  const sendMessage = async (event) => {
    if (event) event.preventDefault();
    if (!selectedConversationId || !messageBody.trim() || sending) return;
    setSending(true);
    setChatError("");
    try {
      const message = await adminApiRequest(`/conversations/${selectedConversationId}/messages`, authHeader, {
        method: "POST",
        body: JSON.stringify({ body: messageBody.trim() }),
      });
      setMessages((items) => items.some((item) => String(item.id) === String(message.id)) ? items : [...items, message]);
      setMessageBody("");
      await loadConversations();
    } catch (requestError) {
      setChatError(friendlyMessage(requestError, "Could not send message."));
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  const totalUnread = conversations.reduce((sum, item) => sum + Number(item.unread_count || 0), 0);

  const selectedSubtitle = useMemo(() => {
    if (!selectedConversation) return "";
    if (selectedConversation.is_group) {
      const names = (selectedConversation.members || [])
        .map((member) => getDisplayName(member.email))
        .slice(0, 4)
        .join(", ");
      const count = selectedConversation.members?.length || 0;
      return `${count} members${names ? ` · ${names}` : ""}`;
    }
    const partner = (selectedConversation.members || []).find(
      (member) => member.email?.toLowerCase() !== loggedInEmail.toLowerCase()
    );
    return partner ? `${partner.role || "Team Member"} · ${partner.email}` : "Direct message";
  }, [selectedConversation, loggedInEmail]);

  return (
    <section className="admin-page">
      <PageHeading
        title="Internal Team Messenger"
        description="Real-time direct messages and department channels across OmniWorkforce."
      />
      {chatError && <div className="admin-notice admin-notice-error" role="alert">{chatError}</div>}

      <div className="admin-messenger">
        <aside className="admin-messenger-list">
          <div className="admin-messenger-list-heading">
            <div className="messenger-title-group">
              <strong>Chats</strong>
              {totalUnread > 0 && <span className="messenger-total-unread">{totalUnread}</span>}
            </div>
            <button
              type="button"
              className="admin-new-group-btn"
              onClick={() => setGroupOpen((open) => !open)}
            >
              <Icon style={{ width: 14, height: 14 }}>
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <line x1="19" y1="8" x2="19" y2="14" />
                <line x1="22" y1="11" x2="16" y2="11" />
              </Icon>
              <span>New Group</span>
            </button>
          </div>

          <div className="messenger-search-bar">
            <span className="messenger-search-icon" aria-hidden="true">
              <Icon style={{ width: 14, height: 14 }}>
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </Icon>
            </span>
            <input
              type="search"
              placeholder="Search chats or people..."
              aria-label="Search chats or colleagues"
              value={sidebarQuery}
              onChange={(event) => setSidebarQuery(event.target.value)}
            />
          </div>

          <div className="messenger-sidebar-scroll">
            <div className="admin-contact-section">
              <span className="admin-muted-label">Active Conversations</span>
              {conversationLoading ? (
                <div className="admin-contact-empty">Loading conversations…</div>
              ) : filteredConversations.length === 0 ? (
                <div className="admin-contact-empty">
                  {sidebarQuery ? "No matching chats." : "No active conversations yet."}
                </div>
              ) : (
                filteredConversations.map((conversation) => {
                  const title = conversationTitle(conversation, loggedInEmail);
                  const isActive = String(conversation.id) === String(selectedConversationId);
                  return (
                    <button
                      type="button"
                      className={`admin-contact ${isActive ? "active" : ""}`}
                      key={conversation.id}
                      onClick={() => selectConversation(conversation)}
                    >
                      <span className={`admin-contact-avatar ${conversation.is_group ? "group" : ""}`}>
                        {conversation.is_group ? (
                          <Icon style={{ width: 16, height: 16 }}>
                            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                            <circle cx="9" cy="7" r="4" />
                            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                          </Icon>
                        ) : (
                          <HumanAvatar name={title} />
                        )}
                      </span>
                      <span className="admin-contact-text">
                        <span className="admin-contact-top">
                          <strong>{title}</strong>
                          {conversation.last_message?.created_at && (
                            <time className="admin-contact-time">
                              {formatChatTime(conversation.last_message.created_at)}
                            </time>
                          )}
                        </span>
                        <span className="admin-contact-bottom">
                          <small>
                            {conversation.last_message?.body ||
                              (conversation.is_group ? "Group channel" : "Start messaging")}
                          </small>
                          {conversation.unread_count > 0 && (
                            <span className="admin-unread-badge">{conversation.unread_count}</span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="admin-contact-section directory">
              <span className="admin-muted-label">Team Directory</span>
              <RequestState loading={loading} error={error} empty={filteredColleagues.length ? "" : "No colleagues found."}>
                {filteredColleagues.map((user) => (
                  <button
                    type="button"
                    className="admin-contact directory-item"
                    key={user.id}
                    onClick={() => startDirectMessage(user)}
                  >
                    <span className="admin-contact-avatar subtle"><HumanAvatar name={user.email} /></span>
                    <span className="admin-contact-text">
                      <strong>{getDisplayName(user.email)}</strong>
                      <small>{user.role}</small>
                    </span>
                    <span className="directory-dm-icon" aria-hidden="true">
                      <Icon style={{ width: 14, height: 14 }}>
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                      </Icon>
                    </span>
                  </button>
                ))}
              </RequestState>
            </div>
          </div>
        </aside>

        <div className="admin-messenger-conversation">
          {selectedConversation ? (
            <>
              <header className="admin-conversation-header">
                <div className={`admin-contact-avatar ${selectedConversation.is_group ? "group" : ""}`}>
                  {selectedConversation.is_group ? (
                    <Icon style={{ width: 16, height: 16 }}>
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </Icon>
                  ) : (
                    <HumanAvatar name={conversationTitle(selectedConversation, loggedInEmail)} />
                  )}
                </div>
                <div className="admin-conversation-header-info">
                  <strong>{conversationTitle(selectedConversation, loggedInEmail)}</strong>
                  <small>{selectedSubtitle}</small>
                </div>
              </header>

              <div className="admin-message-list" aria-live="polite">
                {messagesLoading ? (
                  <div className="admin-notice">Loading messages…</div>
                ) : messages.length === 0 ? (
                  <div className="admin-message-placeholder">
                    <div className="admin-message-icon" aria-hidden="true">
                      <Icon style={{ width: 24, height: 24 }}>
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                      </Icon>
                    </div>
                    <h2>Start the conversation</h2>
                    <p>Send a message below to connect with {conversationTitle(selectedConversation, loggedInEmail)}.</p>
                  </div>
                ) : (
                  messages.map((message) => {
                    const isMine = message.sender_email?.toLowerCase() === loggedInEmail.toLowerCase();
                    return (
                      <div className={`admin-message-row ${isMine ? "mine" : ""}`} key={message.id}>
                        {!isMine && (
                          <span className="message-sender-avatar" aria-hidden="true">
                            <HumanAvatar name={message.sender_email} />
                          </span>
                        )}
                        <div className="admin-message-bubble">
                          {!isMine && <strong>{getDisplayName(message.sender_email)}</strong>}
                          <p>{message.body}</p>
                          <time>{formatChatTime(message.created_at)}</time>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              <form className="admin-message-compose" onSubmit={sendMessage}>
                <textarea
                  aria-label="Message"
                  rows={1}
                  maxLength="5000"
                  placeholder="Write a message… (Press Enter to send)"
                  value={messageBody}
                  onChange={(event) => setMessageBody(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                />
                <button
                  className="btn-primary messenger-send-btn"
                  disabled={sending || !messageBody.trim()}
                  type="submit"
                >
                  <Icon style={{ width: 15, height: 15 }}>
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </Icon>
                  <span>{sending ? "Sending" : "Send"}</span>
                </button>
              </form>
            </>
          ) : (
            <div className="admin-message-placeholder">
              <div className="admin-message-icon" aria-hidden="true">
                <Icon style={{ width: 24, height: 24 }}>
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                </Icon>
              </div>
              <h2>Team Messenger</h2>
              <p>Select an active channel or choose a colleague from the directory to start messaging.</p>
            </div>
          )}
        </div>
      </div>

      {groupOpen && (
        <div className="admin-group-modal-backdrop" role="presentation" onClick={() => setGroupOpen(false)}>
          <form className="dash-card admin-group-modal" onSubmit={createGroup} onClick={(event) => event.stopPropagation()}>
            <div className="admin-group-modal-head">
              <h2>New Group Channel</h2>
              <button
                type="button"
                className="admin-group-close"
                aria-label="Close modal"
                onClick={() => setGroupOpen(false)}
              >
                <Icon style={{ width: 16, height: 16 }}>
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </Icon>
              </button>
            </div>
            <label>
              Channel Name
              <input
                required
                placeholder="e.g. Payroll Cutoff Coordination"
                value={groupName}
                onChange={(event) => setGroupName(event.target.value)}
              />
            </label>
            <fieldset>
              <legend>Select at least two colleagues</legend>
              {colleagues
                .filter((user) => user.email?.toLowerCase() !== loggedInEmail.toLowerCase())
                .map((user) => (
                  <label className="admin-group-option" key={user.id}>
                    <input
                      type="checkbox"
                      checked={groupMembers.includes(String(user.id))}
                      onChange={(event) =>
                        setGroupMembers((members) =>
                          event.target.checked
                            ? [...members, String(user.id)]
                            : members.filter((id) => id !== String(user.id))
                        )
                      }
                    />
                    <span>{getDisplayName(user.email)}</span>
                    <small>{user.role}</small>
                  </label>
                ))}
            </fieldset>
            <div className="admin-form-actions">
              <button className="btn-primary btn-small" type="submit" disabled={creatingGroup}>
                {creatingGroup ? "Creating…" : "Create Group"}
              </button>
              <button className="admin-secondary-btn" type="button" onClick={() => setGroupOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
