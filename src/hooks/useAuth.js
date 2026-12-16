import { useEffect, useMemo, useState } from "react";
import { purgeBrowserStorage } from "../utils/purgeBrowserStorage";

const API_BASE = "/api";

// The full sign-in is kept for THIS browser tab only (sessionStorage), so a page refresh does not
// sign the person out. It disappears when the tab is closed and at log-out (every "owf_" key is
// removed). Only a full session is ever saved: never the password, the second-step token or the
// limited token of a person who still has to set up two-step sign-in.
export const SESSION_STORAGE_KEY = "owf_session";

function readSavedToken() {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    return typeof saved?.token === "string" && saved.token ? saved.token : null;
  } catch {
    return null;
  }
}

function saveToken(token) {
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token }));
  } catch {
    // Storage can be unavailable (private mode): the person simply signs in again after a refresh.
  }
}

// What the server's "your sign-in has ended" answer looks like (see requireAuth in the backend).
const SESSION_ENDED_CODE = "SESSION_ENDED";
const SESSION_ENDED_NOTICE = "Your sign-in has ended. Please sign in again.";

function authorizationOf(args) {
  const [input, init] = args;
  const headers = init?.headers ?? (typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
  if (!headers) return "";
  if (typeof headers.get === "function") return headers.get("Authorization") || "";
  return headers.Authorization || headers.authorization || "";
}

function urlOf(input) {
  return typeof input === "string" ? input : String(input?.url || input || "");
}

function forgetSavedToken() {
  try {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // nothing to remove
  }
}

// Login is email + password now — no role dropdown. The role comes back
// from whatever's on the account record the server finds by that email;
// the client never chooses it.
export default function useAuth(showToast, onLogin, onRestore) {
  const [loggedIn, setLoggedIn] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaResetSignal, setCaptchaResetSignal] = useState(0);
  const [role, setRole] = useState("");
  const [loggedInEmail, setLoggedInEmail] = useState("");
  const [token, setToken] = useState(null);
  // Step 2 of sign-in: the password was right, now we wait for the authenticator code.
  const [mfaChallenge, setMfaChallenge] = useState(null);
  // Forced enrolment: this role must turn on two-step sign-in before it gets into the workspace.
  // The limited token lives here, NOT in `token`, so no screen or socket can use it.
  const [setupSession, setSetupSession] = useState(null);
  const [mfaBusy, setMfaBusy] = useState(false);
  // True only while a sign-in kept from before a page refresh is being checked with the server.
  const [restoring, setRestoring] = useState(() => readSavedToken() !== null);

  useEffect(() => {
    const savedToken = readSavedToken();
    if (!savedToken) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/users/me`, { headers: { Authorization: `Bearer ${savedToken}` } });
        if (cancelled) return;
        if (!res.ok) {
          // Ended (password changed, account removed, expired): back to the sign-in page.
          forgetSavedToken();
          return;
        }
        const { user } = await res.json();
        if (cancelled) return;
        setToken(savedToken);
        setRole(user.role);
        setLoggedInEmail(user.email);
        setLoggedIn(true);
        onRestore?.(user);
      } catch {
        // The server could not be reached: show the sign-in page but keep the saved sign-in, so a
        // second refresh once the connection is back still works.
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs once, when the page loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While someone is signed in, watch the answers to their requests. When the server says this exact
  // sign-in has ended (it ran out after 8 hours, the password was changed, an Admin reset it), every
  // screen would otherwise keep showing "could not load" errors. Send the person back to sign in instead.
  // Only that specific answer counts: a 401 for a wrong "current password" must not log anyone out.
  useEffect(() => {
    if (!token) return undefined;
    const nativeFetch = window.fetch;
    let handled = false;
    const watching = async (...args) => {
      const response = await nativeFetch.apply(window, args);
      if (!handled && response?.status === 401 && authorizationOf(args) === `Bearer ${token}`) {
        const url = urlOf(args[0]);
        if (url.includes("/api/") && !url.includes("/users/logout")) {
          try {
            const copy = typeof response.clone === "function" ? response.clone() : response;
            const body = await copy.json();
            if (body?.code === SESSION_ENDED_CODE) {
              handled = true;
              logout({ notice: SESSION_ENDED_NOTICE });
            }
          } catch {
            // Not a JSON answer from our server: leave it to the screen that asked.
          }
        }
      }
      return response;
    };
    window.fetch = watching;
    return () => {
      if (window.fetch === watching) window.fetch = nativeFetch;
    };
    // `logout` is rebuilt on every render but only reads the same token this effect already depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const startSession = (newToken, user) => {
    setMfaChallenge(null);
    setSetupSession(null);
    setLoginError("");
    setPassword("");
    setToken(newToken);
    saveToken(newToken);
    setRole(user.role);
    setLoggedInEmail(user.email);
    setLoggedIn(true);
    onLogin(user.role);
    showToast(`Welcome back — signed in as ${user.role}.`);
  };

  const handleLogin = async () => {
    setLoginError("");
    if (!email || !password) {
      setLoginError("Please enter both your email and password.");
      return;
    }
    if (!captchaToken) {
      const msg = "Complete the CAPTCHA challenge before signing in.";
      setLoginError(msg);
      showToast(msg);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/users/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, captchaToken }),
      });

      setCaptchaToken("");
      setCaptchaResetSignal((signal) => signal + 1);
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({}));
        const msg = error || "Login failed.";
        setLoginError(msg);
        showToast(msg);
        return;
      }

      const data = await res.json();

      if (data.mfaRequired && data.mfaToken) {
        // Do not keep the password in memory once it has been accepted.
        setPassword("");
        setLoginError("");
        setMfaChallenge({ token: data.mfaToken });
        return;
      }
      if (data.mfaSetupRequired) {
        setPassword("");
        setLoginError("");
        setSetupSession({ token: data.token, user: data.user });
        return;
      }
      startSession(data.token, data.user);
    } catch {
      setCaptchaToken("");
      setCaptchaResetSignal((signal) => signal + 1);
      const msg = "Could not reach the server. Is the backend running?";
      setLoginError(msg);
      showToast(msg);
    }
  };

  // Second sign-in step. Pass { code } for an authenticator code or { recoveryCode } for a
  // single-use recovery code. Resolves to true when the person is signed in.
  const handleMfaSubmit = async (credentials) => {
    if (!mfaChallenge || mfaBusy) return false;
    setMfaBusy(true);
    setLoginError("");
    try {
      const res = await fetch(`${API_BASE}/users/login/mfa`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mfaToken: mfaChallenge.token, ...credentials }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || "Verification failed.";
        // The 5-minute window ran out: go back to the password step.
        if (res.status === 401 && /expired/i.test(msg)) {
          setMfaChallenge(null);
          setCaptchaResetSignal((signal) => signal + 1);
        }
        setLoginError(msg);
        return false;
      }
      startSession(data.token, data.user);
      return true;
    } catch {
      setLoginError("Could not reach the server. Is the backend running?");
      return false;
    } finally {
      setMfaBusy(false);
    }
  };

  // Back to the password screen (cancel the code step or the forced set-up).
  const cancelMfa = () => {
    setMfaChallenge(null);
    setSetupSession(null);
    setLoginError("");
    setCaptchaToken("");
    setCaptchaResetSignal((signal) => signal + 1);
  };

  // Forced enrolment finished: the server returned a full session.
  const finishMfaSetup = ({ token: newToken, user }) => startSession(newToken, user);

  const logout = (options) => {
    // `options.notice` is set when the server ended the sign-in (not the person): say so on the sign-in page.
    const notice = typeof options?.notice === "string" ? options.notice : "";
    // Tell the server to cancel this sign-in token, so a copy of it stops working at once. Not awaited:
    // the person is signed out on screen straight away, even if the network is slow or down.
    const endingToken = token || setupSession?.token;
    if (endingToken) {
      fetch(`${API_BASE}/users/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${endingToken}` },
        keepalive: true,
      }).catch(() => {});
    }
    // Wipe saved AI chat history etc. so a shared computer leaks nothing after logout.
    purgeBrowserStorage();
    forgetSavedToken();
    setLoggedIn(false);
    setEmail("");
    setPassword("");
    setLoginError(notice);
    setCaptchaToken("");
    setRole("");
    setLoggedInEmail("");
    setToken(null);
    setMfaChallenge(null);
    setSetupSession(null);
    if (notice) showToast(notice);
  };

  // Spread into any fetch() call from another hook that needs to hit a
  // protected route, e.g.: fetch(url, { headers: { ...auth.authHeader } })
  // useMemo matters here: without it, this would be a brand-new object on every
  // render, and any hook that lists authHeader in a dependency array (the data-loading
  // effects do) would re-run every render — an endless fetch loop.
  const authHeader = useMemo(() => (token ? { Authorization: `Bearer ${token}` } : {}), [token]);

  // Only for the forced-enrolment screen; it is allowed to reach /api/users/me/mfa* and nothing else.
  const setupAuthHeader = useMemo(
    () => (setupSession ? { Authorization: `Bearer ${setupSession.token}` } : {}),
    [setupSession]
  );

  return {
    loggedIn, restoring, email, setEmail, password, setPassword,
    loginError, setLoginError,
    role, loggedInEmail, token, authHeader,
    captchaToken, setCaptchaToken, captchaResetSignal,
    handleLogin, logout,
    mfaChallenge, mfaBusy, handleMfaSubmit, cancelMfa,
    setupSession, setupAuthHeader, finishMfaSetup,
  };
}