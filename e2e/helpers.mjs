import { expect, test } from "@playwright/test";

// Demo account password of the built-in temporary database used by the browser tests only.
const DEMO_PASSWORD = "test";

export const ACCOUNTS = {
  admin: "admin@omniworkforce.ph",
  hr: "hr@omniworkforce.ph",
  recruitment: "recruitment@omniworkforce.ph",
  payroll: "payroll@omniworkforce.ph",
  employee: "employee@omniworkforce.ph",
};

// Messages that only say "a request answered 4xx" or "a live connection could not open" are not page bugs.
const NOISE = /failed to load resource|websocket|net::err|status of 40\d|the server responded/i;

// The test setup gives every project its own "visitor address" header (see playwright.config.mjs). That header
// is meant for OmniWorkforce only, but the browser would also add it to the Google Fonts requests when the
// computer has internet, and Google answers those with a CORS error. The fonts are not part of what is
// tested (the site falls back to system fonts), so those two hosts are simply not contacted.
const THIRD_PARTY_FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

/** Collects real page problems: uncaught errors and console errors that are not plain network noise. */
export function watchForPageErrors(page) {
  const problems = [];
  page.route(THIRD_PARTY_FONTS, (route) => route.abort());
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !NOISE.test(message.text())) problems.push(`console: ${message.text()}`);
  });
  return problems;
}

/** Passes the (stand-in) human check on the sign-in page. */
export async function passHumanCheck(page) {
  await page.locator(".bot-checkbox-trigger").click();
  await page.locator(".bot-challenge-tile").first().click();
}

// Every sign-in uses its own "visitor address". The server allows 30 sign-ins and 60 human-check requests per
// address in 15 minutes, and a long browser run signs in more often than that from one address. Using a fresh address
// each time keeps the run independent of how many tests it holds, without touching the limits themselves.
let signInCount = 0;
function freshVisitorAddress() {
  const info = test.info();
  const project = ([...info.project.name].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 180, 7) + 20) | 0;
  const n = signInCount++;
  return `10.${project}.${info.workerIndex % 250}.${(n % 250) + 1}`;
}

/** Opens the site and signs in through the real sign-in form. */
export async function signIn(page, who, password = DEMO_PASSWORD) {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": freshVisitorAddress() });
  await page.goto("/");
  await expect(page.locator("#emailInput")).toBeVisible();
  await passHumanCheck(page);
  await page.locator("#emailInput").fill(ACCOUNTS[who] || who);
  await page.locator("#loginPass").fill(password);
  const submit = page.locator(".login-submit-btn");
  await expect(submit).toBeEnabled();
  await submit.click();
}

export async function signInAndWait(page, who) {
  await signIn(page, who);
  await expect(page.locator("#appView")).toBeVisible();
}

/** Opens a screen from the side menu by its visible name. */
export async function openScreen(page, name) {
  await page.getByRole("button", { name, exact: false }).first().click();
}

/** Waits until a screen has finished loading its data and its entrance animations. */
export async function waitForScreenToSettle(page) {
  await page.waitForLoadState("networkidle");
  let last = -1;
  for (let i = 0; i < 20; i += 1) {
    const height = await page.evaluate(() => document.body.scrollHeight + document.documentElement.scrollHeight);
    if (height === last) return;
    last = height;
    await page.waitForTimeout(350);
  }
}

/** Elements that stick out past the right edge of the screen (outside a scrolling box). */
export function findHorizontalOverflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const wide = [];
    document.querySelectorAll("body *").forEach((el) => {
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.right > window.innerWidth + 1) {
        let parent = el.parentElement;
        let inside = false;
        while (parent) {
          const overflowX = getComputedStyle(parent).overflowX;
          if (overflowX === "auto" || overflowX === "scroll" || overflowX === "hidden") {
            inside = true;
            break;
          }
          parent = parent.parentElement;
        }
        if (!inside && getComputedStyle(el).position !== "fixed") {
          wide.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 2).join(".")}`);
        }
      }
    });
    return { pageWider: doc.scrollWidth > window.innerWidth + 1, sticksOut: wide.slice(0, 6) };
  });
}

export async function expectNoHorizontalOverflow(page, where) {
  const result = await findHorizontalOverflow(page);
  expect(result, `${where} should fit the screen width`).toEqual({ pageWider: false, sticksOut: [] });
}
