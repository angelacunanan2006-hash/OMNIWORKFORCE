import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import PasswordRecoveryView from "./PasswordRecoveryView";
import TurnstileWidget from "./TurnstileWidget";
import MfaChallengeForm from "./MfaChallengeForm";
import MfaSetupFlow from "../security/MfaSetupFlow";
import LoginSkyline, { lightLevel } from "./LoginSkyline";
import { EASE_OUT, SPRING_SNAPPY, staggerContainer, staggerItem } from "../shared/MotionPrimitives";

// Demo quick-fill accounts exist ONLY in development builds, or when a build
// explicitly sets VITE_SHOW_DEMO_ACCOUNTS=true. In a normal production build the
// minifier removes this whole list, so these emails and the demo password never
// appear in the page source, the JS bundle, or the browser's DevTools.
const SHOW_DEMO_ACCOUNTS =
  import.meta.env.DEV || import.meta.env.VITE_SHOW_DEMO_ACCOUNTS === "true";

const SAVED_ACCOUNTS = SHOW_DEMO_ACCOUNTS
  ? [
      { short: "Admin", role: "Admin Office", email: "admin@omniworkforce.ph", password: "test" },
      { short: "HR", role: "Recruiters & HR", email: "hr@omniworkforce.ph", password: "test" },
      { short: "Recruitment", role: "Recruitment", email: "recruitment@omniworkforce.ph", password: "test" },
      { short: "Payroll", role: "Payroll Officers", email: "payroll@omniworkforce.ph", password: "test" },
      { short: "Employee", role: "Agent/Employee", email: "employee@omniworkforce.ph", password: "test" },
    ]
  : [];

