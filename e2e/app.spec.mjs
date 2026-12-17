// The same checks run in Chrome, Firefox and Safari's engine (WebKit), on desktop and phone-sized
// screens (see playwright.config.mjs). They use the real built site and the real server.
import { expect, test } from "@playwright/test";
import {
  ACCOUNTS,
  expectNoHorizontalOverflow,
  openScreen,
  signIn,
  signInAndWait,
  waitForScreenToSettle,
  watchForPageErrors,
} from "./helpers.mjs";

test.describe("sign-in page", () => {
  test("opens, fits the screen and has no page errors", async ({ page }) => {
    const problems = watchForPageErrors(page);
    await page.goto("/");
    await expect(page.locator("#emailInput")).toBeVisible();
    await expect(page.locator("#loginPass")).toBeVisible();
    await expect(page.locator(".login-submit-btn")).toBeVisible();
    await expectNoHorizontalOverflow(page, "the sign-in page");
    expect(problems).toEqual([]);
  });

  test("\"Forgot password?\" sits right under the Log In button, not at the bottom of the card", async ({ page }) => {
    await page.goto("/");
    const button = page.locator(".login-submit-btn");
    const link = page.getByRole("button", { name: "Forgot password?" });
    await expect(button).toBeVisible();
    await expect(link).toBeVisible();
    const b = await button.boundingBox();
    const l = await link.boundingBox();
    const gap = l.y - (b.y + b.height);
    // Below the button, and close to it (a small gap, not a screen-high one).
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(48);
    // Centred under the button.
    expect(Math.abs(l.x + l.width / 2 - (b.x + b.width / 2))).toBeLessThan(24);
    await expectNoHorizontalOverflow(page, "the sign-in page");
  });

  test("the city picture has a day and a night look and reacts to the sign-in", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 900, "the picture is hidden on phone-sized screens");
    await page.addInitScript(() => window.sessionStorage.setItem("owf_scene", "night"));
    await page.goto("/");
    const picture = page.locator(".login-art-panel");
    await expect(picture).toBeVisible();
    await expect(picture).toHaveAttribute("data-scene", "night");

    await page.getByRole("button", { name: "Switch to day view" }).click();
    await expect(picture).toHaveAttribute("data-scene", "day");
    await expect(page.getByRole("button", { name: "Switch to night view" })).toBeVisible();

    await expect(picture).toHaveAttribute("data-lights", "0");
    await page.locator("#emailInput").fill("someone@example.com");
    await expect(picture).toHaveAttribute("data-lights", "1");
    await page.locator("#loginPass").fill("a long password");
    await expect(picture).toHaveAttribute("data-lights", "2");
    await expectNoHorizontalOverflow(page, "the sign-in page");
  });

  test("the demo accounts are not written into the production page", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#emailInput")).toBeVisible();
    const html = await page.content();
    expect(html).not.toContain("admin@omniworkforce.ph");
    const scripts = await page.evaluate(() =>
      Promise.all([...document.scripts].filter((s) => s.src).map((s) => fetch(s.src).then((r) => r.text()))),
    );
    for (const code of scripts) expect(code).not.toContain("admin@omniworkforce.ph");
  });

  test("a wrong password is refused with a message and nobody is signed in", async ({ page }) => {
    await signIn(page, "employee", "not-the-password-1");
    await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
    await expect(page.locator("#appView")).toHaveCount(0);
  });
});

