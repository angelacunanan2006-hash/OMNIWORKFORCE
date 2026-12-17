import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AuditLogView from "./AuditLogView";
import { jsonResponse, mockFetch } from "../../test/helpers";

const AUTH = { Authorization: "Bearer t" };
const ROW = { id: 5, created_at: "2026-12-17T01:00:00Z", actor_email: "hr@omniworkforce.ph", actor_role: "HR", action: "auth.login.success", outcome: "success", ip: "1.2.3.4", details: {} };

let anchorClicks;
beforeEach(() => {
  anchorClicks = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:fake"), revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
    anchorClicks.push({ href: this.href, download: this.download });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function csvResponse(rows, truncated = false) {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => ({ "X-Export-Rows": String(rows), "X-Export-Truncated": truncated ? "true" : "false" })[name] ?? null },
    blob: async () => new Blob(["id,time_utc\r\n"]),
    json: async () => ({}),
  };
}

describe("audit log: Download CSV", () => {
  it("sends the chosen dates and result filter, saves a .csv file and says how many entries", async () => {
    const urls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        urls.push(String(url));
        return String(url).includes("/export") ? csvResponse(3) : jsonResponse({ logs: [ROW], nextCursor: 5 });
      })
    );
    render(<AuditLogView authHeader={AUTH} />);
    await screen.findByText("hr@omniworkforce.ph");

    await userEvent.type(screen.getByLabelText("From"), "2026-12-01");
    await userEvent.type(screen.getByLabelText("To"), "2026-12-17");
    await userEvent.selectOptions(screen.getByLabelText("Show"), "failure");
    await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));

    await waitFor(() => expect(anchorClicks).toHaveLength(1));
    const exportUrl = urls.find((u) => u.includes("/export"));
    expect(exportUrl).toContain("from=2026-12-01");
    expect(exportUrl).toContain("to=2026-12-17");
    expect(exportUrl).toContain("outcome=failure");
    expect(anchorClicks[0].download).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
    expect((await screen.findByRole("status")).textContent).toContain("Downloaded 3 entries.");
  });

  it("tells the person when the file was cut at the limit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => (String(url).includes("/export") ? csvResponse(5000, true) : jsonResponse({ logs: [ROW], nextCursor: null })))
    );
    render(<AuditLogView authHeader={AUTH} />);
    await screen.findByText("hr@omniworkforce.ph");
    await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect((await screen.findByRole("status")).textContent).toContain("choose a shorter range");
  });

  it("shows a plain message when the download fails", async () => {
    mockFetch((url) => (url.includes("/export") ? { status: 400, body: { error: "The start date must not be after the end date." } } : { logs: [ROW], nextCursor: null }));
    render(<AuditLogView authHeader={AUTH} />);
    await screen.findByText("hr@omniworkforce.ph");
    await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The start date must not be after the end date.");
    expect(anchorClicks).toHaveLength(0);
  });
});
