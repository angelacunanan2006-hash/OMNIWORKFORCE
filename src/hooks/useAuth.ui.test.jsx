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
