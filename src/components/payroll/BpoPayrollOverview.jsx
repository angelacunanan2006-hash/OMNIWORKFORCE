import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useAdminRows } from "../../hooks/useAdminRows";
import ListLimitNote from "../shared/ListLimitNote";
import { downloadPayslipPdf } from "../../utils/downloadPayslipPdf";
import Icon from "../shared/Icon";
import HumanAvatar from "../shared/HumanAvatar";
import StatusPill from "../shared/StatusPill";
import {
  AnimatedBarFill,
  AnimatedNumber,
  EASE_OUT,
  SPRING_SNAPPY,
  staggerContainer,
  staggerItem,
} from "../shared/MotionPrimitives";
import "../admin/AdminPortal.css";
import "./BpoPayrollOverview.css";

const BPO_COMPANY_PROFILE = {
  legalName: "OmniWorkforce BPO Solutions Inc.",
  industry: "IT-BPM / Contact Center & Managed Workforce Operations",
  tin: "009-842-615-000",
  secReg: "CS202108419",
  dolePermit: "DOLE-NCR-BPO-2026-041",
  sites: "BGC Taguig · Makati · Ortigas · Cebu IT Park",
  payCycle: "Semi-Monthly (1st–15th & 16th–End)",
  currentCutoff: "Apr 01 – Apr 15, 2026 (Payout: Apr 20)",
  statutoryRules: "10% Night Diff · SSS · PhilHealth · Pag-IBIG · BIR 1601-C",
};

const DEPT_TABS = [
  { id: "all", label: "All Staff" },
  { id: "Employee", label: "BPO Employees" },
  { id: "Recruitment", label: "Recruitment" },
  { id: "HR", label: "HR" },
  { id: "PayrollAdmin", label: "Payroll & Admin" },
];

function peso(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "₱0.00";
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
  }).format(num);
}

function parseMonthly(record) {
  const direct = Number(record.monthly_basic);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const cleaned = String(record.base_salary || "").replace(/[^\d.]/g, "");
  return Number(cleaned) || 0;
}

function computeCutoffBreakdown(record) {
  const monthly = parseMonthly(record);
  const basicCutoff = monthly / 2;
  const nightDiff = Number(record.night_diff) || 0;
  const allowances = Number(record.allowances) || 0;
  const bonuses = Number(record.bonuses) || 0;
  const gross = basicCutoff + nightDiff + allowances + bonuses;

  const sss = Number(record.sss_deduction) || 0;
  const philhealth = Number(record.philhealth_deduction) || 0;
  const pagibig = Number(record.pagibig_deduction) || 0;
  const tax = Number(record.tax_withholding) || 0;
  const totalDeductions = sss + philhealth + pagibig + tax;
  const net = gross - totalDeductions;

  return {
    monthly,
    basicCutoff,
    nightDiff,
    allowances,
    bonuses,
    gross,
    sss,
    philhealth,
    pagibig,
    tax,
    totalDeductions,
    net,
  };
}

function getRoleGroup(record) {
  if (record.role_group) return record.role_group;
  const dept = String(record.department || record.position || "");
  if (/hr|people/i.test(dept)) return "HR";
  if (/recruit|talent|sourc/i.test(dept)) return "Recruitment";
  if (/payroll|finance/i.test(dept)) return "Payroll";
  if (/admin/i.test(dept)) return "Admin";
  return "Employee";
}

function getDeptTagClass(roleGroup) {
  if (roleGroup === "HR") return "dept-tag hr";
  if (roleGroup === "Recruitment") return "dept-tag recruitment";
  if (roleGroup === "Payroll") return "dept-tag payroll";
  if (roleGroup === "Admin") return "dept-tag admin";
  return "dept-tag employee";
}

