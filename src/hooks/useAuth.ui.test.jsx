import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import useAuth, { SESSION_STORAGE_KEY } from "./useAuth";

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const employee = { id: 7, email: "employee@omniworkforce.ph", role: "Agent/Employee" };

describe("useAuth: staying signed in after a page refresh", () => {
  let showToast;
  let onLogin;
  let onRestore;
  beforeEach(() => {
    window.sessionStorage.clear();
    showToast = vi.fn();
    onLogin = vi.fn();
    onRestore = vi.fn();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  const setup = () => renderHook(() => useAuth(showToast, onLogin, onRestore));

  it("with nothing saved it shows the sign-in page straight away and asks the server nothing", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { result } = setup();
    expect(result.current.restoring).toBe(false);
    expect(result.current.loggedIn).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a saved sign-in that the server still accepts is restored without a welcome message", async () => {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "saved.jwt.token" }));
    const fetchMock = vi.fn().mockResolvedValue(json(200, { user: employee }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = setup();
    expect(result.current.restoring).toBe(true);
    expect(result.current.loggedIn).toBe(false);

    await waitFor(() => expect(result.current.loggedIn).toBe(true));
    expect(result.current.restoring).toBe(false);
    expect(result.current.role).toBe("Agent/Employee");
    expect(result.current.loggedInEmail).toBe("employee@omniworkforce.ph");
    expect(result.current.authHeader).toEqual({ Authorization: "Bearer saved.jwt.token" });
    expect(onRestore).toHaveBeenCalledWith(employee);
    expect(onLogin).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith("/api/users/me", { headers: { Authorization: "Bearer saved.jwt.token" } });
  });

  it("a sign-in the server has ended (or an old one) is dropped and the sign-in page shows", async () => {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "ended.jwt.token" }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: "Your sign-in has ended.", code: "SESSION_ENDED" })));
    const { result } = setup();
    await waitFor(() => expect(result.current.restoring).toBe(false));
    expect(result.current.loggedIn).toBe(false);
    expect(window.sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(onRestore).not.toHaveBeenCalled();
  });

  it("if the server cannot be reached the sign-in page shows but the saved sign-in is kept for the next refresh", async () => {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "kept.jwt.token" }));
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network down")));
    const { result } = setup();
    await waitFor(() => expect(result.current.restoring).toBe(false));
    expect(result.current.loggedIn).toBe(false);
    expect(window.sessionStorage.getItem(SESSION_STORAGE_KEY)).not.toBeNull();
  });

  it("garbage in storage is ignored", () => {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, "{not json");
    vi.stubGlobal("fetch", vi.fn());
    const { result } = setup();
    expect(result.current.restoring).toBe(false);
    expect(result.current.loggedIn).toBe(false);
  });

  async function fillAndSignIn(result) {
    act(() => {
      result.current.setEmail("employee@omniworkforce.ph");
      result.current.setPassword("a-long-passphrase-1");
      result.current.setCaptchaToken("captcha-ok");
    });
    await act(async () => {
      await result.current.handleLogin();
    });
  }

  it("a full sign-in is saved for this tab, and log-out removes it and cancels the token on the server", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { token: "fresh.jwt.token", user: employee }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = setup();
    await fillAndSignIn(result);
    expect(result.current.loggedIn).toBe(true);
    expect(JSON.parse(window.sessionStorage.getItem(SESSION_STORAGE_KEY))).toEqual({ token: "fresh.jwt.token" });
    expect(window.sessionStorage.getItem(SESSION_STORAGE_KEY)).not.toMatch(/password|a-long-passphrase/);

    act(() => result.current.logout());
    expect(result.current.loggedIn).toBe(false);
    expect(window.sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    const logoutCall = fetchMock.mock.calls.find(([url]) => url === "/api/users/logout");
    expect(logoutCall).toBeTruthy();
    expect(logoutCall[1]).toMatchObject({ method: "POST", headers: { Authorization: "Bearer fresh.jwt.token" }, keepalive: true });
  });

  it("logging out still works on screen when the server cannot be reached", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, { token: "fresh.jwt.token", user: employee }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = setup();
    await fillAndSignIn(result);
    fetchMock.mockRejectedValue(new TypeError("offline"));
    act(() => result.current.logout());
    expect(result.current.loggedIn).toBe(false);
    expect(window.sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it("the second-step token and the limited set-up token are never saved", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, { mfaRequired: true, mfaToken: "second.step.token" }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = setup();
    await fillAndSignIn(result);
    expect(result.current.mfaChallenge).not.toBeNull();
    expect(result.current.loggedIn).toBe(false);
    expect(window.sessionStorage.length).toBe(0);

    act(() => result.current.cancelMfa());
    fetchMock.mockResolvedValueOnce(json(200, { token: "limited.setup.token", user: employee, mfaSetupRequired: true }));
    await fillAndSignIn(result);
    expect(result.current.setupSession).not.toBeNull();
    expect(result.current.loggedIn).toBe(false);
    expect(window.sessionStorage.length).toBe(0);
  });
});

