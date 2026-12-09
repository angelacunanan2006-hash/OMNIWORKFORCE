import { useState } from "react";
import { motion } from "motion/react";
import { useAdminRows } from "../../hooks/useAdminRows";
import { downloadPayslipPdf } from "../../utils/downloadPayslipPdf";
import Icon from "../shared/Icon";
import StatusPill from "../shared/StatusPill";
import { SPRING_SNAPPY, staggerContainer, staggerItem } from "../shared/MotionPrimitives";
import "../admin/AdminPortal.css";
import "./PayrollWorkspace.css";

function currency(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(amount);
}

function displayDate(value) {
  if (!value) return "—";
  return new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

function PayslipLines({ label, items, includeBasicPay }) {
  const rows = includeBasicPay
    ? [{ label: "Basic Pay (Semi-Monthly)", amount: includeBasicPay }, ...(items || [])]
    : items || [];

  return (
    <section className="own-payslip-lines">
      <h3>{label}</h3>
      {rows.length ? (
        <ul>
          {rows.map((item, index) => (
            <li key={`${item.label}-${index}`}>
              <span>{item.label}</span>
              <strong>{currency(item.amount)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p>No {label.toLowerCase()} recorded.</p>
      )}
    </section>
  );
}

export default function OwnPayslips({ authHeader, showToast }) {
  const { rows: payslips, loading, error } = useAdminRows("/payroll-runs/me/payslips", authHeader);
  const [downloadingId, setDownloadingId] = useState("");

  const handleDownloadPdf = (slip) => {
    setDownloadingId(String(slip.id));
    try {
      downloadPayslipPdf(slip);
      showToast?.(`Payslip PDF downloaded (${slip.employee_code}).`);
    } catch {
      showToast?.("Could not generate the payslip PDF.");
    } finally {
      setDownloadingId("");
    }
  };

  return (
    <section className="admin-page">
      <div className="admin-page-heading">
        <div>
          <h1>My Payslip Details</h1>
          <p>Review finalized semi-monthly statements and download official PDF copies.</p>
        </div>
        {payslips.length > 0 && (
          <span className="own-payslip-count">
            {payslips.length} {payslips.length === 1 ? "statement" : "statements"} available
          </span>
        )}
      </div>

      {error && (
        <div className="admin-notice admin-notice-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="dash-card admin-notice">Loading your payslips…</div>
      ) : !error && payslips.length === 0 ? (
        <div className="dash-card own-payslip-empty">
          <div className="own-payslip-empty-icon" aria-hidden="true">
            <Icon style={{ width: 22, height: 22 }}>
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
            </Icon>
          </div>
          <h2>No finalized payslips yet</h2>
          <p>Paid payslips linked to your employee email will appear here with PDF download access.</p>
        </div>
      ) : (
        <motion.div
          className="payroll-slip-list"
          variants={staggerContainer}
          initial="hidden"
          animate="show"
        >
          {payslips.map((slip) => (
            <motion.article
              className="dash-card payroll-slip-card own-payslip-card"
              key={slip.id}
              variants={staggerItem}
              whileHover={{ y: -2 }}
              transition={SPRING_SNAPPY}
            >
              <div className="payroll-slip-heading">
                <div>
                  <h2>{slip.employee_name}</h2>
                  <p>
                    <span className="own-payslip-code">{slip.employee_code}</span> ·{" "}
                    {slip.position || "Staff Member"}
                  </p>
                </div>

                <div className="own-payslip-actions">
                  <StatusPill type="verified">{slip.status}</StatusPill>
                  <motion.button
                    type="button"
                    className="btn-primary own-pdf-btn"
                    disabled={downloadingId === String(slip.id)}
                    onClick={() => handleDownloadPdf(slip)}
                    whileTap={{ scale: 0.96 }}
                  >
                    <Icon style={{ width: 15, height: 15 }}>
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </Icon>
                    <span>{downloadingId === String(slip.id) ? "Generating…" : "Download PDF"}</span>
                  </motion.button>
                </div>
              </div>

              <div className="own-payslip-period">
                <span>
                  Pay period{" "}
                  <strong>
                    {displayDate(slip.period_start)} – {displayDate(slip.period_end)}
                  </strong>
                </span>
                <span>
                  Payout date <strong>{displayDate(slip.payout_date)}</strong>
                </span>
              </div>

              <div className="payroll-slip-summary own-payslip-metrics">
                <span>
                  Monthly base salary
                  <strong>{currency(slip.monthly_base_salary)}</strong>
                </span>
                <span>
                  Basic pay
                  <strong>{currency(slip.basic_pay)}</strong>
                </span>
                <span>
                  Gross pay
                  <strong>{currency(slip.gross_pay)}</strong>
                </span>
                <span>
                  Total deductions
                  <strong className="deduction-val">{currency(slip.total_deductions)}</strong>
                </span>
                <span className="net-highlight">
                  Net take-home pay
                  <strong>{currency(slip.net_pay)}</strong>
                </span>
              </div>

              <div className="own-payslip-detail-grid">
                <PayslipLines label="Earnings" items={slip.earnings} includeBasicPay={slip.basic_pay} />
                <PayslipLines label="Deductions" items={slip.deductions} />
              </div>
            </motion.article>
          ))}
        </motion.div>
      )}
    </section>
  );
}