function getInitials(name = "") {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

export default function BpoPayrollOverview({ authHeader, showToast }) {
  const { rows: payroll, loading, error, total: payrollTotal, loadMore: loadMorePayroll, loadingMore: loadingMorePayroll } = useAdminRows("/payroll", authHeader);
  const [deptFilter, setDeptFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedRecord, setSelectedRecord] = useState(null);

  useEffect(() => {
    if (!selectedRecord) return undefined;
    const handleKey = (event) => {
      if (event.key === "Escape") setSelectedRecord(null);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [selectedRecord]);

  const enriched = useMemo(
    () =>
      payroll.map((record) => ({
        ...record,
        _roleGroup: getRoleGroup(record),
        _calc: computeCutoffBreakdown(record),
      })),
    [payroll]
  );

  const summary = useMemo(() => {
    let totalGross = 0;
    let totalDeductions = 0;
    let totalNet = 0;
    let autoSynced = 0;
    const byDept = {
      Employee: { label: "BPO Employees", subtitle: "Voice, Chat & Tech Ops", count: 0, net: 0 },
      Recruitment: { label: "Recruitment", subtitle: "Talent Acquisition & Sourcing", count: 0, net: 0 },
      HR: { label: "HR & People Ops", subtitle: "Compliance & Benefits", count: 0, net: 0 },
      PayrollAdmin: { label: "Payroll & Admin", subtitle: "Finance & Site Operations", count: 0, net: 0 },
    };

    for (const item of enriched) {
      totalGross += item._calc.gross;
      totalDeductions += item._calc.totalDeductions;
      totalNet += item._calc.net;
      if (/auto.?synced/i.test(item.status || "")) autoSynced += 1;

      const bucket =
        item._roleGroup === "Payroll" || item._roleGroup === "Admin"
          ? "PayrollAdmin"
          : byDept[item._roleGroup]
            ? item._roleGroup
            : "Employee";
      byDept[bucket].count += 1;
      byDept[bucket].net += item._calc.net;
    }

    return {
      totalCount: enriched.length,
      autoSynced,
      requiresReview: enriched.length - autoSynced,
      syncPct: enriched.length ? Math.round((autoSynced / enriched.length) * 100) : 0,
      totalGross,
      totalDeductions,
      totalNet,
      byDept,
    };
  }, [enriched]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter((item) => {
      if (deptFilter !== "all") {
        if (deptFilter === "PayrollAdmin") {
          if (item._roleGroup !== "Payroll" && item._roleGroup !== "Admin") return false;
        } else if (item._roleGroup !== deptFilter) {
          return false;
        }
      }
      if (!q) return true;
      const hay = [
        item.employee_code,
        item.applicant_name,
        item.position,
        item.department,
        item._roleGroup,
        item.account_campaign,
        item.site_location,
        item.shift_schedule,
        item.status,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [enriched, deptFilter, search]);

  const handleDownloadSlip = (record) => {
    const calc = record._calc;
    const earnings = [];
    if (calc.nightDiff > 0) earnings.push({ label: "Night Differential (10% NSD)", amount: calc.nightDiff });
    if (calc.allowances > 0) earnings.push({ label: "De Minimis BPO Allowances", amount: calc.allowances });
    if (calc.bonuses > 0) earnings.push({ label: "Performance / KPI Bonus", amount: calc.bonuses });

    const deductions = [
      { label: "SSS Contribution", amount: calc.sss },
      { label: "PhilHealth", amount: calc.philhealth },
      { label: "Pag-IBIG Fund", amount: calc.pagibig },
      { label: "BIR Withholding Tax", amount: calc.tax },
    ].filter((d) => d.amount > 0);

    try {
      downloadPayslipPdf({
        employee_code: record.employee_code,
        employee_name: record.applicant_name || "Staff Member",
        position: `${record.position || ""} · ${record.department || ""}`.replace(/^\s*·\s*|\s*·\s*$/g, ""),
        period_start: "2026-04-01",
        period_end: "2026-04-15",
        payout_date: "2026-04-20",
        status: record.status || "Auto-Synced",
        monthly_base_salary: calc.monthly,
        basic_pay: calc.basicCutoff,
        earnings,
        deductions,
        gross_pay: calc.gross,
        total_deductions: calc.totalDeductions,
        net_pay: calc.net,
      });
      showToast?.(`Payslip PDF downloaded for ${record.applicant_name || record.employee_code}.`);
    } catch {
      showToast?.("Could not generate the payslip PDF.");
    }
  };

  return (
    <section className="admin-page bpo-payroll-page">
      <div className="admin-page-heading">
        <div>
          <h1>Payroll Staff Portal &amp; BPO Company Overview</h1>
          <p>
            Complete BPO company payroll ledger covering Operations Employees, Recruitment, HR, Payroll, and Admin staff.
          </p>
        </div>
        <div className="dashboard-header-summary">
          <span>
            Cutoff: <strong>Apr 01–15, 2026</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong>{summary.totalCount}</strong> active personnel
          </span>
        </div>
      </div>

      {/* BPO Company Entity & Statutory Compliance Profile */}
      <motion.section
        className="dash-card bpo-company-banner"
        aria-label="BPO company payroll entity details"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: EASE_OUT }}
      >
        <div className="bpo-company-top">
          <div className="bpo-company-brand">
            <span className="bpo-company-emblem" aria-hidden="true">
              <Icon style={{ width: 20, height: 20 }}>
                <path d="M3 21h18" />
                <path d="M5 21V7l8-4v18" />
                <path d="M19 21V11l-6-4" />
                <path d="M9 9v.01M9 12v.01M9 15v.01M9 18v.01" />
              </Icon>
            </span>
            <div>
              <h2>{BPO_COMPANY_PROFILE.legalName}</h2>
              <p>{BPO_COMPANY_PROFILE.industry}</p>
            </div>
          </div>
          <span className="bpo-cutoff-tag">{BPO_COMPANY_PROFILE.currentCutoff}</span>
        </div>

        <dl className="bpo-company-meta-grid">
          <div>
            <dt>Corporate TIN</dt>
            <dd className="mono">{BPO_COMPANY_PROFILE.tin}</dd>
          </div>
          <div>
            <dt>SEC &amp; DOLE Registration</dt>
            <dd className="mono">
              {BPO_COMPANY_PROFILE.secReg} · {BPO_COMPANY_PROFILE.dolePermit}
            </dd>
          </div>
          <div>
            <dt>Active BPO Hubs</dt>
            <dd>{BPO_COMPANY_PROFILE.sites}</dd>
          </div>
          <div>
            <dt>Pay Cycle &amp; Statutory Rules</dt>
            <dd>{BPO_COMPANY_PROFILE.statutoryRules}</dd>
          </div>
        </dl>
      </motion.section>

      {/* Top 4 KPI Cards */}
      <motion.div
        className="bpo-kpi-grid"
        variants={staggerContainer}
        initial="hidden"
        animate="show"
      >
        <motion.div className="metric-card bpo-kpi-card" variants={staggerItem} whileHover={{ y: -2 }} transition={SPRING_SNAPPY}>
          <div className="metric-card-top">
            <span className="metric-card-label">Total BPO Payroll Roster</span>
            <span className="metric-icon-tile blue" aria-hidden="true">
              <Icon style={{ width: 17, height: 17 }}>
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </Icon>
            </span>
          </div>
          <div className="metric-value admin-metric-blue">
            {loading ? "—" : <AnimatedNumber value={summary.totalCount} />}
          </div>
          <div className="metric-subtext">
            {loading ? "Loading roster…" : `${summary.autoSynced} auto-synced · ${summary.requiresReview} pending review`}
          </div>
          <div className="metric-bar-track">
            <AnimatedBarFill className="metric-bar-fill blue" percent={summary.syncPct} delay={0.08} />
          </div>
        </motion.div>

        <motion.div className="metric-card bpo-kpi-card" variants={staggerItem} whileHover={{ y: -2 }} transition={SPRING_SNAPPY}>
          <div className="metric-card-top">
            <span className="metric-card-label">Cutoff Gross Payroll</span>
            <span className="metric-icon-tile indigo" aria-hidden="true">
              <Icon style={{ width: 17, height: 17 }}>
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <line x1="2" y1="10" x2="22" y2="10" />
              </Icon>
            </span>
          </div>
          <div className="bpo-money-value">{loading ? "—" : peso(summary.totalGross)}</div>
          <div className="metric-subtext">Basic + 10% Night Diff + De Minimis + Bonuses</div>
        </motion.div>

        <motion.div className="metric-card bpo-kpi-card" variants={staggerItem} whileHover={{ y: -2 }} transition={SPRING_SNAPPY}>
          <div className="metric-card-top">
            <span className="metric-card-label">Statutory &amp; BIR Tax</span>
            <span className="metric-icon-tile amber" aria-hidden="true">
              <Icon style={{ width: 17, height: 17 }}>
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </Icon>
            </span>
          </div>
          <div className="bpo-money-value ded">{loading ? "—" : peso(summary.totalDeductions)}</div>
          <div className="metric-subtext">SSS, PhilHealth, Pag-IBIG &amp; Withholding Tax</div>
        </motion.div>

        <motion.div className="metric-card bpo-kpi-card" variants={staggerItem} whileHover={{ y: -2 }} transition={SPRING_SNAPPY}>
          <div className="metric-card-top">
            <span className="metric-card-label">Net Cutoff Disbursement</span>
            <span className="metric-icon-tile emerald" aria-hidden="true">
              <Icon style={{ width: 17, height: 17 }}>
                <polyline points="20 6 9 17 4 12" />
              </Icon>
            </span>
          </div>
          <div className="bpo-money-value net">{loading ? "—" : peso(summary.totalNet)}</div>
          <div className="metric-subtext">Ready for BDO / BPI / UnionBank payroll credit</div>
        </motion.div>
      </motion.div>

      {/* Department Coverage Cards (Employees, Recruitment, HR, Payroll & Admin) */}
      <div className="bpo-dept-breakdown-grid">
        {Object.entries(summary.byDept).map(([key, bucket]) => {
          const isActive = deptFilter === key;
          return (
            <motion.button
              key={key}
              type="button"
              className={`dash-card bpo-dept-card ${isActive ? "active" : ""}`}
              onClick={() => setDeptFilter((prev) => (prev === key ? "all" : key))}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.99 }}
              transition={SPRING_SNAPPY}
            >
              <div className="bpo-dept-card-head">
                <strong>{bucket.label}</strong>
                <span className="bpo-dept-count">{bucket.count} staff</span>
              </div>
              <small>{bucket.subtitle}</small>
              <div className="bpo-dept-net">{loading ? "—" : peso(bucket.net)} net / cutoff</div>
            </motion.button>
          );
        })}
      </div>

      {/* Main Payroll Roster Table */}
      <section className="dash-card admin-dashboard-card">
        <div className="table-toolbar">
          <div>
            <h2>BPO Organization Payroll Roster</h2>
            <span className="admin-section-sub">
              Showing {filteredRecords.length} of {summary.totalCount} staff · Click any row for full BPO breakdown &amp; PDF payslip
            </span>
          </div>

          <div className="table-toolbar-controls">
            <div className="stage-filter-tabs" role="tablist" aria-label="Filter payroll by department">
              {DEPT_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={deptFilter === tab.id}
                  className={`stage-filter-tab ${deptFilter === tab.id ? "active" : ""}`}
                  onClick={() => setDeptFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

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
                placeholder="Search ID, staff, account, site…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search payroll records"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="admin-notice admin-notice-error" role="alert">
            {error}
          </div>
        )}
        <ListLimitNote shown={payroll.length} total={payrollTotal} noun="payroll records" onLoadMore={loadMorePayroll} loading={loadingMorePayroll} />

        {loading ? (
          <div className="admin-notice">Loading BPO payroll roster…</div>
        ) : !error && filteredRecords.length === 0 ? (
          <div className="admin-notice">No payroll records match your current department filter or search.</div>
        ) : (
          <div className="table-responsive">
            <table className="bpo-payroll-table">
              <thead>
                <tr>
                  <th>Employee ID</th>
                  <th>Employee &amp; Account</th>
                  <th>Department</th>
                  <th>Shift &amp; BPO Site</th>
                  <th className="col-right">Monthly Base</th>
                  <th className="col-right">Cutoff Net</th>
                  <th className="col-right">Cutoff Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.map((record) => {
                  const isSynced = /auto.?synced/i.test(record.status || "");
                  return (
                    <tr
                      key={record.id}
                      className="candidate-row-clickable"
                      tabIndex={0}
                      role="button"
                      aria-label={`Inspect BPO payroll details for ${record.applicant_name || record.employee_code}`}
                      onClick={() => setSelectedRecord(record)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedRecord(record);
                        }
                      }}
                    >
                      <td>
                        <span className="admin-count-link">{record.employee_code || "—"}</span>
                      </td>
                      <td>
                        <div className="candidate-cell">
                          <span className="candidate-avatar" aria-hidden="true">
                            <HumanAvatar name={record.applicant_name || record.employee_code} />
                          </span>
                          <div className="candidate-name-col">
                            <strong>{record.applicant_name || "Staff Member"}</strong>
                            <small>
                              {record.position || "—"} · {record.account_campaign || "General Ops"}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={getDeptTagClass(record._roleGroup)}>
                          {record.department || record._roleGroup}
                        </span>
                      </td>
                      <td>
                        <div className="bpo-shift-cell">
                          <strong>{record.site_location || "BGC Taguig Hub"}</strong>
                          <small>{record.shift_schedule || "Day Shift (8AM–5PM)"}</small>
                        </div>
                      </td>
                      <td className="col-right mono-cell">{peso(record._calc.monthly)}</td>
                      <td className="col-right mono-cell net-cell">{peso(record._calc.net)}</td>
                      <td className="col-right">
                        <div className="candidate-stage-action-cell">
                          <StatusPill type={isSynced ? "verified" : "pending"}>
                            {record.status || "Needs Review"}
                          </StatusPill>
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

      {/* Detailed BPO Payroll & Statutory Breakdown Modal */}
      <AnimatePresence>
        {selectedRecord && (
          <motion.div
            className="candidate-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bpo-payroll-modal-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            onClick={() => setSelectedRecord(null)}
          >
            <motion.div
              className="candidate-modal-card bpo-payroll-modal-card"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.97 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="candidate-modal-header">
                <div className="candidate-modal-identity">
                  <span className="candidate-modal-avatar" aria-hidden="true">
                    <HumanAvatar name={selectedRecord.applicant_name || selectedRecord.employee_code} />
                  </span>
                  <div className="candidate-modal-title-wrap">
                    <div className="candidate-modal-id-row">
                      <h2 id="bpo-payroll-modal-title">
                        {selectedRecord.applicant_name || "Staff Member"}
                      </h2>
                      <span className="candidate-modal-id">{selectedRecord.employee_code}</span>
                    </div>
                    <p className="candidate-modal-role">
                      {selectedRecord.position} · {selectedRecord.department}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="candidate-modal-close"
                  onClick={() => setSelectedRecord(null)}
                  aria-label="Close payroll record details"
                >
                  <Icon style={{ width: 17, height: 17 }}>
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </Icon>
                </button>
              </header>

              <div className="candidate-modal-body">
                <section className="candidate-detail-section">
                  <h3>BPO Assignment &amp; Disbursement</h3>
                  <dl className="candidate-meta-grid">
                    <div>
                      <dt>BPO Account / Unit</dt>
                      <dd>{selectedRecord.account_campaign || "General Operations"}</dd>
                    </div>
                    <div>
                      <dt>Site Location</dt>
                      <dd>{selectedRecord.site_location || "BGC Taguig Hub"}</dd>
                    </div>
                    <div>
                      <dt>Shift Schedule</dt>
                      <dd>{selectedRecord.shift_schedule || "Day Shift"}</dd>
                    </div>
                    <div>
                      <dt>Bank Disbursement</dt>
                      <dd>{selectedRecord.bank_account || "BDO Payroll"}</dd>
                    </div>
                  </dl>
                </section>

                <section className="candidate-detail-section">
                  <h3>Semi-Monthly Cutoff Computation (Apr 01 – Apr 15, 2026)</h3>
                  <div className="bpo-breakdown-two-col">
                    <div className="bpo-breakdown-box">
                      <h4>Earnings</h4>
                      <ul>
                        <li>
                          <span>Basic Pay (Semi-Monthly)</span>
                          <strong>{peso(selectedRecord._calc.basicCutoff)}</strong>
                        </li>
                        <li>
                          <span>Night Differential (10% NSD)</span>
                          <strong>{peso(selectedRecord._calc.nightDiff)}</strong>
                        </li>
                        <li>
                          <span>De Minimis BPO Allowances</span>
                          <strong>{peso(selectedRecord._calc.allowances)}</strong>
                        </li>
                        <li>
                          <span>KPI / Referral Bonus</span>
                          <strong>{peso(selectedRecord._calc.bonuses)}</strong>
                        </li>
                        <li className="bpo-breakdown-total">
                          <span>Gross Cutoff Pay</span>
                          <strong>{peso(selectedRecord._calc.gross)}</strong>
                        </li>
                      </ul>
                    </div>

                    <div className="bpo-breakdown-box">
                      <h4>Statutory &amp; Tax Deductions</h4>
                      <ul>
                        <li>
                          <span>SSS Contribution</span>
                          <strong>{peso(selectedRecord._calc.sss)}</strong>
                        </li>
                        <li>
                          <span>PhilHealth</span>
                          <strong>{peso(selectedRecord._calc.philhealth)}</strong>
                        </li>
                        <li>
                          <span>Pag-IBIG Fund</span>
                          <strong>{peso(selectedRecord._calc.pagibig)}</strong>
                        </li>
                        <li>
                          <span>BIR Withholding Tax</span>
                          <strong>{peso(selectedRecord._calc.tax)}</strong>
                        </li>
                        <li className="bpo-breakdown-total ded">
                          <span>Total Deductions</span>
                          <strong>{peso(selectedRecord._calc.totalDeductions)}</strong>
                        </li>
                      </ul>
                    </div>
                  </div>

                  <div className="bpo-net-strip">
                    <span>Net Take-Home Pay (This Cutoff)</span>
                    <strong>{peso(selectedRecord._calc.net)}</strong>
                  </div>
                </section>

                <section className="candidate-detail-section">
                  <h3>Government Statutory IDs</h3>
                  <dl className="candidate-meta-grid bpo-gov-ids-grid">
                    <div>
                      <dt>BIR TIN</dt>
                      <dd className="mono">{selectedRecord.tin_number || "Pending Filing"}</dd>
                    </div>
                    <div>
                      <dt>SSS Number</dt>
                      <dd className="mono">{selectedRecord.sss_number || "Pending Filing"}</dd>
                    </div>
                    <div>
                      <dt>PhilHealth</dt>
                      <dd className="mono">{selectedRecord.philhealth_number || "Pending Filing"}</dd>
                    </div>
                    <div>
                      <dt>Pag-IBIG MID</dt>
                      <dd className="mono">{selectedRecord.pagibig_number || "Pending Filing"}</dd>
                    </div>
                  </dl>
                </section>
              </div>

              <footer className="candidate-modal-footer">
                <motion.button
                  type="button"
                  className="btn-primary btn-small candidate-mailto-btn"
                  onClick={() => handleDownloadSlip(selectedRecord)}
                  whileTap={{ scale: 0.96 }}
                >
                  <Icon style={{ width: 14, height: 14 }}>
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </Icon>
                  <span>Download Official PDF Payslip</span>
                </motion.button>
                <button
                  type="button"
                  className="admin-secondary-btn"
                  onClick={() => setSelectedRecord(null)}
                >
                  Close
                </button>
              </footer>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