describe("useAuth: a sign-in that the server ends while the person is working", () => {
  const TOKEN = "working.jwt.token";
  const NOTICE = "Your sign-in has ended. Please sign in again.";
  let showToast;
  beforeEach(() => {
    window.sessionStorage.clear();
    showToast = vi.fn();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  // Signed in (restored from a refresh); every later request answers `answer`.
  async function signedInWith(answer) {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: TOKEN }));
    const fetchMock = vi.fn(async (url) => (url === "/api/users/me" ? json(200, { user: employee }) : answer(url)));
    vi.stubGlobal("fetch", fetchMock);
    const view = renderHook(() => useAuth(showToast, vi.fn(), vi.fn()));
    await waitFor(() => expect(view.result.current.loggedIn).toBe(true));
    return { ...view, fetchMock };
  }
  const screenRequest = (token = TOKEN) => window.fetch("/api/notifications", { headers: { Authorization: `Bearer ${token}` } });

  it("sends the person back to sign in, with a message, when a screen's request is answered 'sign-in ended'", async () => {
    const { result } = await signedInWith(() => json(401, { error: NOTICE, code: "SESSION_ENDED" }));
    await act(async () => {
      await screenRequest();
    });
    expect(result.current.loggedIn).toBe(false);
    expect(result.current.token).toBeNull();
    expect(result.current.loginError).toBe(NOTICE);
    expect(showToast).toHaveBeenCalledWith(NOTICE);
    expect(window.sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it("does not log anyone out for a 401 that is not about the sign-in (a wrong current password)", async () => {
    const { result } = await signedInWith(() => json(401, { error: "Current password is incorrect." }));
    await act(async () => {
      const res = await window.fetch("/api/users/me/password", { method: "PATCH", headers: { Authorization: `Bearer ${TOKEN}` } });
      expect(res.status).toBe(401); // the screen still gets the answer and shows its own message
    });
    expect(result.current.loggedIn).toBe(true);
    expect(result.current.loginError).toBe("");
  });

  it("ignores an 'ended' answer to a request that did not carry this sign-in", async () => {
    const { result } = await signedInWith(() => json(401, { error: NOTICE, code: "SESSION_ENDED" }));
    await act(async () => {
      await screenRequest("some.other.token");
      await window.fetch("/api/users/login", { method: "POST" });
    });
    expect(result.current.loggedIn).toBe(true);
  });

  it("a normal log out never shows the 'ended' message, even if the server answers its log-out request with 401", async () => {
    const { result, fetchMock } = await signedInWith(() => json(401, { error: NOTICE, code: "SESSION_ENDED" }));
    await act(async () => {
      result.current.logout();
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/users/logout", expect.anything()));
    expect(result.current.loggedIn).toBe(false);
    expect(result.current.loginError).toBe("");
    expect(showToast).not.toHaveBeenCalledWith(NOTICE);
  });

  it("puts the browser's own fetch back when nobody is signed in any more", async () => {
    const { result, unmount } = await signedInWith(() => json(200, {}));
    const watching = window.fetch;
    await act(async () => {
      result.current.logout();
    });
    expect(window.fetch).not.toBe(watching);
    unmount();
  });
});
