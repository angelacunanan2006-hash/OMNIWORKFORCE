import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  isCompleteRecoveryCode,
  isCompleteTotp,
  normalizeRecoveryInput,
  normalizeTotpInput,
} from "../../utils/security";
import "../security/security.css";

// Second step of signing in: a 6-digit code from the authenticator app, or one recovery code.
export default function MfaChallengeForm({ onSubmit, onCancel, error, busy }) {
  const [useRecovery, setUseRecovery] = useState(false);
  const [value, setValue] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [useRecovery]);

  const complete = useRecovery ? isCompleteRecoveryCode(value) : isCompleteTotp(value);

  const submit = async (event) => {
    event.preventDefault();
    if (!complete || busy) return;
    const ok = await onSubmit(useRecovery ? { recoveryCode: value } : { code: value });
    if (!ok) {
      setValue("");
      inputRef.current?.focus();
    }
  };

  return (
    <form className="login-split-form" onSubmit={submit} aria-label="Two-step verification">
      <p className="sec-lead">
        {useRecovery
          ? "Enter one of the recovery codes you saved when you turned on two-step sign-in. Each code works only once."
          : "Open your authenticator app and enter the 6-digit code for OmniWorkforce."}
      </p>

      <div className="notched-field">
        <label className="notched-label" htmlFor="mfaCodeInput">
          {useRecovery ? "Recovery code" : "6-digit code"}
        </label>
        <input
          ref={inputRef}
          id="mfaCodeInput"
          className="split-input sec-code-input"
          type="text"
          inputMode={useRecovery ? "text" : "numeric"}
          autoComplete="one-time-code"
          autoCapitalize={useRecovery ? "characters" : "off"}
          spellCheck={false}
          placeholder={useRecovery ? "XXXXX-XXXXX" : "123456"}
          value={value}
          onChange={(event) =>
            setValue(
              useRecovery
                ? normalizeRecoveryInput(event.target.value)
                : normalizeTotpInput(event.target.value)
            )
          }
          aria-describedby={error ? "mfaError" : undefined}
        />
      </div>

      {error && (
        <div id="mfaError" role="alert" className="sec-alert">
          {error}
        </div>
      )}

      <motion.button
        type="submit"
        className="login-submit-btn"
        disabled={!complete || busy}
        whileTap={complete && !busy ? { scale: 0.98 } : undefined}
      >
        {busy ? "Checking…" : "Verify and sign in"}
      </motion.button>

      <div className="sec-link-row">
        <button
          type="button"
          className="login-footer-link"
          onClick={() => {
            setUseRecovery((on) => !on);
            setValue("");
          }}
        >
          {useRecovery ? "Use my authenticator app instead" : "Lost your phone? Use a recovery code"}
        </button>
        <span className="login-footer-sep">·</span>
        <button type="button" className="login-footer-link muted" onClick={onCancel}>
          Back to sign in
        </button>
      </div>
    </form>
  );
}
