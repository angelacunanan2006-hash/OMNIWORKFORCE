import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { adminApiRequest } from "../../hooks/useAdminRows";
import { ROLES } from "../../constants/roles";
import Icon from "../shared/Icon";
import HumanAvatar from "../shared/HumanAvatar";
import StatusPill from "../shared/StatusPill";
import { EASE_OUT, SPRING_SNAPPY } from "../shared/MotionPrimitives";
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
  if (/hired|onboard|verified/i.test(stage)) return "verified";
  if (/interview|screen|offer|approval/i.test(stage)) return "interview";
  return "pending";
}

function formatDate(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

function isSafeEmail(value) {
  return typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function isSafePhone(value) {
  return typeof value === "string" && /^[+\d\s().-]{6,24}$/.test(value.trim());
}

export default function CandidateContactModal({
  candidate,
  onClose,
  showToast,
  role,
  authHeader,
  onCandidateUpdated,
}) {
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    setActionError("");
    setSubmitting(false);
  }, [candidate?.id]);

  useEffect(() => {
    if (!candidate) return undefined;
    const handleKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [candidate, onClose]);

  const copyValue = (label, value) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).then(
      () => showToast?.(`${label} copied to clipboard.`),
      () => showToast?.(`${label}: ${value}`)
    );
  };

  const stage = candidate?.bpo_status || "Pending Application";
  const statusType = classifyStage(stage);
  const email = candidate?.email?.trim() || "";
  const phone = candidate?.phone?.trim() || "";
  const location = candidate?.location?.trim() || "";

  const isAdmin = role === ROLES.ADMIN;
  const canRequestApproval = role === ROLES.RECRUITERS_HR || role === ROLES.RECRUITMENT;
  const isHired = /hired|onboard|verified\s*by\s*admin/i.test(stage);
  const isAwaitingAdmin = /pending admin hiring approval/i.test(stage);
  const isRejected = /reject/i.test(stage);

  const updateCandidateStage = async (nextStage, successMsg) => {
    if (!candidate || !authHeader || submitting) return;
    setSubmitting(true);
    setActionError("");
    try {
      const updated = await adminApiRequest(`/applicants/${candidate.id}`, authHeader, {
        method: "PATCH",
        body: JSON.stringify({ bpo_status: nextStage }),
      });
      showToast?.(successMsg);
      await onCandidateUpdated?.(updated);
    } catch (err) {
      setActionError(friendlyMessage(err, "Could not update hiring approval status."));
    } finally {
      setSubmitting(false);
    }
  };

  const ADMIN_STAGE_OPTIONS = [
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

  return (
    <AnimatePresence>
      {candidate && (
        <motion.div
          className="candidate-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="candidate-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          onClick={onClose}
        >
          <motion.div
            className="candidate-modal-card"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="candidate-modal-header">
              <div className="candidate-modal-identity">
                <span className="candidate-modal-avatar" aria-hidden="true">
                  <HumanAvatar name={candidate.name} />
                </span>
                <div className="candidate-modal-title-wrap">
                  <div className="candidate-modal-id-row">
                    <h2 id="candidate-modal-title">{candidate.name}</h2>
                    <span className="candidate-modal-id">#{candidate.id}</span>
                  </div>
                  <p className="candidate-modal-role">
                    {candidate.posting_title || candidate.job_offer || "General Application"}
                    {candidate.posting_department ? ` · ${candidate.posting_department}` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="candidate-modal-close"
                onClick={onClose}
                aria-label="Close candidate contact details"
              >
                <Icon style={{ width: 17, height: 17 }}>
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </Icon>
              </button>
            </header>

            <div className="candidate-modal-body">
              <div className="candidate-stage-strip">
                <span className="candidate-section-label">Current Pipeline Stage</span>
                <StatusPill type={statusType}>{stage}</StatusPill>
              </div>

              {/* Admin-Only Hiring Approval Controls */}
              {authHeader && (
                <section
                  className={`candidate-approval-box ${isHired ? "is-hired" : isAwaitingAdmin ? "is-pending" : ""}`}
                  aria-label="Hiring Approval"
                >
                  <div className="candidate-approval-head">
                    <div>
                      <strong>
                        {isAdmin ? "Admin Hiring Approval" : "Hiring Decision Policy"}
                      </strong>
                      <p>
                        {isAdmin
                          ? isHired
                            ? "This candidate has been approved and hired by Admin Office. You may update the stage below at any time."
                            : "Review candidate contact & offer details below, then approve hiring, decline, or adjust pipeline stage."
                          : isHired
                            ? "Approved and hired by Admin Office. Full contact details remain accessible below."
                            : isAwaitingAdmin
                              ? "Submitted to Admin Office. Only Admin can approve if this candidate will be hired."
                              : "You have full access to candidate information. Final hiring approval is handled by Admin Office."}
                      </p>
                    </div>
                  </div>

                  {actionError && (
                    <div className="candidate-approval-error" role="alert">
                      {actionError}
                    </div>
                  )}

                  {isAdmin ? (
                    <div className="candidate-approval-actions">
                      {!isHired && (
                        <motion.button
                          type="button"
                          className="candidate-approve-btn"
                          disabled={submitting}
                          onClick={() =>
                            updateCandidateStage(
                              "Hired & Onboarded",
                              `Approved and hired ${candidate.name}.`
                            )
                          }
                          whileTap={{ scale: 0.96 }}
                        >
                          <Icon style={{ width: 15, height: 15 }}>
                            <polyline points="20 6 9 17 4 12" />
                          </Icon>
                          <span>{submitting ? "Approving…" : "Approve & Hire"}</span>
                        </motion.button>
                      )}
                      {!isRejected && (
                        <motion.button
                          type="button"
                          className="candidate-decline-btn"
                          disabled={submitting}
                          onClick={() =>
                            updateCandidateStage(
                              "Rejected",
                              `Declined hiring approval for ${candidate.name}.`
                            )
                          }
                          whileTap={{ scale: 0.96 }}
                        >
                          Decline Hire
                        </motion.button>
                      )}
                      {isHired && (
                        <span className="candidate-approved-note">
                          <Icon style={{ width: 14, height: 14 }}>
                            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                            <polyline points="22 4 12 14.01 9 11.01" />
                          </Icon>
                          <span>Admin Hiring Approval Completed</span>
                        </span>
                      )}
                      <select
                        aria-label={`Admin stage override for ${candidate.name}`}
                        className="admin-stage-select"
                        disabled={submitting}
                        value={ADMIN_STAGE_OPTIONS.includes(stage) ? stage : "Pending Application"}
                        onChange={(event) =>
                          updateCandidateStage(
                            event.target.value,
                            `Updated ${candidate.name} to ${event.target.value}.`
                          )
                        }
                      >
                        {ADMIN_STAGE_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    canRequestApproval && !isHired && !isAwaitingAdmin && !isRejected && (
                      <div className="candidate-approval-actions">
                        <motion.button
                          type="button"
                          className="candidate-request-approval-btn"
                          disabled={submitting}
                          onClick={() =>
                            updateCandidateStage(
                              "Pending Admin Hiring Approval",
                              `Submitted ${candidate.name} to Admin Office for hiring approval.`
                            )
                          }
                          whileTap={{ scale: 0.96 }}
                        >
                          <Icon style={{ width: 14, height: 14 }}>
                            <path d="M22 2 11 13" />
                            <polygon points="22 2 15 22 11 13 2 9 22 2" />
                          </Icon>
                          <span>
                            {submitting ? "Submitting…" : "Submit for Admin Hiring Approval"}
                          </span>
                        </motion.button>
                      </div>
                    )
                  )}
                </section>
              )}

              <section className="candidate-detail-section" aria-label="Contact Information">
                <h3>Contact Information</h3>
                <div className="candidate-contact-list">
                  <div className="candidate-contact-item">
                    <span className="candidate-contact-icon" aria-hidden="true">
                      <Icon style={{ width: 16, height: 16 }}>
                        <rect x="2" y="4" width="20" height="16" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </Icon>
                    </span>
                    <div className="candidate-contact-text">
                      <span className="candidate-contact-label">Email Address</span>
                      {isSafeEmail(email) ? (
                        <a href={`mailto:${email}`} className="candidate-contact-link">
                          {email}
                        </a>
                      ) : (
                        <strong>{email || "Not provided"}</strong>
                      )}
                    </div>
                    {email && (
                      <motion.button
                        type="button"
                        className="candidate-copy-btn"
                        onClick={() => copyValue("Email", email)}
                        whileTap={{ scale: 0.94 }}
                        transition={SPRING_SNAPPY}
                      >
                        Copy
                      </motion.button>
                    )}
                  </div>

                  <div className="candidate-contact-item">
                    <span className="candidate-contact-icon" aria-hidden="true">
                      <Icon style={{ width: 16, height: 16 }}>
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                      </Icon>
                    </span>
                    <div className="candidate-contact-text">
                      <span className="candidate-contact-label">Mobile / Phone</span>
                      {isSafePhone(phone) ? (
                        <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="candidate-contact-link">
                          {phone}
                        </a>
                      ) : (
                        <strong>{phone || "Not on file"}</strong>
                      )}
                    </div>
                    {phone && (
                      <motion.button
                        type="button"
                        className="candidate-copy-btn"
                        onClick={() => copyValue("Phone number", phone)}
                        whileTap={{ scale: 0.94 }}
                        transition={SPRING_SNAPPY}
                      >
                        Copy
                      </motion.button>
                    )}
                  </div>

                  <div className="candidate-contact-item">
                    <span className="candidate-contact-icon" aria-hidden="true">
                      <Icon style={{ width: 16, height: 16 }}>
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </Icon>
                    </span>
                    <div className="candidate-contact-text">
                      <span className="candidate-contact-label">Location</span>
                      <strong>{location || "Metro Manila, Philippines"}</strong>
                    </div>
                  </div>
                </div>
              </section>

              <section className="candidate-detail-section" aria-label="Application Details">
                <h3>Application &amp; Offer Details</h3>
                <dl className="candidate-meta-grid">
                  <div>
                    <dt>Salary Offer</dt>
                    <dd>{candidate.salary || "—"}</dd>
                  </div>
                  <div>
                    <dt>Referral / Payout Status</dt>
                    <dd>{candidate.payout_status || "Pending Verification"}</dd>
                  </div>
                  <div>
                    <dt>Referred / Handled By</dt>
                    <dd>{candidate.referred_by_email || "Direct Application"}</dd>
                  </div>
                  <div>
                    <dt>Date Added</dt>
                    <dd>{formatDate(candidate.created_at)}</dd>
                  </div>
                </dl>
              </section>

              {candidate.notes && (
                <section className="candidate-detail-section" aria-label="Recruiter Notes">
                  <h3>Recruiter Notes</h3>
                  <p className="candidate-notes-text">{candidate.notes}</p>
                </section>
              )}
            </div>

            <footer className="candidate-modal-footer">
              {isSafeEmail(email) && (
                <a className="btn-primary btn-small candidate-mailto-btn" href={`mailto:${email}`}>
                  <Icon style={{ width: 14, height: 14 }}>
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </Icon>
                  <span>Email Candidate</span>
                </a>
              )}
              <button type="button" className="admin-secondary-btn" onClick={onClose}>
                Close
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
