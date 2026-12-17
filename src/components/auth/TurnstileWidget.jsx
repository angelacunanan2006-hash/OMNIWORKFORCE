import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import { EASE_OUT, SPRING_SNAPPY } from "../shared/MotionPrimitives";
import { friendlyMessage } from "../../utils/loadFailure";

const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const API_BASE = "/api";
const TURNSTILE_KEY_PATTERN = /^[0-3]x[A-Za-z0-9_-]{20,}$/;

function hasLeadingZeroBits(bytes, bitCount) {
  let remaining = bitCount;
  for (let i = 0; i < bytes.length && remaining > 0; i += 1) {
    if (remaining >= 8) {
      if (bytes[i] !== 0) return false;
      remaining -= 8;
    } else {
      const mask = 0xff << (8 - remaining);
      if ((bytes[i] & mask) !== 0) return false;
      remaining = 0;
    }
  }
  return true;
}

async function solveProofOfWork(salt, difficulty, signal) {
  const encoder = new TextEncoder();
  const maxAttempts = 250000;
  for (let i = 0; i < maxAttempts; i += 1) {
    if (signal?.aborted) return null;
    const nonce = i.toString(36);
    const data = encoder.encode(`${salt}:${nonce}`);
    const digest = await window.crypto.subtle.digest("SHA-256", data);
    if (hasLeadingZeroBits(new Uint8Array(digest), difficulty)) {
      return nonce;
    }
    if (i > 0 && i % 400 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  return null;
}

function ChallengeGlyph({ id }) {
  switch (id) {
    case "shield":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <polyline points="9 12 11 14 15 10" />
        </Icon>
      );
    case "lock":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </Icon>
      );
    case "key":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <circle cx="7.5" cy="15.5" r="5.5" />
          <path d="m21 2-9.6 9.6" />
          <path d="m15.5 7.5 3 3L22 7l-3-3" />
        </Icon>
      );
    case "mail":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </Icon>
      );
    case "calendar":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </Icon>
      );
    case "briefcase":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <rect x="2" y="7" width="20" height="14" rx="2" />
          <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
        </Icon>
      );
    case "clock":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </Icon>
      );
    case "bell":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </Icon>
      );
    case "folder":
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
        </Icon>
      );
    case "globe":
    default:
      return (
        <Icon style={{ width: 22, height: 22 }}>
          <circle cx="12" cy="12" r="10" />
          <line x1="2" y1="12" x2="22" y2="12" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
        </Icon>
      );
  }
}

function GreenDotSpinner() {
  const dots = Array.from({ length: 8 }, (_, idx) => {
    const angle = (idx * 360) / 8;
    const rad = (angle * Math.PI) / 180;
    const cx = 16 + Math.cos(rad) * 11;
    const cy = 16 + Math.sin(rad) * 11;
    const opacity = 0.25 + ((idx + 1) / 8) * 0.75;
    return { cx, cy, opacity };
  });

  return (
    <svg
      className="bot-dot-spinner"
      viewBox="0 0 32 32"
      width="28"
      height="28"
      aria-hidden="true"
    >
      {dots.map((dot, idx) => (
        <circle
          key={idx}
          cx={dot.cx}
          cy={dot.cy}
          r="2.15"
          fill="#1f8b4c"
          opacity={dot.opacity}
        />
      ))}
    </svg>
  );
}

function CloudShieldMark() {
  return (
    <svg
      className="bot-cloud-svg"
      viewBox="0 0 64 26"
      width="56"
      height="23"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="owfBotCloudGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f59e0b" />
          <stop offset="65%" stopColor="#ea580c" />
          <stop offset="100%" stopColor="#f97316" />
        </linearGradient>
      </defs>
      <path
        d="M44.5 22.5H16.2c-4.3 0-7.7-3.2-7.7-7.2 0-3.5 2.6-6.5 6.2-7.1C16.2 4 20.5 1.5 25.4 1.5c5.7 0 10.5 3.6 11.7 8.6 1-.5 2.1-.8 3.3-.8 4.4 0 8 3.3 8 7.5 0 .6-.1 1.2-.2 1.7 2.2.5 3.8 2 3.8 4 0 0-3.2 0-7.5 0Z"
        fill="url(#owfBotCloudGrad)"
      />
      <path
        d="M52.8 22.5H45c.5-.8.8-1.8.8-2.8 0-2.6-1.8-4.7-4.4-5.2.8-1.5 2.4-2.5 4.3-2.5 2.7 0 4.9 2.1 5 4.8 1.9.4 3.3 1.9 3.3 3.7 0 1.2-.5 2-1.2 2Z"
        fill="#fbbf24"
        opacity="0.92"
      />
    </svg>
  );
}

