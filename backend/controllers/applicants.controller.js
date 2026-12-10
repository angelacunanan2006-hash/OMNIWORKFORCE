import Applicant from "../models/Applicant.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { notifyRole, notifyUser } from "../services/notify.js";
import { ROLES } from "../constants/roles.js";
import { LIST_LIMITS, parsePaging, setPageHeaders } from "../services/listLimit.js";

const ADMIN_ONLY_HIRE_STAGE = /hired|onboard|verified\s*by\s*admin/i;
const APPROVAL_REQUEST_STAGE = "Pending Admin Hiring Approval";

export const getAll = asyncHandler(async (req, res) => {
  const { limit, offset } = parsePaging(req.query, LIST_LIMITS.applicants);
  const [rows, total] = await Promise.all([Applicant.getAll({ limit, offset }), Applicant.count()]);
  setPageHeaders(res, { total, limit, offset, returned: rows.length });
  res.json(rows);
});

export const getOne = asyncHandler(async (req, res) => {
  const applicant = await Applicant.getById(req.params.id);
  if (!applicant) return res.status(404).json({ error: "Applicant not found" });
  res.json(applicant);
});

const cleanOpt = (val, maxLen = 160) =>
  typeof val === "string" ? val.trim().slice(0, maxLen) : undefined;

// referred_by is always the logged-in user's own ID, from the verified token
export const create = asyncHandler(async (req, res) => {
  const name = cleanOpt(req.body?.name, 140);
  if (!name) return res.status(400).json({ error: "name is required" });
  const job_posting_id = req.body?.job_posting_id;
  if (job_posting_id !== undefined && job_posting_id !== null && !/^\d+$/.test(String(job_posting_id))) {
    return res.status(400).json({ error: "job_posting_id must be a valid posting ID" });
  }
  res.status(201).json(
    await Applicant.create({
      name,
      email: cleanOpt(req.body?.email, 254) || null,
      phone: cleanOpt(req.body?.phone, 40) || null,
      location: cleanOpt(req.body?.location, 160) || null,
      notes: cleanOpt(req.body?.notes, 2000) || null,
      job_offer: cleanOpt(req.body?.job_offer, 140) || null,
      salary: cleanOpt(req.body?.salary, 60) || null,
      referred_by: req.user.id,
      job_posting_id: job_posting_id ? Number(job_posting_id) : null,
    })
  );
});

export const update = asyncHandler(async (req, res) => {
  if (
    req.body?.job_posting_id !== undefined &&
    req.body.job_posting_id !== null &&
    !/^\d+$/.test(String(req.body.job_posting_id))
  ) {
    return res.status(400).json({ error: "job_posting_id must be a valid posting ID" });
  }

  const nextStage = typeof req.body?.bpo_status === "string" ? req.body.bpo_status.trim().slice(0, 80) : undefined;
  const isAdmin = req.user.role === ROLES.ADMIN;

  // Strictly enforce: ONLY Admin Office can approve a candidate as Hired / Verified by Admin
  if (nextStage && ADMIN_ONLY_HIRE_STAGE.test(nextStage) && !isAdmin) {
    return res.status(403).json({
      error: "Only Admin Office can approve hiring decisions. Please submit the candidate for Admin Hiring Approval.",
    });
  }

  // Recruitment role can access all candidate info and submit a candidate for Admin Hiring Approval,
  // but cannot directly modify other fields or approve hires.
  if (req.user.role === ROLES.RECRUITMENT) {
    const bodyKeys = Object.keys(req.body || {});
    const onlyApprovalRequest =
      bodyKeys.length === 1 &&
      bodyKeys[0] === "bpo_status" &&
      nextStage === APPROVAL_REQUEST_STAGE;
    if (!onlyApprovalRequest) {
      return res.status(403).json({
        error: "Recruitment can review candidate information and submit candidates for Admin Hiring Approval.",
      });
    }
  }

  const before = await Applicant.getById(req.params.id);
  if (!before) return res.status(404).json({ error: "Applicant not found" });

  // Prevent non-Admins from overwriting an already Admin-approved hired status
  if (nextStage && !isAdmin && ADMIN_ONLY_HIRE_STAGE.test(before.bpo_status || "") && nextStage !== before.bpo_status) {
    return res.status(403).json({
      error: "This candidate's hiring status has already been decided by Admin Office.",
    });
  }

  const allowedUpdate = {
    bpo_status: nextStage,
    payout_status: cleanOpt(req.body?.payout_status, 80),
    job_posting_id:
      req.body?.job_posting_id === undefined
        ? undefined
        : req.body.job_posting_id
          ? Number(req.body.job_posting_id)
          : null,
    phone: cleanOpt(req.body?.phone, 40),
    location: cleanOpt(req.body?.location, 160),
    notes: cleanOpt(req.body?.notes, 2000),
  };

  const updated = await Applicant.update(req.params.id, allowedUpdate);
  if (!updated) return res.status(404).json({ error: "Applicant not found" });

  const stageChanged = before.bpo_status !== updated.bpo_status;
  if (stageChanged) {
    if (updated.bpo_status === APPROVAL_REQUEST_STAGE && !isAdmin) {
      await notifyRole(
        ROLES.ADMIN,
        "Hiring Approval Requested",
        `${updated.name} was submitted by ${req.user.role} for Admin hiring approval.`,
        req.user.id
      );
    } else if (isAdmin && /hired|onboard/i.test(updated.bpo_status || "")) {
      await Promise.all([
        notifyRole(
          ROLES.RECRUITERS_HR,
          "Candidate Approved & Hired",
          `Admin Office approved ${updated.name} as ${updated.bpo_status}.`,
          req.user.id
        ),
        notifyRole(
          ROLES.RECRUITMENT,
          "Candidate Approved & Hired",
          `Admin Office approved ${updated.name} as ${updated.bpo_status}.`,
          req.user.id
        ),
      ]);
    }

    if (updated.referred_by && String(updated.referred_by) !== String(req.user.id)) {
      await notifyUser(
        updated.referred_by,
        "Applicant stage updated",
        `${updated.name} moved to ${updated.bpo_status}.`
      );
    }
  }

  res.json(updated);
});

export const remove = asyncHandler(async (req, res) => {
  await Applicant.remove(req.params.id);
  res.status(204).end();
});