test.describe("signed in", () => {
  // Every role that works its own queue: it opens My Tasks, sees tasks from its own department, and
  // moves one along.
  for (const [who, category] of [
    ["employee", "Customer Queue"],
    ["recruitment", "Recruitment & Hiring"],
    ["payroll", "Payroll & Benefits"],
  ]) {
    test(`${who} opens My Tasks, sees ${category} work and moves a task along`, async ({ page }) => {
      const problems = watchForPageErrors(page);
      await signInAndWait(page, who);
      await openScreen(page, "My Tasks");
      await expect(page.getByRole("heading", { name: "My Tasks", level: 1 })).toBeVisible();
      const cards = page.locator(".task-card");
      await expect(cards.first()).toBeVisible();
      expect(await cards.count()).toBeGreaterThanOrEqual(5);
      await expect(page.locator(".task-category", { hasText: category }).first()).toBeVisible();
      await expect(page.getByText("Assign a task")).toHaveCount(0); // only HR and Admin hand out work

      // The demo account only has a handful of tasks, and every browser project uses the same account. So the
      // test walks one task all the way (Start, Mark done, Reopen) and leaves it as it found it; the next
      // project then still finds work to start.
      const startable = page.locator(".task-card", { has: page.getByRole("button", { name: "Start", exact: true }) });
      if ((await startable.count()) === 0) {
        // An earlier, failed run left every task started or done: put one back to "To Do" first.
        const leftover = page.locator(".task-card", { has: page.getByRole("button", { name: /^(Mark done|Reopen)$/ }) }).first();
        const leftoverTitle = await leftover.locator("h3").innerText();
        const card = () => page.locator(".task-card", { hasText: leftoverTitle });
        if (await card().getByRole("button", { name: "Mark done" }).count()) await card().getByRole("button", { name: "Mark done" }).click();
        await card().getByRole("button", { name: "Reopen" }).click();
        await expect(card().getByRole("button", { name: "Start", exact: true })).toBeVisible();
      }
      const todo = startable.first();
      const title = await todo.locator("h3").innerText();
      const card = page.locator(".task-card", { hasText: title });
      await todo.getByRole("button", { name: "Start", exact: true }).click();
      await expect(card.getByRole("button", { name: "Mark done" })).toBeVisible();
      await card.getByRole("button", { name: "Mark done" }).click();
      await expect(card.getByRole("button", { name: "Reopen" })).toBeVisible();
      await card.getByRole("button", { name: "Reopen" }).click();
      await expect(card.getByRole("button", { name: "Start", exact: true })).toBeVisible();
      await waitForScreenToSettle(page);
      await expectNoHorizontalOverflow(page, `${who} / My Tasks`);
      expect(problems).toEqual([]);
    });
  }

  test("HR gives Payroll a task, and Payroll sees it in My Tasks", async ({ browser, page }, testInfo) => {
    const title = `Recheck the cut-off totals ${testInfo.project.name} ${Date.now().toString(36)}`;
    await signInAndWait(page, "hr");
    await openScreen(page, "Team Tasks");
    await expect(page.getByText("Assign a task")).toBeVisible();
    // the list of people HR may give work to includes the Payroll Officer but not the Admin Office
    const people = page.getByLabel("Give to");
    await expect(people.locator("option", { hasText: "Payroll Officers" })).toHaveCount(1);
    await expect(people.locator("option", { hasText: "Admin Office" })).toHaveCount(0);
    await people.selectOption({ label: (await people.locator("option", { hasText: "Payroll Officers" }).innerText()).trim() });
    const form = page.locator(".task-assign-form");
    await expect(form.locator("label", { hasText: "Category" }).locator("select")).toHaveValue("Payroll & Benefits");
    await form.getByLabel("Task", { exact: true }).fill(title);
    await page.getByRole("button", { name: "Assign task" }).click();
    await expect(page.locator(".task-card", { hasText: title })).toBeVisible();

    const context = await browser.newContext({ ...testInfo.project.use });
    const payroll = await context.newPage();
    await signInAndWait(payroll, "payroll");
    await openScreen(payroll, "My Tasks");
    await expect(payroll.locator(".task-card", { hasText: title })).toBeVisible();
    await context.close();
  });

  test("HR emails a file to Payroll, and Payroll can open and download it", async ({ browser, page }, testInfo) => {
    const problems = watchForPageErrors(page);
    // Unique per run, so a retry or a second run never meets an earlier copy of the same email.
    const subject = `Payslip batch ${testInfo.project.name} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const fileText = "Employee,Net pay\nA. Agent,12000\nB. Agent,13500\n";

    await signInAndWait(page, "hr");
    await openScreen(page, "Department Email");
    await expect(page.locator(".gmail-container")).toBeVisible();
    await page.getByRole("button", { name: "Compose Mail" }).click();
    await expect(page.locator(".compose-footer")).toBeVisible();
    await page.locator("select").first().selectOption({ label: "Payroll Officers" });
    await page.getByPlaceholder("Enter message subject").fill(subject);
    await page.getByPlaceholder("Write your department email").fill("The payslip batch is attached for review.");
    // The AI side panel (open on wide screens) has its own hidden file picker, so name the compose window.
    await page.getByRole("dialog", { name: "New Department Message" }).locator("input[type=file]").setInputFiles({
      name: "payslips.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(fileText),
    });
    await expect(page.locator(".compose-attachment-chip")).toHaveCount(1);
    await expectNoHorizontalOverflow(page, "the compose window");
    await page.getByRole("button", { name: "Send Message" }).click();
    await expect(page.locator(".compose-footer")).toHaveCount(0);

    // A second visitor, as the Payroll officer.
    const payrollContext = await browser.newContext({
      ...testInfo.project.use,
      baseURL: testInfo.project.use.baseURL,
    });
    const payroll = await payrollContext.newPage();
    const payrollProblems = watchForPageErrors(payroll);
    await signInAndWait(payroll, "payroll");
    await openScreen(payroll, "Department Email");
    await expect(payroll.locator(".gmail-container")).toBeVisible();
    await payroll.locator(".gmail-row-open", { hasText: subject }).click();
    await expect(payroll.locator(".gmail-attachment-card")).toContainText("payslips.csv");
    const [download] = await Promise.all([
      payroll.waitForEvent("download"),
      payroll.getByRole("button", { name: "Download" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("payslips.csv");
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    expect(Buffer.concat(chunks).toString("utf8")).toBe(fileText);

    expect(problems).toEqual([]);
    expect(payrollProblems).toEqual([]);
    await payrollContext.close();
  });

  test("Payroll answers HR privately with the AI's help: only those two see the reply", async ({ browser, page }, testInfo) => {
    const problems = watchForPageErrors(page);
    const subject = `Private reply ${testInfo.project.name} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const replySubject = `Re: ${subject}`;
    const newVisitor = async (who) => {
      const context = await browser.newContext({ ...testInfo.project.use, baseURL: testInfo.project.use.baseURL });
      const visitor = await context.newPage();
      const found = watchForPageErrors(visitor);
      await signInAndWait(visitor, who);
      await openScreen(visitor, "Department Email");
      await expect(visitor.locator(".gmail-container")).toBeVisible();
      return { context, visitor, found };
    };

    // HR writes to the whole Payroll department.
    await signInAndWait(page, "hr");
    await openScreen(page, "Department Email");
    await page.getByRole("button", { name: "Compose Mail" }).click();
    await page.locator("select").first().selectOption({ label: "Payroll Officers" });
    await expect(page.getByRole("note")).toContainText("Everyone in Payroll Officers");
    await page.getByPlaceholder("Enter message subject").fill(subject);
    await page.getByPlaceholder("Write your department email").fill("Please confirm the cut-off date.");
    await page.getByRole("button", { name: "Send Message" }).click();
    await expect(page.locator(".compose-footer")).toHaveCount(0);

    // Payroll replies. The reply goes only to HR's person, and the AI writes the draft.
    const payroll = await newVisitor("payroll");
    await payroll.visitor.locator(".gmail-row-open", { hasText: subject }).click();
    await payroll.visitor.getByRole("button", { name: "Reply privately to hr@omniworkforce.ph" }).click();
    const compose = payroll.visitor.getByRole("dialog", { name: "New Department Message" });
    await expect(compose.getByLabel("To Department")).toHaveValue("Recruiters & HR");
    await expect(compose.getByRole("note")).toContainText("Private: only you and hr@omniworkforce.ph");
    await compose.getByRole("button", { name: "Draft with AI" }).click();
    await compose.getByLabel("What do you want to say?").fill("say thanks, the cut-off is the 15th");
    await compose.getByRole("button", { name: "Write my email" }).click();
    await expect(compose.getByLabel("Message")).toHaveValue(/Stand-in draft/);
    await expect(compose.getByLabel("Subject")).toHaveValue(replySubject);
    await expect(compose.getByRole("button", { name: "Undo" })).toBeVisible();
    await expectNoHorizontalOverflow(payroll.visitor, "the compose window with the AI helper open");
    await compose.getByRole("button", { name: "Send Message" }).click();
    await expect(payroll.visitor.locator(".compose-footer")).toHaveCount(0);

    // HR gets the reply (and the notification arrives by itself).
    await openScreen(page, "Department Email");
    await expect(page.locator(".gmail-row-open", { hasText: replySubject })).toBeVisible();

    // Someone from another department, and Admin Office, do not see the reply (Admin still sees the department mail).
    const employee = await newVisitor("employee");
    await expect(employee.visitor.locator(".gmail-row-open").first()).toBeVisible(); // the inbox has loaded
    await expect(employee.visitor.locator(".gmail-row-open", { hasText: subject })).toHaveCount(0);
    await expect(employee.visitor.locator(".gmail-row-open", { hasText: replySubject })).toHaveCount(0);
    const admin = await newVisitor("admin");
    await expect(admin.visitor.locator(".gmail-row-open", { hasText: subject }).first()).toBeVisible();
    await expect(admin.visitor.locator(".gmail-row-open", { hasText: replySubject })).toHaveCount(0);

    expect(problems).toEqual([]);
    for (const who of [payroll, employee, admin]) {
      expect(who.found).toEqual([]);
      await who.context.close();
    }
  });

  test("Payroll reviews a run and is told only Admin Office can approve it; Admin approves", async ({ browser, page }, testInfo) => {
    const problems = watchForPageErrors(page);
    // A far-away year that no other test or earlier run uses, so the new period is easy to find.
    const year = 2050 + (Math.floor(Date.now() / 1000) % 900);
    await signInAndWait(page, "payroll");
    await openScreen(page, "ATS & Payroll Sync");
    await page.getByRole("tab", { name: "Payslips" }).click();
    await page.getByRole("button", { name: "+ Create Payroll Run" }).click();
    await page.getByLabel("Period start").fill(`${year}-01-01`);
    await page.getByLabel("Period end").fill(`${year}-01-15`);
    await page.getByLabel("Payout date").fill(`${year}-01-20`);
    await page.getByRole("button", { name: "Create Draft Run" }).click();

    const reviewButton = page.getByRole("button", { name: "Mark Reviewed" });
    await expect(reviewButton).toBeVisible();
    await reviewButton.click();
    // Reviewed by Payroll: the next step belongs to Admin Office, so no approve button, just the reason.
    await expect(page.locator(".payroll-step-note")).toContainText("Only Admin Office can approve a payroll run.");
    await expect(page.getByRole("button", { name: "Mark Approved" })).toHaveCount(0);
    await waitForScreenToSettle(page);
    await expectNoHorizontalOverflow(page, "payroll / run waiting for Admin Office");

    const context = await browser.newContext({ ...testInfo.project.use });
    const admin = await context.newPage();
    const adminProblems = watchForPageErrors(admin);
    await signInAndWait(admin, "admin");
    await openScreen(admin, "ATS & Payroll Sync");
    await admin.getByRole("tab", { name: "Payslips" }).click();
    await admin.locator(".payroll-run-item", { hasText: String(year) }).click();
    const approve = admin.getByRole("button", { name: "Mark Approved" });
    await expect(approve).toBeVisible();
    await approve.click();
    await expect(admin.getByRole("button", { name: "Confirm Paid" })).toBeVisible();
    await context.close();

    expect(problems).toEqual([]);
    expect(adminProblems).toEqual([]);
  });
});

