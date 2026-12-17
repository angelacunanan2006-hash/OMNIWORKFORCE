import { useCallback, useEffect, useState } from "react";
import { describeAuditAction, describeAuditDetails, describeOutcome } from "../../utils/security";
import "./security.css";
import { friendlyMessage } from "../../utils/loadFailure";

const PAGE_SIZE = 50;

function formatTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

// Admin Office only (the server enforces this too). Read-only: log rows cannot be edited or deleted.
export default function AuditLogView({ authHeader }) {
  const [rows, setRows] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [outcome, setOutcome] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState("");

  const load = useCallback(
    async (cursor) => {
      setLoading(true);
      setError("");
      try {
        const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
        if (outcome) query.set("outcome", outcome);
        if (cursor) query.set("before", String(cursor));
        const res = await fetch(`/api/audit-logs?${query}`, { headers: authHeader });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Could not load the audit log.");
        setRows((current) => (cursor ? [...current, ...data.logs] : data.logs));
        setNextCursor(data.logs.length === PAGE_SIZE ? data.nextCursor : null);
      } catch (err) {
        setError(friendlyMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [authHeader, outcome]
  );

  useEffect(() => {
    load(null);
  }, [load]);

  // Downloads the audit trail as a CSV for the chosen dates and result filter (the server caps it and says so).
  const downloadCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setError("");
    setExportNote("");
    try {
      const query = new URLSearchParams();
      if (fromDay) query.set("from", fromDay);
      if (toDay) query.set("to", toDay);
      if (outcome) query.set("outcome", outcome);
      const res = await fetch(`/api/audit-logs/export?${query}`, { headers: authHeader });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not download the audit log.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      const rows = res.headers?.get?.("X-Export-Rows");
      const cut = res.headers?.get?.("X-Export-Truncated") === "true";
      setExportNote(
        cut
          ? `Downloaded the newest ${rows} entries. There are more in that date range: choose a shorter range to get the rest.`
          : `Downloaded ${rows ?? ""} ${rows === "1" ? "entry" : "entries"}.`.replace("  ", " ")
      );
    } catch (err) {
      setError(friendlyMessage(err, "Could not download the audit log."));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="sec-audit">
      <div className="admin-page-heading">
        <div>
          <h1>Security audit log</h1>
          <p>Who signed in, and who viewed or changed people, payroll and payslip data. Entries cannot be edited or deleted.</p>
        </div>
        <label className="sec-filter">
          <span className="sec-small-label">Show</span>
          <select value={outcome} onChange={(event) => setOutcome(event.target.value)}>
            <option value="">Everything</option>
            <option value="failure">Failed attempts</option>
            <option value="denied">Blocked (no permission)</option>
            <option value="success">Successful</option>
          </select>
        </label>
      </div>

      <div className="sec-export">
        <label className="sec-filter">
          <span className="sec-small-label">From</span>
          <input type="date" value={fromDay} max={toDay || undefined} onChange={(event) => setFromDay(event.target.value)} />
        </label>
        <label className="sec-filter">
          <span className="sec-small-label">To</span>
          <input type="date" value={toDay} min={fromDay || undefined} onChange={(event) => setToDay(event.target.value)} />
        </label>
        <button type="button" className="sec-btn" onClick={downloadCsv} disabled={exporting}>
          {exporting ? "Preparing…" : "Download CSV"}
        </button>
        <span className="sec-muted">Up to 5,000 of the newest entries in the chosen dates (times are UTC). The download is itself recorded.</span>
      </div>

      {exportNote && <div className="admin-notice" role="status">{exportNote}</div>}
      {error && <div className="admin-notice admin-notice-error" role="alert">{error}</div>}

      <div className="sec-table-wrap">
        <table className="sec-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>Result</th>
              <th>From (IP)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{formatTime(row.created_at)}</td>
                <td>
                  <div>{row.actor_email || "Not signed in"}</div>
                  {row.actor_role && <div className="sec-muted">{row.actor_role}</div>}
                </td>
                <td>
                  <div>{describeAuditAction(row.action)}</div>
                  {describeAuditDetails(row.details, row.outcome) && (
                    <div className="sec-muted">{describeAuditDetails(row.details, row.outcome)}</div>
                  )}
                </td>
                <td>
                  <span className={`sec-pill sec-pill-${row.outcome}`}>{describeOutcome(row.outcome)}</span>
                </td>
                <td className="sec-mono">{row.ip || ""}</td>
              </tr>
            ))}
            {!loading && !rows.length && !error && (
              <tr>
                <td colSpan={5} className="sec-muted sec-empty">Nothing recorded yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="sec-btn-row">
        {loading && <span className="sec-muted">Loading…</span>}
        {!loading && nextCursor && (
          <button type="button" className="sec-btn" onClick={() => load(nextCursor)}>
            Load older entries
          </button>
        )}
        <button type="button" className="sec-btn" onClick={() => load(null)} disabled={loading}>
          Refresh
        </button>
      </div>
    </div>
  );
}
