import { useCallback, useEffect, useRef, useState } from "react";
import MfaSetupFlow from "./MfaSetupFlow";
import { isCompleteTotp, normalizeTotpInput } from "../../utils/security";
import "./security.css";
import { friendlyMessage } from "../../utils/loadFailure";

function formatWhen(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// "Where you are signed in": this person's own sign-ins, newest first, each with a short device label. Another
// device can be signed out on its own; this one is ended with Log out or "Sign out of all devices".
function SignedInDevices({ authHeader, showToast }) {
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState("");
  const [endingId, setEndingId] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/users/me/sessions", { headers: authHeader });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not load where you are signed in.");
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch (err) {
      setError(friendlyMessage(err, "Could not load where you are signed in."));
    }
  }, [authHeader]);

  useEffect(() => {
    load();
  }, [load]);

  const endOne = async (id) => {
    if (endingId) return;
    setEndingId(id);
    setError("");
    try {
      const res = await fetch(`/api/users/me/sessions/${encodeURIComponent(id)}`, { method: "DELETE", headers: authHeader });
      const data = await res.json().catch(() => ({}));
      // "Not found" means it had already ended: the list simply refreshes.
      if (!res.ok && res.status !== 404) throw new Error(data.error || "Could not sign that device out.");
      showToast?.("That device is signed out.");
      await load();
    } catch (err) {
      setError(friendlyMessage(err, "Could not sign that device out."));
    } finally {
      setEndingId("");
    }
  };

  const hasCurrent = sessions?.some((item) => item.current);

  return (
    <div className="sec-flow sec-devices">
      <h3 className="sec-subhead">Where you are signed in</h3>
      {error && <div role="alert" className="sec-alert">{error}</div>}
      {sessions === null && !error && <p className="sec-muted">Loading…</p>}
      {sessions && sessions.length > 0 && (
        <ul className="sec-device-list">
          {sessions.map((item) => (
            <li key={item.id} className="sec-device">
              <div>
                <strong>{item.device}</strong>
                {item.current && <span className="sec-pill sec-pill-success">This device</span>}
                <div className="sec-muted">
                  Signed in {formatWhen(item.signedInAt)}
                  {item.ip ? ` · address ${item.ip}` : ""}
                </div>
              </div>
              {!item.current && (
                <button type="button" className="sec-btn" onClick={() => endOne(item.id)} disabled={Boolean(endingId)}>
                  {endingId === item.id ? "Signing out…" : "Sign out this device"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions && !hasCurrent && !error && (
        <p className="sec-muted">
          This sign-in started before this list existed, so it is not shown. It will appear the next time you sign in.
        </p>
      )}
    </div>
  );
}

// "My security" dialog: shows whether two-step sign-in is on, lets the person turn it on,
// and (only where the role does not require it) turn it off again.
export default function SecurityModal({ authHeader, account, onClose, showToast, onSignedOutEverywhere }) {
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [setting, setSetting] = useState(false);
  const [step, setStep] = useState("intro");
  const [disabling, setDisabling] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [endingAll, setEndingAll] = useState(false);
  const [endError, setEndError] = useState("");
  const dialogRef = useRef(null);

  // The recovery codes appear once. While they are on screen the dialog must not close by accident.
  const locked = setting && step === "codes";

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const res = await fetch("/api/users/me/mfa", { headers: authHeader });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not load your security settings.");
      setStatus(data);
    } catch (err) {
      setLoadError(friendlyMessage(err));
    }
  }, [authHeader]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event) => {
      if (event.key === "Escape" && !locked) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked, onClose]);

  const turnOff = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/users/me/mfa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader },
        body: JSON.stringify({ password, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not turn off two-step sign-in.");
      setDisabling(false);
      setPassword("");
      setCode("");
      showToast?.("Two-step sign-in is now off.");
      await load();
    } catch (err) {
      setError(friendlyMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const signOutEverywhere = async () => {
    if (endingAll) return;
    setEndingAll(true);
    setEndError("");
    try {
      const res = await fetch("/api/users/me/sign-out-everywhere", { method: "POST", headers: authHeader });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not sign you out of your other devices.");
      showToast?.("You are signed out on every device. Please sign in again.");
      onSignedOutEverywhere?.();
    } catch (err) {
      setEndError(friendlyMessage(err, "Could not sign you out of your other devices."));
      setEndingAll(false);
    }
  };

  return (
    <div className="sec-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !locked && onClose()}>
      <div
        className="sec-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="secModalTitle"
        tabIndex={-1}
        ref={dialogRef}
      >
        <header className="sec-modal-head">
          <h2 id="secModalTitle">My security</h2>
          {!locked && (
            <button type="button" className="sec-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          )}
        </header>

        {loadError && <div role="alert" className="sec-alert">{loadError}</div>}
        {!status && !loadError && <p className="sec-lead">Loading…</p>}

        {status && setting && (
          <MfaSetupFlow
            authHeader={authHeader}
            account={account}
            onStepChange={setStep}
            onCancel={() => setSetting(false)}
            onDone={async () => {
              setSetting(false);
              showToast?.("Two-step sign-in is now on.");
              await load();
            }}
          />
        )}

        {status && !setting && (
          <section className="sec-flow">
            <div className={`sec-badge ${status.enabled ? "on" : "off"}`}>
              {status.enabled ? "Two-step sign-in: ON" : "Two-step sign-in: OFF"}
            </div>

            {!status.available && (
              <div role="alert" className="sec-alert">
                The server is not fully set up for two-step sign-in yet, so it cannot be turned on. Ask the
                administrator to finish the server settings.
              </div>
            )}

            {status.enabled ? (
              <>
                <p className="sec-lead">
                  Recovery codes left: <strong>{status.recoveryCodesRemaining}</strong>.
                  {status.recoveryCodesRemaining <= 2 && " Running low: ask Admin Office to reset your two-step sign-in so you get new codes."}
                </p>
                {status.required ? (
                  <p className="sec-lead">
                    Your role requires this, so it cannot be turned off. If you lose your phone, use a recovery
                    code, or ask Admin Office to reset it.
                  </p>
                ) : disabling ? (
                  <form onSubmit={turnOff} className="sec-flow">
                    <div className="notched-field sec-field">
                      <label className="notched-label" htmlFor="secPass">Your password</label>
                      <input
                        id="secPass"
                        className="split-input"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                      />
                    </div>
                    <div className="notched-field sec-field">
                      <label className="notched-label" htmlFor="secCode">6-digit code</label>
                      <input
                        id="secCode"
                        className="split-input sec-code-input"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="123456"
                        value={code}
                        onChange={(event) => setCode(normalizeTotpInput(event.target.value))}
                      />
                    </div>
                    {error && <div role="alert" className="sec-alert">{error}</div>}
                    <div className="sec-btn-row">
                      <button
                        type="submit"
                        className="sec-btn sec-btn-danger"
                        disabled={busy || !password || !isCompleteTotp(code)}
                      >
                        {busy ? "Checking…" : "Turn off"}
                      </button>
                      <button type="button" className="sec-btn" onClick={() => { setDisabling(false); setError(""); }}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="sec-btn-row">
                    <button type="button" className="sec-btn" onClick={() => setDisabling(true)}>
                      Turn off two-step sign-in
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="sec-lead">
                  {status.required
                    ? "Your role requires two-step sign-in. Turn it on now."
                    : "Add a second step to protect your account. Strongly recommended."}
                </p>
                <div className="sec-btn-row">
                  <button
                    type="button"
                    className="sec-btn sec-btn-primary"
                    disabled={!status.available}
                    onClick={() => setSetting(true)}
                  >
                    Set up two-step sign-in
                  </button>
                </div>
              </>
            )}
            <SignedInDevices authHeader={authHeader} showToast={showToast} />
            <div className="sec-flow sec-everywhere">
              <p className="sec-lead">
                Lost a phone or used a shared computer? You can end every sign-in of your account on all devices,
                this one included.
              </p>
              {endError && <div role="alert" className="sec-alert">{endError}</div>}
              {confirmingEnd ? (
                <div className="sec-btn-row">
                  <button type="button" className="sec-btn sec-btn-danger" onClick={signOutEverywhere} disabled={endingAll}>
                    {endingAll ? "Signing out…" : "Yes, sign out everywhere"}
                  </button>
                  <button type="button" className="sec-btn" onClick={() => setConfirmingEnd(false)} disabled={endingAll}>
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="sec-btn-row">
                  <button type="button" className="sec-btn" onClick={() => setConfirmingEnd(true)}>
                    Sign out of all devices
                  </button>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