// A phone loses its signal, or the server has a bad moment: people must read plain words, never the browser's own.
const TECHNICAL_WORDS = /dynamically imported|failed to fetch|networkerror|unexpected token|not valid json|typeerror|undefined|\[object|<html|bad gateway|internal server error/i;

test("a dropped connection while opening a screen shows a plain message, keeps the menu, and Try again works", async ({ page }) => {
  await signInAndWait(page, "employee");
  await page.context().setOffline(true);
  await openScreen(page, "Own Payslip Details");
  const box = page.locator("#appView").getByRole("alert");
  await expect(box).toContainText("This screen could not be loaded. Check your internet connection and try again.");
  expect(await page.locator("#appView").innerText()).not.toMatch(TECHNICAL_WORDS);
  await expect(page.getByRole("button", { name: "My Tasks" }).first()).toBeVisible(); // the menu is still there
  await page.context().setOffline(false);
  await box.getByRole("button", { name: "Try again" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.locator("#appView")).toContainText(/payslip/i);
});

for (const [label, status, contentType, body] of [
  ["a gateway page", 502, "text/html", "<html><body>502 Bad Gateway</body></html>"],
  ["a timeout text", 504, "text/plain", "An error occurred with your deployment FUNCTION_INVOCATION_TIMEOUT"],
  ["an answer that is not JSON", 200, "text/html", "<html>hi</html>"],
]) {
  test(`when the server answers with ${label}, no screen shows technical words`, async ({ page }) => {
    await signInAndWait(page, "admin");
    await page.route("**/api/**", (route) => route.fulfill({ status, contentType, body }));
    for (const name of ["Team Tasks", "Users & Profiles Directory", "Main Board Feed", "Department Email", "Data & AI Analytics"]) {
      await openScreen(page, name);
      await page.waitForTimeout(700);
      expect(await page.locator("#appView").innerText(), name).not.toMatch(TECHNICAL_WORDS);
    }
  });
}

// Each role opens its main screens; nothing may throw, and every screen must fit the screen width.
const ROLE_SCREENS = [
  ["employee", ["My Tasks", "Own Payslip Details", "Main Board Feed", "Department Email", "Team Messenger", "Human Agent", "AI Agent"]],
  ["hr", ["Team Tasks", "Users & Profiles Directory", "HR & Recruiters Dashboard", "Main Board Feed", "Department Email"]],
  ["admin", ["Recruitment Dashboard", "Users & Profiles Directory", "Payroll Officers Dashboard", "ATS & Payroll Sync", "Team Tasks", "Main Board Feed", "Department Email", "Data & AI Analytics", "Security Audit Log"]],
  ["payroll", ["My Tasks", "ATS & Payroll Sync", "Main Board Feed", "Department Email"]],
  ["recruitment", ["My Tasks", "Own Payslip", "Main Board Feed", "Department Email"]],
];

for (const [who, screens] of ROLE_SCREENS) {
  test(`${who}: main screens open and fit the screen`, async ({ page }) => {
    const problems = watchForPageErrors(page);
    await signInAndWait(page, who);
    await expectNoHorizontalOverflow(page, `${who}'s first screen`);
    for (const name of screens) {
      await openScreen(page, name);
      await waitForScreenToSettle(page);
      await expect(page.locator("#appView")).toBeVisible();
      await expectNoHorizontalOverflow(page, `${who} / ${name}`);
    }
    expect(problems).toEqual([]);
  });
}

// The assistant's History panel and file chips must fit even the smallest screens, in the side panel and the full page.
const LONG_NAME = "a-rather-long-file-name-for-a-small-screen-notes-2026.txt";

async function tryHistoryAndAttach(page, assistant, where) {
  await expect(assistant.getByRole("button", { name: "Attach files" })).toBeVisible();
  await expectNoHorizontalOverflow(page, `${where}: start`);

  const toggle = assistant.getByRole("button", { name: "History", exact: true });
  const panel = assistant.getByRole("region", { name: "Chat history" });
  if (where === "full page") {
    // On the full page the list of chats sits on the left from the start on a wide screen, and slides over the
    // conversation on a narrower one. The three-lines button shows and hides it.
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: "New chat" })).toBeVisible();
    await expect(panel.getByText("Recents")).toBeVisible();
    await expect(panel.getByText(/never saved/)).toBeVisible();
    await expectNoHorizontalOverflow(page, `${where}: chat list`);
    // Where the list slides over the three-lines button, it has its own close button.
    const slideClose = panel.getByRole("button", { name: "Close chat history" });
    if (await slideClose.isVisible()) await slideClose.click();
    else await toggle.click();
    await expect(panel).toHaveCount(0);
  } else {
    await toggle.click();
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/never saved/)).toBeVisible();
    await expectNoHorizontalOverflow(page, `${where}: history panel`);
    await panel.getByRole("button", { name: "Close chat history" }).click();
  }

  await assistant.getByLabel("Choose files to attach").setInputFiles({ name: LONG_NAME, mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(assistant.getByRole("list", { name: "Files to send with your message" })).toBeVisible();
  await expectNoHorizontalOverflow(page, `${where}: file chip`);
  await assistant.getByRole("button", { name: `Remove ${LONG_NAME}` }).click();
  await expect(assistant.getByRole("list", { name: "Files to send with your message" })).toHaveCount(0);
}

test("employee: AI assistant History and attach controls work and fit the screen", async ({ page }) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);

  // The side panel (opens beside the dashboard).
  const dock = page.locator(".ai-side-dock");
  if (await dock.count()) await tryHistoryAndAttach(page, dock, "side panel");

  // The full AI Agent page, from the navigation list.
  await page.getByRole("complementary", { name: "Workspace navigation" }).getByRole("button", { name: "AI Agent" }).click();
  await waitForScreenToSettle(page);
  await tryHistoryAndAttach(page, page.locator(".agent-gemini-shell"), "full page");
  expect(problems).toEqual([]);
});

