import { asyncHandler } from "../middleware/asyncHandler.js";
import { recordAudit } from "../services/audit.js";
import { erasePersonalData, exportPersonalData } from "../services/personalData.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const cleanEmail = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");

const entityOf = ({ userIds = [], applicantIds = [] }) =>
  [...userIds.map((id) => `user:${id}`), ...applicantIds.map((id) => `applicant:${id}`)].join(",").slice(0, 80) || null;

// The person is named in the request body, never in the URL, so the address stays out of web-server
// and proxy logs. The audit log gets counts and ids only.
export const exportPerson = asyncHandler(async (req, res) => {
  const email = cleanEmail(req.body?.email);
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Enter the person's email address." });
  const data = await exportPersonalData(email);
  if (!data) {
    await recordAudit(req, { action: "privacy.export", entityType: "person", outcome: "failure", details: { found: false } });
    return res.status(404).json({ error: "No account or applicant record has that email address." });
  }
  await recordAudit(req, {
    action: "privacy.export",
    entityType: "person",
    entityId: entityOf({ userIds: data.accounts.map((a) => a.id), applicantIds: data.applications.map((a) => a.id) }),
    details: {
      accounts: data.accounts.length,
      applications: data.applications.length,
      payroll_records: data.payroll_records.length,
      messenger_messages: data.messenger_messages.length,
    },
  });
  res.set({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": 'attachment; filename="omniworkforce-personal-data.json"',
    "Cache-Control": "no-store",
  });
  res.send(JSON.stringify(data, null, 2));
});

// Two steps on purpose: ask with confirm=false to see what would change, then repeat with the
// address typed again and confirm=true to do it.
export const erasePerson = asyncHandler(async (req, res) => {
  const email = cleanEmail(req.body?.email);
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: "Enter the person's email address." });
  const confirm = req.body?.confirm === true;
  if (confirm && cleanEmail(req.body?.confirmEmail) !== email) {
    return res.status(400).json({ error: "Type the same email address again to confirm the erase." });
  }

  const result = await erasePersonalData(email, req.user, { dryRun: !confirm });
  if (result.kind === "not-found") return res.status(404).json({ error: "No account or applicant record has that email address." });
  if (result.kind === "refused") {
    await recordAudit(req, { action: "privacy.erase", entityType: "person", outcome: "denied", details: { reason: "refused" } });
    return res.status(409).json({ error: result.message });
  }
  if (result.kind === "preview") {
    return res.json({ status: "preview", counts: result.counts, kept: result.kept });
  }
  await recordAudit(req, {
    action: "privacy.erase",
    entityType: "person",
    entityId: entityOf(result.ids),
    details: result.counts,
  });
  res.json({ status: "erased", counts: result.counts, kept: result.kept });
});
