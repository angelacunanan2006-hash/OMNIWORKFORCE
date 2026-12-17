import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ErrorBoundary from "./ErrorBoundary";
import { lazyScreen, retryFailedScreens } from "../../utils/lazyScreen";

const CHUNK_ERROR = () => new TypeError("Failed to fetch dynamically imported module: https://omniworkforce.test/assets/AgentTasksView-Bx3k.js");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessionStorage.clear();
  // A reload during a test must not touch the test page; a recent reload stamp also keeps the automatic reload off.
});
afterEach(() => {
  vi.restoreAllMocks();
  retryFailedScreens();
});

function Crash({ error }) {
  throw error;
}

describe("the error screens use plain words", () => {
  it("a screen whose files cannot be downloaded shows a plain sentence and keeps the rest of the page", () => {
    render(
      <div>
        <nav>Menu stays here</nav>
        <ErrorBoundary inline resetKey="a">
          <Crash error={CHUNK_ERROR()} />
        </ErrorBoundary>
      </div>
    );
    expect(screen.getByText("Menu stays here")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("This screen could not be loaded. Check your internet connection and try again.");
    expect(document.body.textContent).not.toMatch(/dynamically imported|assets\/|\.js|Failed to fetch/);
  });

  it("a crash while drawing never shows the programmer's wording", () => {
    render(
      <ErrorBoundary inline resetKey="a">
        <Crash error={new TypeError("Cannot read properties of undefined (reading 'map')")} />
      </ErrorBoundary>
    );
    expect(screen.getByRole("alert").textContent).toContain("Something unexpected happened. Please try again.");
    expect(document.body.textContent).not.toMatch(/Cannot read|undefined|map/);
  });

  it("the whole-workspace error screen is plain too, even when the crash text is an ordinary sentence", () => {
    render(
      <ErrorBoundary>
        <Crash error={new Error("x is not a function")} />
      </ErrorBoundary>
    );
    expect(screen.getByRole("heading", { name: "Something went wrong in the workspace" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/is not a function/);
    expect(screen.getByRole("button", { name: "Reload Workspace" })).toBeTruthy();
  });

  it("moving to another screen clears the box without a click", () => {
    const view = render(
      <ErrorBoundary inline resetKey="tasks">
        <Crash error={CHUNK_ERROR()} />
      </ErrorBoundary>
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    view.rerender(
      <ErrorBoundary inline resetKey="email">
        <p>Email screen</p>
      </ErrorBoundary>
    );
    expect(screen.getByText("Email screen")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a pop-up window that cannot load draws nothing and reports a plain sentence once", () => {
    const onError = vi.fn();
    render(
      <ErrorBoundary quiet onError={onError}>
        <Crash error={CHUNK_ERROR()} />
      </ErrorBoundary>
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("This screen could not be loaded. Check your internet connection and try again.");
  });
});

describe("a screen that failed to download can be tried again", () => {
  it("Try again downloads it a second time and shows it", async () => {
    // A recent reload stamp makes the automatic reload step aside, as it does on the second failure in a minute.
    sessionStorage.setItem("owf_screen_reload", String(Date.now()));
    const loader = vi
      .fn()
      .mockRejectedValueOnce(CHUNK_ERROR())
      .mockResolvedValueOnce({ default: () => <p>Tasks screen loaded</p> });
    const Tasks = lazyScreen(loader);
    render(
      <ErrorBoundary inline resetKey="tasks">
        <Suspense fallback={<p>loading</p>}>
          <Tasks />
        </Suspense>
      </ErrorBoundary>
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("This screen could not be loaded.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("Tasks screen loaded")).toBeTruthy());
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("while the device is offline there is no automatic reload, only the plain box", async () => {
    const reload = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, reload } });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      const Offline = lazyScreen(() => Promise.reject(CHUNK_ERROR()));
      render(
        <ErrorBoundary inline resetKey="offline">
          <Suspense fallback={<p>loading</p>}>
            <Offline />
          </Suspense>
        </ErrorBoundary>
      );
      expect((await screen.findByRole("alert")).textContent).toContain("This screen could not be loaded.");
      expect(reload).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });

  it("a named export is picked out of the downloaded file", async () => {
    const Named = lazyScreen(async () => ({ AdminUsersPage: () => <p>Users page</p> }), "AdminUsersPage");
    render(
      <Suspense fallback={<p>loading</p>}>
        <Named />
      </Suspense>
    );
    expect(await screen.findByText("Users page")).toBeTruthy();
  });

  it("after a site update the first missing file triggers one automatic reload, the second does not", async () => {
    const reload = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, reload } });
    try {
      const A = lazyScreen(() => Promise.reject(CHUNK_ERROR()));
      render(
        <ErrorBoundary inline resetKey="a">
          <Suspense fallback={<p>loading</p>}>
            <A />
          </Suspense>
        </ErrorBoundary>
      );
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole("alert")).toBeNull(); // the page is reloading, so no error box flashes up

      const B = lazyScreen(() => Promise.reject(CHUNK_ERROR()));
      render(
        <ErrorBoundary inline resetKey="b">
          <Suspense fallback={<p>loading</p>}>
            <B />
          </Suspense>
        </ErrorBoundary>
      );
      expect((await screen.findByRole("alert")).textContent).toContain("This screen could not be loaded.");
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });
});