test("the AI page fits laptop-size screens: no scroll bar of its own on the welcome screen and none on the page", async ({ page }, testInfo) => {
  test.skip(Boolean(testInfo.project.use.isMobile), "laptop sizes only");
  const problems = watchForPageErrors(page);
  await page.setViewportSize({ width: 1434, height: 740 });
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);
  const shell = await openAssistantPage(page);
  for (const [width, height] of [[1434, 740], [1366, 650], [1536, 730]]) {
    await page.setViewportSize({ width, height });
    await waitForScreenToSettle(page);
    const fit = await page.evaluate(() => {
      const scroll = document.querySelector(".agent-gemini-scroll");
      const box = document.querySelector(".agent-gemini-shell").getBoundingClientRect();
      return {
        insideScroll: scroll.scrollHeight - scroll.clientHeight,
        pageScroll: document.documentElement.scrollHeight - window.innerHeight,
        shellBottom: Math.round(box.bottom),
        windowHeight: window.innerHeight,
      };
    });
    expect(fit.insideScroll, `${width}x${height}: the welcome screen needs its own scroll bar`).toBeLessThanOrEqual(1);
    expect(fit.pageScroll, `${width}x${height}: the page scrolls`).toBeLessThanOrEqual(1);
    expect(fit.shellBottom, `${width}x${height}: the AI page runs past the bottom of the window`).toBeLessThanOrEqual(fit.windowHeight);
    await expect(shell.getByRole("textbox", { name: "Ask OmniWorkforce AI" })).toBeInViewport();
  }
  expect(problems).toEqual([]);
});

