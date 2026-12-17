import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  formatSecret,
  isCompleteTotp,
  normalizeTotpInput,
  recoveryCodesFileText,
} from "../../utils/security";
import "./security.css";
import { friendlyMessage } from "../../utils/loadFailure";

// Turn on two-step sign-in: start -> scan QR and confirm a code -> save recovery codes.
// Used both inside the sign-in screen (forced for privileged roles) and in the Security dialog.
// The secret and the recovery codes live only in this component's state, never in storage.
export default function MfaSetupFlow({ authHeader, account, forced = false, onDone, onCancel, onStepChange }) {
  const [step, setStep] = useState("intro"); // intro | scan | codes
  const [secret, setSecret] = useState("");
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [result, setResult] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const codeRef = useRef(null);

  useEffect(() => {
    onStepChange?.(step);
  }, [step, onStepChange]);

  useEffect(() => {
    if (step === "scan") codeRef.current?.focus();
  }, [step]);

  const call = async (path, body) => {
    const res = await fetch(`/api/users/me/mfa/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
    return data;
  };

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await call("setup");
      // The QR is drawn here in the browser. The secret is never sent to any other website.
      const image = await QRCode.toDataURL(data.otpauthUrl, { width: 208, margin: 1, errorCorrectionLevel: "M" });
      setSecret(data.secret);
      setQr(image);
      setStep("scan");
    } catch (err) {
      setError(friendlyMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (event) => {
    event.preventDefault();
    if (busy || !isCompleteTotp(code)) return;
    setBusy(true);
    setError("");
    try {
      const data = await call("enable", { code });
      setResult(data);
      setSecret("");
      setQr("");
      setStep("codes");
    } catch (err) {
      setError(friendlyMessage(err));
      setCode("");
      codeRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText(result.recoveryCodes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Could not copy. Use Download instead, or write the codes down.");
    }
  };

  const downloadCodes = () => {
    const blob = new Blob([recoveryCodesFileText(result.recoveryCodes, { account })], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "omniworkforce-recovery-codes.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (step === "codes" && result) {
    return (
      <div className="sec-flow">
        <p className="sec-lead">
          <strong>Two-step sign-in is on.</strong> Save these recovery codes now. You will not be able to see them
          again. Each code works once if you lose your phone.
        </p>
        <ul className="sec-codes" aria-label="Recovery codes">
          {result.recoveryCodes.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <div className="sec-btn-row">
          <button type="button" className="sec-btn" onClick={copyCodes}>
            {copied ? "Copied" : "Copy codes"}
          </button>
          <button type="button" className="sec-btn" onClick={downloadCodes}>
            Download .txt
          </button>
        </div>
        {error && <div role="alert" className="sec-alert">{error}</div>}
        <label className="sec-check">
          <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
          <span>I saved these codes somewhere safe.</span>
        </label>
        <button
          type="button"
          className="sec-btn sec-btn-primary"
          disabled={!saved}
          onClick={() => onDone?.({ token: result.token, user: result.user })}
        >
          {forced ? "Continue to workspace" : "Done"}
        </button>
      </div>
    );
  }

  if (step === "scan") {
    return (
      <form className="sec-flow" onSubmit={confirm}>
        <ol className="sec-steps">
          <li>
            Install an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy or
            1Password).
          </li>
          <li>Scan this picture with the app.</li>
        </ol>
        <div className="sec-qr-row">
          {qr && <img className="sec-qr" src={qr} width={208} height={208} alt="QR code for your authenticator app" />}
          <div className="sec-secret-box">
            <span className="sec-small-label">Cannot scan? Type this key into the app:</span>
            <code className="sec-secret" aria-label="Setup key">{formatSecret(secret)}</code>
          </div>
        </div>
        <ol className="sec-steps" start={3}>
          <li>Type the 6-digit code the app shows to finish.</li>
        </ol>
        <div className="notched-field sec-field">
          <label className="notched-label" htmlFor="mfaSetupCode">6-digit code</label>
          <input
            ref={codeRef}
            id="mfaSetupCode"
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
          <button type="submit" className="sec-btn sec-btn-primary" disabled={busy || !isCompleteTotp(code)}>
            {busy ? "Checking…" : "Turn on two-step sign-in"}
          </button>
          {onCancel && (
            <button type="button" className="sec-btn" onClick={onCancel} disabled={busy}>
              {forced ? "Cancel and sign out" : "Cancel"}
            </button>
          )}
        </div>
      </form>
    );
  }

  return (
    <div className="sec-flow">
      <p className="sec-lead">
        {forced
          ? "Your role handles payroll and staff records, so it needs a second step when you sign in. It takes about two minutes."
          : "After your password, you will also type a 6-digit code from an app on your phone. Even if someone learns your password, they cannot sign in without your phone."}
      </p>
      {error && <div role="alert" className="sec-alert">{error}</div>}
      <div className="sec-btn-row">
        <button type="button" className="sec-btn sec-btn-primary" onClick={start} disabled={busy}>
          {busy ? "Preparing…" : "Start set-up"}
        </button>
        {onCancel && (
          <button type="button" className="sec-btn" onClick={onCancel} disabled={busy}>
            {forced ? "Cancel and sign out" : "Cancel"}
          </button>
        )}
      </div>
    </div>
  );
}
