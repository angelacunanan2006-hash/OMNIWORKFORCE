// Browser tests: the real built site, the real server, driven in Chrome, Firefox and Safari's
// engine (WebKit), on a desktop and on phone-sized screens. Run with:  npm run test:e2e
//
// In GitHub Actions the browsers are installed by the workflow. On your own computer run
// `npx playwright install` once first.
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

// Only for a computer where Playwright's own Chrome cannot be downloaded: point E2E_CHROME_PATH at an
// installed Chrome. In GitHub Actions this stays unset.
const chromePath = process.env.E2E_CHROME_PATH;
const chromeLaunch = chromePath ? { executablePath: chromePath, args: ["--no-sandbox"] } : {};

// Every project gets its own "visitor address", so the sign-in rate limit (30 tries per 15 minutes)
// is counted per project and one project's sign-ins never use up another's. Each sign-in made through
// e2e/helpers.mjs then switches to a fresh address of its own, so a long run never reaches the limit.
const visitor = (n) => ({ "x-forwarded-for": `10.20.30.${n}` });

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chrome-desktop",
      use: { ...devices["Desktop Chrome"], launchOptions: chromeLaunch, extraHTTPHeaders: visitor(1) },
    },
    {
      name: "firefox-desktop",
      use: { ...devices["Desktop Firefox"], extraHTTPHeaders: visitor(2) },
    },
    {
      name: "safari-desktop",
      use: { ...devices["Desktop Safari"], extraHTTPHeaders: visitor(3) },
    },
    {
      name: "android-phone",
      use: { ...devices["Pixel 7"], launchOptions: chromeLaunch, extraHTTPHeaders: visitor(4) },
    },
    {
      name: "iphone",
      use: { ...devices["iPhone 13"], extraHTTPHeaders: visitor(5) },
    },
    {
      // A small, common Android size (360 px wide) where text most easily gets cut off.
      name: "small-android",
      use: { ...devices["Galaxy S9+"], launchOptions: chromeLaunch, extraHTTPHeaders: visitor(6) },
    },
  ],
  webServer: {
    command: "node --import tsx --experimental-test-module-mocks scripts/e2e-server.mjs",
    url: `${BASE_URL}/api/health`,
    env: { PORT: String(PORT) },
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
