import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { mockFetch } from "../../test/helpers";

// The real human check is a separate service and is never solved or bypassed here. This stand-in
// only lets a test decide whether a token has been given.
vi.mock("./TurnstileWidget", () => ({
  default: ({ token, setToken }) => (
    <button type="button" onClick={() => setToken("test-token")}>
      {token ? "Human check passed" : "Pass the human check"}
    </button>
  ),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** The sign-in screen keeps its form values in the parent, so the test wraps it the same way. */
function renderLogin(LoginView, overrides = {}) {
  const handleLogin = overrides.handleLogin || vi.fn();
  function Host() {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [captchaToken, setCaptchaToken] = useState("");
    return (
      <LoginView
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
        loginError=""
        setLoginError={() => {}}
        handleLogin={handleLogin}
        captchaToken={captchaToken}
        setCaptchaToken={setCaptchaToken}
        captchaResetSignal={0}
        mfaChallenge={null}
        mfaBusy={false}
        handleMfaSubmit={vi.fn()}
        cancelMfa={vi.fn()}
        setupSession={null}
        setupAuthHeader={{}}
        finishMfaSetup={vi.fn()}
        {...overrides}
      />
    );
  }
  render(<Host />);
  return { handleLogin };
}

async function loadLoginView() {
  return (await import("./LoginView")).default;
}

describe("Sign-in screen", () => {
  it("keeps Log In switched off until the human check is passed", async () => {
    mockFetch(() => ({ setupRequired: false }));
    const LoginView = await loadLoginView();
    const { handleLogin } = renderLogin(LoginView);

    expect(await screen.findByRole("heading", { name: "Log In to OmniWorkforce" })).toBeTruthy();
    const logIn = screen.getByRole("button", { name: "Log In" });
    expect(logIn.disabled).toBe(true);

    await userEvent.type(screen.getByLabelText("E-mail"), "someone@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "a-password");
    expect(logIn.disabled).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Pass the human check" }));
    expect(logIn.disabled).toBe(false);

    await userEvent.click(logIn);
    expect(handleLogin).toHaveBeenCalledTimes(1);
  });

  it("submits with the Enter key from the password box", async () => {
    mockFetch(() => ({ setupRequired: false }));
    const LoginView = await loadLoginView();
    const { handleLogin } = renderLogin(LoginView);
    await screen.findByRole("heading", { name: "Log In to OmniWorkforce" });

    await userEvent.click(screen.getByRole("button", { name: "Pass the human check" }));
    await userEvent.type(screen.getByLabelText("Password"), "a-password{Enter}");
    expect(handleLogin).toHaveBeenCalledTimes(1);
  });

  it("shows and hides the password on request", async () => {
    mockFetch(() => ({ setupRequired: false }));
    const LoginView = await loadLoginView();
    renderLogin(LoginView);
    await screen.findByRole("heading", { name: "Log In to OmniWorkforce" });

    const box = screen.getByLabelText("Password");
    expect(box.getAttribute("type")).toBe("password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(box.getAttribute("type")).toBe("text");
    await userEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(box.getAttribute("type")).toBe("password");
  });

  it("lights up the city picture as the e-mail, the password and the human check are filled in", async () => {
    mockFetch(() => ({ setupRequired: false }));
    const LoginView = await loadLoginView();
    renderLogin(LoginView);
    const picture = () => document.querySelector(".login-art-panel");
    await screen.findByRole("heading", { name: "Log In to OmniWorkforce" });
    expect(picture().getAttribute("data-lights")).toBe("0");

    await userEvent.type(screen.getByLabelText(/e-?mail/i), "someone@example.com");
    expect(picture().getAttribute("data-lights")).toBe("1");
    await userEvent.type(document.querySelector("#loginPass"), "a long password");
    expect(picture().getAttribute("data-lights")).toBe("2");
    await userEvent.click(screen.getByRole("button", { name: "Pass the human check" }));
    expect(picture().getAttribute("data-lights")).toBe("3");
  });

  it("tells the person when the sign-in failed", async () => {
    mockFetch(() => ({ setupRequired: false }));
    const LoginView = await loadLoginView();
    renderLogin(LoginView, { loginError: "Incorrect email or password." });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Incorrect email or password.");
  });

  it("opens password recovery and comes back", async () => {
    mockFetch(() => ({ setupRequired: false }));
    const LoginView = await loadLoginView();
    renderLogin(LoginView);
    await screen.findByRole("heading", { name: "Log In to OmniWorkforce" });

    await userEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.queryByRole("heading", { name: "Log In to OmniWorkforce" })).toBeNull();
    const back = screen.getByRole("button", { name: /back/i });
    await userEvent.click(back);
    expect(await screen.findByRole("heading", { name: "Log In to OmniWorkforce" })).toBeTruthy();
  });

  it("asks for the second step when the account has two-step sign-in", async () => {
    mockFetch(() => ({ setupRequired: false }));
    const LoginView = await loadLoginView();
    const handleMfaSubmit = vi.fn(async () => true);
    renderLogin(LoginView, { mfaChallenge: { token: "x" }, handleMfaSubmit });

    expect(await screen.findByRole("heading", { name: "Enter your code" })).toBeTruthy();
    const verify = screen.getByRole("button", { name: "Verify and sign in" });
    expect(verify.disabled).toBe(true);

    await userEvent.type(screen.getByLabelText("6-digit code"), "12345");
    expect(verify.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText("6-digit code"), "6");
    expect(verify.disabled).toBe(false);

    await userEvent.click(verify);
    expect(handleMfaSubmit).toHaveBeenCalledWith({ code: "123456" });
  });

  it("lets a person who lost their phone use a recovery code instead", async () => {
    mockFetch(() => ({ setupRequired: false }));
    const LoginView = await loadLoginView();
    const handleMfaSubmit = vi.fn(async () => true);
    renderLogin(LoginView, { mfaChallenge: { token: "x" }, handleMfaSubmit });

    await userEvent.click(await screen.findByRole("button", { name: "Lost your phone? Use a recovery code" }));
    const box = screen.getByLabelText("Recovery code");
    await userEvent.type(box, "abcde fghij");
    expect(box.value).toBe("ABCDE-FGHIJ");
    await userEvent.click(screen.getByRole("button", { name: "Verify and sign in" }));
    expect(handleMfaSubmit).toHaveBeenCalledWith({ recoveryCode: "ABCDE-FGHIJ" });
  });
});

describe("First-run setup", () => {
  it("asks the owner to choose the admin password when none has been set", async () => {
    const calls = [];
    mockFetch((url, options) => {
      if (url === "/api/users/setup-status") return { setupRequired: true };
      if (url === "/api/users/setup-claim") {
        calls.push(JSON.parse(options.body));
        return {};
      }
      return { status: 404, body: {} };
    });
    const LoginView = await loadLoginView();
    renderLogin(LoginView);

    expect(await screen.findByRole("heading", { name: "Set Your Admin Password" })).toBeTruthy();
    await userEvent.type(screen.getByLabelText("New Workspace Password"), "short");
    await userEvent.type(screen.getByLabelText("Confirm Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Save Password & Continue" }));
    // The browser's own minimum-length check or ours stops a short password: nothing is sent.
    expect(calls.length).toBe(0);
  });

  it("refuses two passwords that do not match", async () => {
    const calls = [];
    mockFetch((url, options) => {
      if (url === "/api/users/setup-status") return { setupRequired: true };
      calls.push(url);
      return {};
    });
    const LoginView = await loadLoginView();
    renderLogin(LoginView);
    await screen.findByRole("heading", { name: "Set Your Admin Password" });

    await userEvent.type(screen.getByLabelText("New Workspace Password"), "a-long-password-1");
    await userEvent.type(screen.getByLabelText("Confirm Password"), "a-long-password-2");
    await userEvent.click(screen.getByRole("button", { name: "Save Password & Continue" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Passwords do not match.");
    expect(calls).not.toContain("/api/users/setup-claim");
  });

  it("saves a matching strong password, then goes back to normal sign-in", async () => {
    let claimed = null;
    mockFetch((url, options) => {
      if (url === "/api/users/setup-status") return { setupRequired: true };
      if (url === "/api/users/setup-claim") {
        claimed = JSON.parse(options.body);
        return {};
      }
      return { status: 404, body: {} };
    });
    const LoginView = await loadLoginView();
    renderLogin(LoginView);
    await screen.findByRole("heading", { name: "Set Your Admin Password" });

    await userEvent.type(screen.getByLabelText("New Workspace Password"), "a-long-password-1");
    await userEvent.type(screen.getByLabelText("Confirm Password"), "a-long-password-1");
    await userEvent.click(screen.getByRole("button", { name: "Save Password & Continue" }));

    await waitFor(() => expect(claimed).toEqual({ password: "a-long-password-1", confirmPassword: "a-long-password-1" }));
    expect(await screen.findByRole("heading", { name: "Log In to OmniWorkforce" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/saved securely/i);
  });
});

describe("Demo accounts", () => {
  it("are offered in a development build", async () => {
    mockFetch(() => ({ setupRequired: false }));
    vi.stubEnv("DEV", true);
    const LoginView = await loadLoginView();
    renderLogin(LoginView);
    await screen.findByRole("heading", { name: "Log In to OmniWorkforce" });

    await userEvent.click(screen.getByRole("button", { name: "Admin" }));
    expect(screen.getByLabelText("E-mail").value).toBe("admin@omniworkforce.ph");
  });

  it("are not on the page at all in a real (production) build", async () => {
    mockFetch(() => ({ setupRequired: false }));
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_SHOW_DEMO_ACCOUNTS", "");
    const LoginView = await loadLoginView();
    renderLogin(LoginView);
    await screen.findByRole("heading", { name: "Log In to OmniWorkforce" });

    expect(screen.queryByRole("group", { name: "Saved demo accounts" })).toBeNull();
    expect(screen.queryByRole("button", { name: "View saved emails" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/admin@omniworkforce\.ph/);
  });
});