// No role dropdown anymore — the account's role comes back from the
// server based on email + password, so there's nothing for the user to
// pick. See useAuth.js for where that actually happens.
export default function LoginView({
  email,
  setEmail,
  password,
  setPassword,
  loginError,
  setLoginError,
  handleLogin,
  captchaToken,
  setCaptchaToken,
  captchaResetSignal,
  mfaChallenge,
  mfaBusy,
  handleMfaSubmit,
  cancelMfa,
  setupSession,
  setupAuthHeader,
  finishMfaSetup,
}) {
  const [showRecovery, setShowRecovery] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showDemoAccounts, setShowDemoAccounts] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [setupPassword, setSetupPassword] = useState("");
  const [setupConfirm, setSetupConfirm] = useState("");
  const [setupError, setSetupError] = useState("");
  const [setupSaving, setSetupSaving] = useState(false);
  const [setupDoneMessage, setSetupDoneMessage] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/users/setup-status")
      .then((res) => (res.ok ? res.json() : { setupRequired: false }))
      .then((data) => {
        if (active) setSetupRequired(Boolean(data?.setupRequired));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (showRecovery) {
    return <PasswordRecoveryView onBack={() => setShowRecovery(false)} />;
  }

  const fillAccount = (account) => {
    setEmail(account.email);
    setPassword(account.password || "");
    setLoginError?.("");
  };

  const handleClaimWorkspacePassword = async (event) => {
    event.preventDefault();
    setSetupError("");
    if (setupPassword.length < 10) {
      setSetupError("Choose a strong password of at least 10 characters.");
      return;
    }
    if (setupPassword !== setupConfirm) {
      setSetupError("Passwords do not match.");
      return;
    }
    setSetupSaving(true);
    try {
      const res = await fetch("/api/users/setup-claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: setupPassword, confirmPassword: setupConfirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSetupError(data?.error || "Could not complete initial security setup.");
        if (res.status === 409) setSetupRequired(false);
        return;
      }
      setSetupRequired(false);
      // Pre-filling a real account name would hand attackers a valid username; only do it in dev builds.
      setEmail(SHOW_DEMO_ACCOUNTS ? "admin@omniworkforce.ph" : "");
      setPassword(setupPassword);
      setLoginError?.("");
      setSetupPassword("");
      setSetupConfirm("");
      setSetupDoneMessage("Workspace password saved securely. Complete the verification check below to sign in.");
    } catch {
      setSetupError("Could not reach the server. Please try again.");
    } finally {
      setSetupSaving(false);
    }
  };

  return (
    <div id="loginView">
      <div className="login-split-shell">
        <section className="login-form-panel">
          <motion.header
            className="login-brand-bar"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
          >
            <div className="logo-circle">
              <img
                src="/assets/aistudio/Omni_Workforce_System_Presentation_Template.pptx_b57a1fb6.jpg"
                alt="OmniWorkforce logo"
                className="brand-logo-img"
              />
            </div>
            <span className="login-brand-name">OmniWorkforce</span>
          </motion.header>

          <motion.div
            className="login-form-center"
            variants={staggerContainer}
            initial="hidden"
            animate="show"
          >
            <motion.div className="login-heading-block" variants={staggerItem}>
              <div className="login-eyebrow">
                {setupSession
                  ? "Account protection required"
                  : mfaChallenge
                    ? "Two-step verification"
                    : setupRequired
                      ? "First-Run Workspace Security"
                      : "BPO Recruitment, Payroll & Task Management"}
              </div>
              <h1 className="login-heading">
                {setupSession
                  ? "Set up two-step sign-in"
                  : mfaChallenge
                    ? "Enter your code"
                    : setupRequired
                      ? "Set Your Admin Password"
                      : "Log In to OmniWorkforce"}
              </h1>
            </motion.div>

            {setupDoneMessage && !setupRequired && !mfaChallenge && !setupSession && (
              <div
                role="status"
                style={{
                  marginBottom: 14,
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "#ecfdf5",
                  border: "1px solid #a7f3d0",
                  color: "#065f46",
                  fontSize: "0.84rem",
                  lineHeight: 1.4,
                }}
              >
                {setupDoneMessage}
              </div>
            )}

            {setupSession ? (
              <MfaSetupFlow
                forced
                authHeader={setupAuthHeader}
                account={setupSession.user?.email}
                onDone={finishMfaSetup}
                onCancel={cancelMfa}
              />
            ) : mfaChallenge ? (
              <MfaChallengeForm
                onSubmit={handleMfaSubmit}
                onCancel={cancelMfa}
                error={loginError}
                busy={mfaBusy}
              />
            ) : setupRequired ? (
              <form className="login-split-form" onSubmit={handleClaimWorkspacePassword}>
                <p
                  style={{
                    margin: "0 0 12px",
                    fontSize: "0.86rem",
                    color: "#475569",
                    lineHeight: 1.5,
                  }}
                >
                  No default passwords are stored in this workspace. Choose a strong password (10+
                  characters) to activate your Admin Office and department accounts securely.
                </p>

                <div className="notched-field">
                  <label className="notched-label" htmlFor="setupPassInput">
                    New Workspace Password
                  </label>
                  <input
                    type="password"
                    id="setupPassInput"
                    className="split-input"
                    placeholder="At least 10 characters"
                    value={setupPassword}
                    onChange={(event) => setSetupPassword(event.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={10}
                  />
                </div>

                <div className="notched-field">
                  <label className="notched-label" htmlFor="setupConfirmInput">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    id="setupConfirmInput"
                    className="split-input"
                    placeholder="Re-enter password"
                    value={setupConfirm}
                    onChange={(event) => setSetupConfirm(event.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={10}
                  />
                </div>

                {setupError && (
                  <div
                    role="alert"
                    style={{
                      padding: "9px 12px",
                      borderRadius: 10,
                      background: "#fef2f2",
                      border: "1px solid #fecaca",
                      color: "#b91c1c",
                      fontSize: "0.83rem",
                    }}
                  >
                    {setupError}
                  </div>
                )}

                <motion.button
                  type="submit"
                  className="login-submit-btn"
                  disabled={setupSaving}
                  whileTap={{ scale: 0.98 }}
                >
                  {setupSaving ? "Securing Workspace…" : "Save Password & Continue"}
                </motion.button>
              </form>
            ) : (
            <form
              className="login-split-form"
              onSubmit={(event) => {
                event.preventDefault();
                handleLogin();
              }}
            >
              <motion.div className="notched-field" variants={staggerItem}>
                <label className="notched-label" htmlFor="emailInput">
                  E-mail
                </label>
                <input
                  type="email"
                  id="emailInput"
                  className="split-input"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setLoginError?.("");
                  }}
                  autoComplete="email"
                />
                <span className="split-input-icon" aria-hidden="true">
                  <Icon style={{ width: 18, height: 18 }}>
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </Icon>
                </span>
              </motion.div>

              <motion.div className="notched-field" variants={staggerItem}>
                <label className="notched-label" htmlFor="loginPass">
                  Password
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  id="loginPass"
                  className="split-input"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setLoginError?.("");
                  }}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="split-input-toggle"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  <Icon style={{ width: 18, height: 18 }}>
                    {showPassword ? (
                      <>
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </>
                    ) : (
                      <>
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </>
                    )}
                  </Icon>
                </button>
              </motion.div>

              <motion.div variants={staggerItem}>
                <TurnstileWidget
                  token={captchaToken}
                  setToken={setCaptchaToken}
                  resetSignal={captchaResetSignal}
                />
              </motion.div>

              {loginError && (
                <div
                  role="alert"
                  style={{
                    padding: "9px 12px",
                    borderRadius: 10,
                    background: "#fef2f2",
                    border: "1px solid #fecaca",
                    color: "#b91c1c",
                    fontSize: "0.83rem",
                    lineHeight: 1.4,
                  }}
                >
                  {loginError}
                </div>
              )}

              <motion.button
                type="submit"
                className="login-submit-btn"
                disabled={!captchaToken}
                variants={staggerItem}
                whileTap={captchaToken ? { scale: 0.98 } : undefined}
              >
                Log In
              </motion.button>

              {SHOW_DEMO_ACCOUNTS && (
              <motion.div className="login-divider" variants={staggerItem}>
                <span>or quick fill saved account</span>
              </motion.div>
              )}

              {SHOW_DEMO_ACCOUNTS && (
              <motion.div
                className="quick-roles-grid"
                role="group"
                aria-label="Saved demo accounts"
                variants={staggerItem}
              >
                {SAVED_ACCOUNTS.map((account) => {
                  const isSelected = email.trim().toLowerCase() === account.email;
                  return (
                    <motion.button
                      key={account.email}
                      type="button"
                      className={`quick-role-btn${isSelected ? " active" : ""}`}
                      onClick={() => fillAccount(account)}
                      title={`${account.role} (${account.email})`}
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_SNAPPY}
                    >
                      {account.short}
                    </motion.button>
                  );
                })}
              </motion.div>
              )}

              <AnimatePresence initial={false}>
                {SHOW_DEMO_ACCOUNTS && showDemoAccounts && (
                  <motion.div
                    className="demo-accounts-drawer"
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                    transition={{ duration: 0.18, ease: EASE_OUT }}
                  >
                    {SAVED_ACCOUNTS.map((account) => (
                      <button
                        key={account.email}
                        type="button"
                        className="demo-account-line"
                        onClick={() => fillAccount(account)}
                      >
                        <span className="demo-account-role">{account.role}</span>
                        <span className="demo-account-email">{account.email}</span>
                      </button>
                    ))}
                    <div className="demo-password-note">
                      Password for saved accounts: <code>test</code>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </form>
            )}

            {!mfaChallenge && !setupSession && (
            <motion.footer
              className="login-panel-footer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, delay: 0.22, ease: EASE_OUT }}
            >
              <button
                className="login-footer-link"
                onClick={() => setShowRecovery(true)}
                type="button"
              >
                Forgot password?
              </button>
              {SHOW_DEMO_ACCOUNTS && (
                <>
                  <span className="login-footer-sep">·</span>
                  <button
                    className="login-footer-link muted"
                    onClick={() => setShowDemoAccounts((open) => !open)}
                    type="button"
                  >
                    {showDemoAccounts ? "Hide emails" : "View saved emails"}
                  </button>
                </>
              )}
            </motion.footer>
            )}
          </motion.div>
        </section>

        <LoginSkyline lights={lightLevel({ email, password, captchaToken })} alertText={loginError} />
      </div>
    </div>
  );
}