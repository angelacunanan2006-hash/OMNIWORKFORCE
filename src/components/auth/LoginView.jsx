import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Icon from "../shared/Icon";
import PasswordRecoveryView from "./PasswordRecoveryView";
import TurnstileWidget from "./TurnstileWidget";
import MfaChallengeForm from "./MfaChallengeForm";
import MfaSetupFlow from "../security/MfaSetupFlow";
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

function FluidArtPanel() {
  const prefersReduced = useReducedMotion();

  return (
    <motion.div
      className="login-art-panel"
      aria-hidden="true"
      initial={{ opacity: 0, scale: 1.03 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.65, ease: EASE_OUT }}
    >
      <svg
        className="login-art-svg"
        viewBox="0 0 900 1000"
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="owfArtBg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#c7d8ff" />
            <stop offset="32%" stopColor="#8bb8ff" />
            <stop offset="68%" stopColor="#6ea0fb" />
            <stop offset="100%" stopColor="#e8c3ef" />
          </linearGradient>

          <linearGradient id="owfSwirlCobalt" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.92" />
            <stop offset="45%" stopColor="#2563eb" stopOpacity="0.88" />
            <stop offset="80%" stopColor="#60a5fa" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#dbeafe" stopOpacity="0.5" />
          </linearGradient>

          <linearGradient id="owfSwirlBlush" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f5c6ec" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#f9d7f2" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#c4b5fd" stopOpacity="0.65" />
          </linearGradient>

          <linearGradient id="owfSwirlCyan" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.78" />
            <stop offset="50%" stopColor="#3b82f6" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#1e40af" stopOpacity="0.85" />
          </linearGradient>

          <radialGradient id="owfCellGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="55%" stopColor="#93c5fd" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
          </radialGradient>

          <filter id="owfFluidWarp" x="-15%" y="-15%" width="130%" height="130%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.0065 0.011"
              numOctaves="4"
              seed="14"
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="95"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>

        <rect width="900" height="1000" fill="url(#owfArtBg)" />

        <motion.g
          filter="url(#owfFluidWarp)"
          animate={
            prefersReduced
              ? undefined
              : {
                  y: [0, -14, 8, 0],
                  x: [0, 10, -8, 0],
                  scale: [1, 1.03, 1.01, 1],
                }
          }
          transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
          style={{ transformOrigin: "450px 500px" }}
        >
          <path
            d="M -120 140 C 120 40, 260 280, 480 120 C 700 -40, 820 180, 1020 60 L 1020 340 C 760 440, 560 220, 320 420 C 140 570, 20 420, -120 520 Z"
            fill="url(#owfSwirlBlush)"
          />
          <path
            d="M -140 520 C 80 390, 220 170, 520 260 C 760 330, 840 120, 1020 200 L 1020 560 C 820 660, 620 490, 420 690 C 210 900, 60 800, -140 940 Z"
            fill="url(#owfSwirlCobalt)"
          />
          <path
            d="M -80 860 C 180 710, 310 510, 560 560 C 790 605, 840 360, 1020 420 L 1020 790 C 810 890, 640 760, 460 930 C 310 1070, 120 1010, -80 1090 Z"
            fill="url(#owfSwirlCyan)"
          />
          <path
            d="M 220 1040 C 370 860, 520 710, 740 760 C 880 790, 940 650, 1040 670 L 1040 1080 Z"
            fill="url(#owfSwirlBlush)"
          />
          <path
            d="M -90 650 C 140 490, 340 420, 560 210 C 710 65, 860 40, 1000 -40"
            fill="none"
            stroke="#eff6ff"
            strokeWidth="26"
            strokeOpacity="0.62"
            strokeLinecap="round"
          />
          <path
            d="M -50 960 C 190 770, 410 610, 670 380 C 810 255, 920 230, 1030 160"
            fill="none"
            stroke="#f9d7f2"
            strokeWidth="22"
            strokeOpacity="0.68"
            strokeLinecap="round"
          />
          <path
            d="M 140 1020 C 340 820, 530 690, 760 540 C 880 460, 960 420, 1040 370"
            fill="none"
            stroke="#1e3a8a"
            strokeWidth="14"
            strokeOpacity="0.45"
            strokeLinecap="round"
          />
        </motion.g>

        {/* Subtle acrylic paint cells & highlights with gentle drift */}
        <motion.g
          animate={prefersReduced ? undefined : { y: [0, -12, 0], x: [0, 8, 0] }}
          transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
        >
          <circle cx="425" cy="645" r="76" fill="url(#owfCellGlow)" />
          <circle cx="425" cy="645" r="46" fill="none" stroke="#dbeafe" strokeWidth="3" strokeOpacity="0.65" />
          <circle cx="245" cy="485" r="10" fill="#ffffff" fillOpacity="0.7" />
          <circle cx="275" cy="462" r="5" fill="#ffffff" fillOpacity="0.65" />
          <circle cx="520" cy="370" r="7" fill="#ffffff" fillOpacity="0.6" />
        </motion.g>

        <motion.g
          animate={prefersReduced ? undefined : { y: [0, 14, 0], x: [0, -10, 0] }}
          transition={{ duration: 15, repeat: Infinity, ease: "easeInOut" }}
        >
          <circle cx="745" cy="790" r="64" fill="url(#owfCellGlow)" />
          <circle cx="745" cy="790" r="36" fill="none" stroke="#fbcfe8" strokeWidth="2.5" strokeOpacity="0.6" />
          <circle cx="640" cy="540" r="9" fill="#f5d0fe" fillOpacity="0.7" />
          <circle cx="195" cy="740" r="6" fill="#dbeafe" fillOpacity="0.75" />
        </motion.g>
      </svg>
    </motion.div>
  );
}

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
                      : "Referral Force & Portal Access"}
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
                  No default passwords are stored in this workspace. Choose a strong password (8+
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
                    placeholder="At least 8 characters"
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
                  placeholder="••••••••"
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
          </motion.div>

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
        </section>

        <FluidArtPanel />
      </div>
    </div>
  );
}