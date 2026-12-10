import PayrollRecord from "../models/PayrollRecord.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { LIST_LIMITS, parsePaging, setPageHeaders } from "../services/listLimit.js";

export const getAll = asyncHandler(async (req, res) => {
  const { limit, offset } = parsePaging(req.query, LIST_LIMITS.payrollRecords);
  const [rows, total] = await Promise.all([PayrollRecord.getAll({ limit, offset }), PayrollRecord.count()]);
  setPageHeaders(res, { total, limit, offset, returned: rows.length });
  res.json(rows);
});

export const getOne = asyncHandler(async (req, res) => {
  const record = await PayrollRecord.getById(req.params.id);
  if (!record) return res.status(404).json({ error: "Payroll record not found" });
  res.json(record);
});

const cleanText = (val, maxLen = 120) =>
  typeof val === "string" ? val.trim().slice(0, maxLen) : undefined;

export const create = asyncHandler(async (req, res) => {
  const applicantIdRaw = req.body?.applicant_id;
  if (!/^\d+$/.test(String(applicantIdRaw ?? ""))) {
    return res.status(400).json({ error: "applicant_id must be a valid numeric ID." });
  }
  const employee_code = cleanText(req.body?.employee_code, 40);
  if (!employee_code) {
    return res.status(400).json({ error: "employee_code is required." });
  }
  res.status(201).json(
    await PayrollRecord.create({
      applicant_id: Number(applicantIdRaw),
      employee_code,
      position: cleanText(req.body?.position, 120) || "Staff",
      base_salary: cleanText(req.body?.base_salary, 40) || "₱0",
      sync_source: cleanText(req.body?.sync_source, 80) || "ATS Direct Sync",
    })
  );
});

export const update = asyncHandler(async (req, res) => {
  const allowedFields = {
    position: cleanText(req.body?.position, 120),
    base_salary: cleanText(req.body?.base_salary, 40),
    status: cleanText(req.body?.status, 60),
    department: cleanText(req.body?.department, 100),
    role_group: cleanText(req.body?.role_group, 60),
    account_campaign: cleanText(req.body?.account_campaign, 120),
    site_location: cleanText(req.body?.site_location, 120),
    shift_schedule: cleanText(req.body?.shift_schedule, 100),
  };
  const updated = await PayrollRecord.update(req.params.id, allowedFields);
  if (!updated) return res.status(404).json({ error: "Payroll record not found" });
  res.json(updated);
});

export const remove = asyncHandler(async (req, res) => {
  await PayrollRecord.remove(req.params.id);
  res.status(204).end();
});