test("when the server ends a sign-in while the person is working, they land on the sign-in page with a message", async ({ page }) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);
  const token = await page.evaluate(() => JSON.parse(window.sessionStorage.getItem("owf_session")).token);

  // Someone else ends this exact sign-in (here: the same token is cancelled from outside the page).
  const cancelled = await page.request.post("/api/users/logout", { headers: { Authorization: `Bearer ${token}` } });
  expect(cancelled.status()).toBe(200);

  // The next thing a screen asks for is refused. Instead of "could not load" errors, the person is sent to sign in.
  await page.evaluate((t) => window.fetch("/api/notifications", { headers: { Authorization: `Bearer ${t}` } }), token);
  await expect(page.locator("#emailInput")).toBeVisible();
  await expect(page.getByText("Your sign-in has ended. Please sign in again.").first()).toBeVisible();
  expect(await page.evaluate(() => window.sessionStorage.getItem("owf_session"))).toBeNull();
  expect(problems).toEqual([]);
});

test("My security: Sign out of all devices ends the sign-in everywhere and the person can sign in again", async ({ page }) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);
  const token = await page.evaluate(() => JSON.parse(window.sessionStorage.getItem("owf_session")).token);
  expect((await page.request.get("/api/users/me", { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(200);

  await page.getByRole("button", { name: "My security" }).click();
  const dialog = page.getByRole("dialog", { name: "My security" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Sign out of all devices" }).click();
  // It asks first: nothing has happened yet.
  expect((await page.request.get("/api/users/me", { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(200);
  await dialog.getByRole("button", { name: "Yes, sign out everywhere" }).click();

  // Back on the sign-in page, and the old token is dead everywhere.
  await expect(page.locator("#emailInput")).toBeVisible();
  expect(await page.evaluate(() => window.sessionStorage.getItem("owf_session"))).toBeNull();
  const ended = await page.request.get("/api/users/me", { headers: { Authorization: `Bearer ${token}` } });
  expect(ended.status()).toBe(401);
  expect((await ended.json()).code).toBe("SESSION_ENDED");

  // A new sign-in works.
  await signInAndWait(page, "employee");
  expect(problems).toEqual([]);
});

test("My security: lists where the person is signed in and signs one other device out on its own", async ({ page }) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);

  // A second sign-in from "another device": the project's own test server accepts this stand-in human-check token.
  const other = await page.request.post("/api/users/login", {
    data: { email: ACCOUNTS.employee, password: "test", captchaToken: "e2e-stand-in-human-check" },
    headers: { "x-forwarded-for": "10.77.7.7", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0" },
  });
  expect(other.status()).toBe(200);
  const otherToken = (await other.json()).token;
  expect((await page.request.get("/api/users/me", { headers: { Authorization: `Bearer ${otherToken}` } })).status()).toBe(200);

  await page.getByRole("button", { name: "My security" }).click();
  const dialog = page.getByRole("dialog", { name: "My security" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Where you are signed in")).toBeVisible();
  await expect(dialog.getByText("Edge on Windows")).toBeVisible();
  await expect(dialog.getByText("This device", { exact: true })).toHaveCount(1);
  // This device has no Sign out button (it is ended with Log out); the other one does. Earlier tests of the same run
  // may have left other sign-ins of this demo account in the list, so the test looks only at its own entry.
  const here = dialog.locator("li").filter({ has: page.getByText("This device", { exact: true }) });
  await expect(here).toHaveCount(1);
  await expect(here.getByRole("button", { name: "Sign out this device" })).toHaveCount(0);
  const there = dialog.locator("li", { hasText: "Edge on Windows" });
  await expect(there).toHaveCount(1);
  await there.getByRole("button", { name: "Sign out this device" }).click();
  await expect(dialog.getByText("Edge on Windows")).toHaveCount(0);

  // The other device's token is dead; this screen is still signed in.
  const ended = await page.request.get("/api/users/me", { headers: { Authorization: `Bearer ${otherToken}` } });
  expect(ended.status()).toBe(401);
  expect((await ended.json()).code).toBe("SESSION_ENDED");
  await expect(dialog).toBeVisible();
  const mine = await page.evaluate(() => JSON.parse(window.sessionStorage.getItem("owf_session")).token);
  expect((await page.request.get("/api/users/me", { headers: { Authorization: `Bearer ${mine}` } })).status()).toBe(200);
  expect(problems).toEqual([]);
});

test("Security audit log: an Admin downloads the log as a CSV file", async ({ page }) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "admin");
  await waitForScreenToSettle(page);
  await openScreen(page, "Security Audit Log");
  await expect(page.getByRole("heading", { name: "Security audit log", level: 1 })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CSV" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
  const path = await download.path();
  const { readFileSync } = await import("node:fs");
  const text = readFileSync(path, "utf8");
  expect(text.charCodeAt(0)).toBe(0xfeff);
  expect(text).toContain("id,time_utc,actor_id,actor_email,actor_role,action,entity_type,entity_id,outcome,ip,details");
  expect(text).toContain("auth.login");
  await expect(page.getByRole("status")).toContainText(/Downloaded|rows|entries/i);
  expect(problems).toEqual([]);
});

test("a page refresh keeps the person signed in on the same screen, and logging out ends it", async ({ page }) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);
  await openScreen(page, "My Tasks");
  await expect(page.getByRole("heading", { name: "My Tasks", level: 1 })).toBeVisible();

  // Refresh: still signed in, still on My Tasks, no sign-in page in between.
  await page.reload();
  await expect(page.locator("#appView")).toBeVisible();
  await expect(page.getByRole("heading", { name: "My Tasks", level: 1 })).toBeVisible();

  // The saved sign-in is only a token for this tab: no password, no account data.
  const saved = await page.evaluate(() => Object.fromEntries(Object.entries(window.sessionStorage).filter(([key]) => key.startsWith("owf_"))));
  expect(Object.keys(saved)).toContain("owf_session");
  expect(JSON.stringify(saved)).not.toMatch(/password|"test"/i);
  expect(await page.evaluate(() => window.localStorage.length)).toBe(0);

  // Log out: the saved sign-in is gone, so a refresh shows the sign-in page.
  const keptToken = await page.evaluate(() => JSON.parse(window.sessionStorage.getItem("owf_session")).token);
  const stillWorks = await page.request.get("/api/users/me", { headers: { Authorization: `Bearer ${keptToken}` } });
  expect(stillWorks.status()).toBe(200);
  const logOut = page.getByRole("button", { name: "Log out of this account" }).first();
  if (!(await logOut.isVisible())) await page.getByRole("button", { name: "Open menu" }).click(); // phone: the menu is a drawer
  await logOut.click();
  await expect(page.locator("#emailInput")).toBeVisible();
  expect(await page.evaluate(() => window.sessionStorage.getItem("owf_session"))).toBeNull();
  // The server cancelled that exact token too: a copy of it is useless now.
  await expect.poll(async () => (await page.request.get("/api/users/me", { headers: { Authorization: `Bearer ${keptToken}` } })).status()).toBe(401);
  await page.reload();
  await expect(page.locator("#emailInput")).toBeVisible();
  await expect(page.locator("#appView")).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("the three-lines menu button folds the menu on a computer and opens it as a drawer on a phone", async ({ page }) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "admin");
  await waitForScreenToSettle(page);
  const menu = page.getByRole("complementary", { name: "Workspace navigation" });
  const button = page.locator(".menu-toggle-btn");
  const phone = (page.viewportSize()?.width ?? 1280) <= 740;

  // Every role sees who is signed in at the bottom of the menu, and can log out from there.
  await expect(button).toBeVisible();
  if (phone) {
    // folded: only icons; open: names, the workspace and the email
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByText("admin@omniworkforce.ph")).toBeVisible();
    await expect(menu.getByText("Workspace", { exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page, "phone menu drawer");
    await menu.getByRole("button", { name: "Main Board Feed" }).click();
    await expect(button).toHaveAttribute("aria-expanded", "false"); // picking a screen closes the drawer
    await expect(menu.getByRole("button", { name: "Main Board Feed" })).toHaveAttribute("aria-current", "page");
    await button.click();
    await page.keyboard.press("Escape");
    await expect(button).toHaveAttribute("aria-expanded", "false");
  } else {
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByText("admin@omniworkforce.ph")).toBeVisible();
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(menu.getByText("admin@omniworkforce.ph")).toBeHidden(); // folded to icons
    await expect(menu.getByRole("button", { name: "Main Board Feed" })).toBeVisible(); // still reachable
    await button.click();
    await expect(menu.getByText("admin@omniworkforce.ph")).toBeVisible();
  }
  await expectNoHorizontalOverflow(page, "menu button");

  // The log-out icon is there folded and open, on every screen size.
  await menu.getByRole("button", { name: "Log out of this account" }).click();
  await expect(page.locator("#emailInput")).toBeVisible();
  expect(problems).toEqual([]);
});

// ---- The AI assistant, end to end: the real Google library talks to a pretend Gemini (scripts/fake-gemini.mjs) ----

// A real 1x1 picture, so the server's "is it really a picture" check passes.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

async function openAssistantPage(page) {
  await page.getByRole("complementary", { name: "Workspace navigation" }).getByRole("button", { name: "AI Agent" }).click();
  await waitForScreenToSettle(page);
  return page.locator(".agent-gemini-shell");
}

/** The list of saved chats: open already on a wide screen, opened with the three-lines button on a narrow one. */
async function openChatList(shell) {
  const toggle = shell.getByRole("button", { name: "History", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  const panel = shell.getByRole("region", { name: "Chat history" });
  await expect(panel).toBeVisible();
  return panel;
}

async function ask(shell, question) {
  await shell.getByRole("textbox", { name: "Ask OmniWorkforce AI" }).fill(question);
  await shell.getByRole("button", { name: "Send message" }).click();
}

async function deleteSavedChat(shell, titleStart) {
  const panel = await openChatList(shell);
  const options = panel.getByRole("button", { name: new RegExp(`^Options for chat: ${titleStart}`) });
  if ((await options.count()) === 0) return;
  await options.first().click();
  await panel.getByRole("menuitem", { name: "Delete" }).click();
  await panel.getByRole("button", { name: "Delete", exact: true }).click();
}

test("employee: the AI answer is streamed, saved, listed, reopened and deleted", async ({ page }, testInfo) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);
  const shell = await openAssistantPage(page);
  const question = `Stand-in check ${testInfo.project.name} leave balance`;
  try {
    await ask(shell, question);
    await expect(shell.getByText(`Stand-in answer. You asked: "${question}".`)).toBeVisible({ timeout: 20_000 });
    await expect(shell.getByText("The safety rules were sent with the question.")).toBeVisible();

    // The server saved the finished answer: it is in the list, and still there after signing in again.
    let panel = await openChatList(shell);
    await expect(panel.getByRole("button", { name: new RegExp(`^Stand-in check ${testInfo.project.name}`) })).toBeVisible();
    // A full reload keeps the person signed in on the same screen (the sign-in is kept for the tab), and the
    // saved chat still has to come back from the server.
    await page.reload();
    await expect(page.locator("#appView")).toBeVisible();
    await waitForScreenToSettle(page);

    // A new chat is empty; opening the saved chat brings the whole conversation back.
    const reloaded = await openAssistantPage(page).catch(() => page.locator(".agent-gemini-shell"));
    panel = await openChatList(reloaded);
    await panel.getByRole("button", { name: "New chat" }).click();
    await expect(reloaded.getByText(`You asked: "${question}"`)).toHaveCount(0);
    panel = await openChatList(reloaded);
    await panel.getByRole("button", { name: new RegExp(`^Stand-in check ${testInfo.project.name}`) }).first().click();
    await expect(reloaded.getByText(`Stand-in answer. You asked: "${question}".`)).toBeVisible();
    await expectNoHorizontalOverflow(page, "AI answer and chat list");
  } finally {
    await deleteSavedChat(page.locator(".agent-gemini-shell"), `Stand-in check ${testInfo.project.name}`);
  }
  const panelAfter = await openChatList(page.locator(".agent-gemini-shell"));
  await expect(panelAfter.getByRole("button", { name: new RegExp(`^Stand-in check ${testInfo.project.name}`) })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("employee: an attached text file and a picture really reach the model, and the file contents are not saved", async ({ page }, testInfo) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);
  const shell = await openAssistantPage(page);
  const stem = `Stand-in file ${testInfo.project.name}`;
  const opening = "Leave note: five days carry over each year.";
  const tail = "SECRET-TAIL-TOKEN-91827";
  const text = `${opening} ${"filler words ".repeat(40)}${tail}`;
  try {
    await shell.getByLabel("Choose files to attach").setInputFiles([
      { name: "leave-note.txt", mimeType: "text/plain", buffer: Buffer.from(text) },
      { name: "badge.png", mimeType: "image/png", buffer: TINY_PNG },
    ]);
    await expect(shell.getByRole("list", { name: "Files to send with your message" })).toBeVisible();
    await ask(shell, `${stem} what does the note say`);

    // The whole text file and the picture arrived (the pretend model counts them), through the real library.
    await expect(shell.getByText(`I read the text file leave-note.txt. It starts with: "${opening}`, { exact: false })).toBeVisible({ timeout: 20_000 });
    await expect(shell.getByText(`It has ${text.length} characters in total.`, { exact: false })).toBeVisible();
    await expect(shell.getByText(`I received a image/png file of ${TINY_PNG.length} bytes.`, { exact: false })).toBeVisible();
    await expect(shell.getByRole("list", { name: "Files to send with your message" })).toHaveCount(0); // sent: the tray is empty again

    // After a reload and reopening the chat, the file names are still shown but the file contents were never kept.
    // A full reload keeps the person signed in on the same screen, and the saved chat comes back from the server.
    await page.reload();
    await expect(page.locator("#appView")).toBeVisible();
    await waitForScreenToSettle(page);
    const reloaded = await openAssistantPage(page).catch(() => page.locator(".agent-gemini-shell"));
    let panel = await openChatList(reloaded);
    await panel.getByRole("button", { name: "New chat" }).click();
    panel = await openChatList(reloaded);
    await panel.getByRole("button", { name: new RegExp(`^${stem}`) }).first().click();
    await expect(reloaded.getByText("leave-note.txt").first()).toBeVisible();
    await expect(reloaded.getByText("badge.png").first()).toBeVisible();
    await expect(reloaded.getByText(tail)).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "AI answer with files");
  } finally {
    await deleteSavedChat(page.locator(".agent-gemini-shell"), stem);
  }
  expect(problems).toEqual([]);
});

test("employee: the AI assistant refuses a program file before it reaches the model", async ({ page }) => {
  const problems = watchForPageErrors(page);
  await signInAndWait(page, "employee");
  await waitForScreenToSettle(page);
  const shell = await openAssistantPage(page);
  await shell.getByLabel("Choose files to attach").setInputFiles({ name: "run-me.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ not a real program") });
  await expect(shell.getByRole("alert").or(shell.getByText(/can't be read|not supported|only/i)).first()).toBeVisible();
  await expect(shell.getByRole("list", { name: "Files to send with your message" })).toHaveCount(0);
  expect(problems).toEqual([]);
});
