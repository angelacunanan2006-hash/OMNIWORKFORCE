import { useEffect, useState } from "react";
import { adminApiRequest } from "../../hooks/useAdminRows";
import { friendlyMessage } from "../../utils/loadFailure";

const COUNT_LABELS = {
  accounts: "sign-in accounts",
  applications: "job applications",
  payroll_records: "payroll records (identity numbers only)",
  payslips: "payslips (name only)",
  messenger_messages: "private chat messages",
  support_tickets: "support tickets",
  support_messages: "support messages",
  notifications: "notifications",
  ai_chats: "AI assistant chats",
  signed_in_devices: "signed-in devices (device and address)",
};

/**
 * Admin Office only: a copy of one person's data, or erasing what identifies them.
 * Erase is two steps: first it shows what will change and what is kept, then the email must be typed again.
 */
export default function PersonalDataPanel({ authHeader, showToast, initialEmail = "", onErased }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (initialEmail) setEmail(initialEmail);
  }, [initialEmail]);

  const reset = () => {
    setPreview(null);
    setConfirmEmail("");
    setResult(null);
    setError("");
  };

  const download = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await adminApiRequest("/privacy/export", authHeader, { method: "POST", body: JSON.stringify({ email: email.trim() }) });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "omniworkforce-personal-data.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast?.("Personal data file downloaded. Keep it private.");
    } catch (requestError) {
      setError(friendlyMessage(requestError, "Could not prepare the file."));
    } finally {
      setBusy(false);
    }
  };

  const askPreview = async () => {
    setBusy(true);
    reset();
    try {
      setPreview(await adminApiRequest("/privacy/erase", authHeader, { method: "POST", body: JSON.stringify({ email: email.trim() }) }));
    } catch (requestError) {
      setError(friendlyMessage(requestError, "Could not check that person."));
    } finally {
      setBusy(false);
    }
  };

  const eraseNow = async () => {
    setBusy(true);
    setError("");
    try {
      const done = await adminApiRequest("/privacy/erase", authHeader, {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), confirm: true, confirmEmail: confirmEmail.trim() }),
      });
      setPreview(null);
      setConfirmEmail("");
      setResult(done);
      showToast?.("Personal data erased.");
      onErased?.();
    } catch (requestError) {
      setError(friendlyMessage(requestError, "Could not erase."));
    } finally {
      setBusy(false);
    }
  };

  const typedMatches = confirmEmail.trim().toLowerCase() === email.trim().toLowerCase() && email.trim() !== "";

  return (
    <details className="dash-card admin-privacy-card">
      <summary><strong>Personal data requests</strong> · copy or erase one person's data</summary>
      <p className="admin-privacy-help">
        Use this when someone asks what the system holds about them, or asks to be erased. Both are recorded in the audit log (counts only, never their data).
      </p>
      <div className="admin-privacy-row">
        <label>
          Person's email
          <input type="email" value={email} onChange={(event) => { setEmail(event.target.value); reset(); }} placeholder="name@example.com" />
        </label>
        <button type="button" className="admin-secondary-btn" disabled={busy || !email.trim()} onClick={download}>Download their data</button>
        <button type="button" className="admin-secondary-btn" disabled={busy || !email.trim()} onClick={askPreview}>Check what an erase would do</button>
      </div>

      {preview && (
        <div className="admin-privacy-preview" role="region" aria-label="What erasing would change">
          <p><strong>Erasing will blank the identity in:</strong></p>
          <ul>
            {Object.entries(preview.counts).filter(([, n]) => n > 0).map(([key, n]) => (
              <li key={key}>{n} {COUNT_LABELS[key] || key}</li>
            ))}
          </ul>
          <p><strong>These are kept:</strong></p>
          <ul>{preview.kept.map((line) => <li key={line}>{line}</li>)}</ul>
          <p>The person's sign-in is locked for good. This cannot be undone.</p>
          <label>
            Type their email again to confirm
            <input type="email" value={confirmEmail} onChange={(event) => setConfirmEmail(event.target.value)} />
          </label>
          <div className="admin-form-actions">
            <button type="button" className="btn-primary btn-small" disabled={busy || !typedMatches} onClick={eraseNow}>Erase now</button>
            <button type="button" className="admin-secondary-btn" onClick={reset}>Cancel</button>
          </div>
        </div>
      )}

      {result && (
        <div className="admin-notice" role="status">
          Erased. {Object.entries(result.counts).filter(([, n]) => n > 0).map(([key, n]) => `${n} ${COUNT_LABELS[key] || key}`).join(", ")}.
        </div>
      )}
      {error && <div className="admin-inline-error" role="alert">{error}</div>}
    </details>
  );
}