export default function TurnstileWidget({ token, setToken, resetSignal }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const abortRef = useRef(null);
  const [status, setStatus] = useState("idle"); // "idle" | "loading" | "challenge" | "verifying" | "verified" | "error"
  const [challenge, setChallenge] = useState(null);
  const [error, setError] = useState("");
  const [infoNote, setInfoNote] = useState("");
  const [turnstileFailed, setTurnstileFailed] = useState(false);

  const rawSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY || "").trim();
  const siteKey = !turnstileFailed && TURNSTILE_KEY_PATTERN.test(rawSiteKey) ? rawSiteKey : "";

  const loadInteractiveChallenge = useCallback(
    async (preserveError = "") => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setStatus("loading");
      setToken("");
      setError(preserveError);
      try {
        const res = await fetch(`${API_BASE}/users/captcha`, { signal: controller.signal });
        const data = await res.json();
        if (!res.ok || !data?.challengeId || !data?.salt || !Array.isArray(data?.options)) {
          throw new Error("Could not load verification challenge. Please retry.");
        }
        if (controller.signal.aborted) return;
        setChallenge(data);
        setStatus("challenge");
      } catch (err) {
        if (controller.signal.aborted || err?.name === "AbortError") return;
        setChallenge(null);
        setStatus("error");
        setError(friendlyMessage(err, "Could not load verification challenge."));
      }
    },
    [setToken]
  );

  const handleSelectOption = async (optionId) => {
    if (!challenge || status !== "challenge") return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStatus("verifying");
    setError("");
    const startedAt = Date.now();
    try {
      const nonce = await solveProofOfWork(
        challenge.salt,
        Number(challenge.difficulty) || 13,
        controller.signal
      );
      if (controller.signal.aborted) return;
      if (!nonce) {
        throw new Error("Verification timed out. Please try again.");
      }

      const verRes = await fetch(`${API_BASE}/users/captcha/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          nonce,
          answer: optionId,
        }),
        signal: controller.signal,
      });
      const verData = await verRes.json().catch(() => ({}));
      if (!verRes.ok || !verData?.token) {
        if (verData?.expired) {
          await loadInteractiveChallenge(verData.error || "Incorrect icon. Please try the new challenge.");
          return;
        }
        throw new Error(verData?.error || "Verification failed. Please retry.");
      }

      const elapsed = Date.now() - startedAt;
      if (elapsed < 450) {
        await new Promise((resolve) => setTimeout(resolve, 450 - elapsed));
      }
      if (controller.signal.aborted) return;

      setToken(verData.token);
      setChallenge(null);
      setStatus("verified");
      setError("");
    } catch (err) {
      if (controller.signal.aborted || err?.name === "AbortError") return;
      setToken("");
      setStatus("error");
      setError(friendlyMessage(err, "Verification failed. Click to retry."));
    }
  };

  // Real Cloudflare Turnstile mode (when VITE_TURNSTILE_SITE_KEY is configured)
  useEffect(() => {
    if (!siteKey) return undefined;

    let disposed = false;
    let script = document.querySelector('script[data-turnstile-script="true"]');

    const renderWidget = () => {
      if (disposed || !containerRef.current || !window.turnstile) return;
      setError("");
      try {
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action: "login",
          theme: "light",
          callback: (challengeToken) => {
            setToken(challengeToken);
            setStatus("verified");
            setError("");
          },
          "expired-callback": () => {
            setToken("");
            setStatus("error");
            setError("Verification expired. Please verify again.");
          },
          "error-callback": () => {
            setToken("");
            setTurnstileFailed(true);
            return true;
          },
        });
      } catch {
        setTurnstileFailed(true);
      }
    };

    const onScriptLoad = () => {
      if (script) script.dataset.loaded = "true";
      renderWidget();
      if (!window.turnstile) setTurnstileFailed(true);
    };

    const onScriptError = () => setTurnstileFailed(true);

    if (window.turnstile) {
      renderWidget();
    } else {
      if (!script) {
        script = document.createElement("script");
        script.src = TURNSTILE_SCRIPT_URL;
        script.async = true;
        script.defer = true;
        script.crossOrigin = "anonymous";
        script.dataset.turnstileScript = "true";
        document.head.appendChild(script);
      }
      if (script.dataset.loaded === "true") {
        onScriptLoad();
      } else {
        script.addEventListener("load", onScriptLoad);
        script.addEventListener("error", onScriptError);
      }
    }

    return () => {
      disposed = true;
      script?.removeEventListener("load", onScriptLoad);
      script?.removeEventListener("error", onScriptError);
      if (widgetIdRef.current !== null && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup errors if widget was already unmounted.
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, setToken]);

  // Reset interactive widget back to unchecked idle state when resetSignal increments
  useEffect(() => {
    if (siteKey) {
      if (!resetSignal || widgetIdRef.current === null || !window.turnstile) return;
      setToken("");
      setError("");
      setStatus("idle");
      window.turnstile.reset(widgetIdRef.current);
      return;
    }
    abortRef.current?.abort();
    setToken("");
    setChallenge(null);
    setError("");
    setStatus("idle");
  }, [siteKey, resetSignal, setToken]);

  useEffect(() => () => abortRef.current?.abort(), []);

  if (siteKey) {
    return (
      <div className="bot-protection-field">
        <div className="bot-protection-label">
          Bot Protection <span className="bot-protection-req">*</span>
        </div>
        <div className="login-captcha-widget" ref={containerRef} />
        {error && (
          <div className="login-captcha-error" role="alert">
            {error}
          </div>
        )}
      </div>
    );
  }

  const isVerified = status === "verified" && Boolean(token);
  const isBusy = status === "loading" || status === "verifying";

  return (
    <div className="bot-protection-field">
      <div className="bot-protection-label">
        Bot Protection <span className="bot-protection-req">*</span>
      </div>
      <div
        className={`bot-protection-card${isVerified ? " is-verified" : ""}${
          status === "error" ? " is-error" : ""
        }${status === "challenge" ? " is-open" : ""}`}
        aria-live="polite"
      >
        <div className="bot-protection-left">
          <AnimatePresence mode="wait" initial={false}>
            {isVerified ? (
              <motion.div
                key="verified"
                className="bot-state-row"
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
              >
                <motion.span
                  className="bot-success-circle"
                  aria-hidden="true"
                  initial={{ scale: 0.5, rotate: -15 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={SPRING_SNAPPY}
                >
                  <Icon style={{ width: 15, height: 15 }}>
                    <polyline points="20 6 9 17 4 12" />
                  </Icon>
                </motion.span>
                <span className="bot-state-text verified">Success!</span>
              </motion.div>
            ) : isBusy ? (
              <motion.div
                key="verifying"
                className="bot-state-row"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <GreenDotSpinner />
                <span className="bot-state-text">
                  {status === "loading" ? "Loading challenge..." : "Verifying..."}
                </span>
              </motion.div>
            ) : (
              <motion.button
                key="checkbox"
                type="button"
                className="bot-checkbox-trigger"
                onClick={() => loadInteractiveChallenge()}
                aria-expanded={status === "challenge"}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                whileTap={{ scale: 0.98 }}
              >
                <span
                  className={`bot-checkbox-box${status === "challenge" ? " is-active" : ""}`}
                  aria-hidden="true"
                />
                <span className="bot-state-text">
                  {status === "challenge"
                    ? "Complete verification below"
                    : "Verify you are human"}
                </span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        <div className="bot-protection-right">
          <CloudShieldMark />
          <span className="bot-brand-wordmark">OMNISHIELD</span>
          <div className="bot-brand-links">
            <button
              type="button"
              className="bot-mini-link"
              onClick={() =>
                setInfoNote((prev) => (prev === "privacy" ? "" : "privacy"))
              }
            >
              Privacy
            </button>
            <span aria-hidden="true">•</span>
            <button
              type="button"
              className="bot-mini-link"
              onClick={() =>
                setInfoNote((prev) => (prev === "help" ? "" : "help"))
              }
            >
              Help
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {status === "challenge" && challenge && (
          <motion.div
            className="bot-challenge-panel"
            role="group"
            aria-label="Human verification challenge"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
          >
            <div className="bot-challenge-head">
              <div>
                <span className="bot-challenge-eyebrow">Human Verification</span>
                <strong className="bot-challenge-prompt">
                  {challenge.prompt}
                </strong>
              </div>
              <button
                type="button"
                className="bot-challenge-refresh"
                onClick={() => loadInteractiveChallenge()}
                title="Load a different challenge"
                aria-label="Load a different challenge"
              >
                <Icon style={{ width: 15, height: 15 }}>
                  <polyline points="23 4 23 10 17 10" />
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </Icon>
              </button>
            </div>

            <div className="bot-challenge-grid">
              {challenge.options.map((opt) => (
                <motion.button
                  key={opt.id}
                  type="button"
                  className="bot-challenge-tile"
                  onClick={() => handleSelectOption(opt.id)}
                  aria-label={opt.label}
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.95 }}
                  transition={SPRING_SNAPPY}
                >
                  <ChallengeGlyph id={opt.id} />
                </motion.button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {error && (
        <div className="login-captcha-error" role="alert">
          {error}
        </div>
      )}

      {infoNote && (
        <div className="bot-info-popover" role="note">
          {infoNote === "privacy"
            ? "OmniShield verifies human sign-in using a single-use server-signed challenge with zero personal tracking."
            : "Click the checkbox and select the matching icon to confirm you are human before signing in."}
        </div>
      )}
    </div>
  );
}
