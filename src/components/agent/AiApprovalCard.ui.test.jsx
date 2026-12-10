import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AiApprovalCard from "./AiApprovalCard";
import AiAgentWorkspace from "./AiAgentWorkspace";
import { AiAgentSessionProvider } from "./AiAgentSessionContext";
import { jsonResponse } from "../../test/helpers";

const CARD = {
  id: "card-123",
  tool: "update_user_role",
  summary: "Change the role of sam@omniworkforce.ph from Agent/Employee to Admin Office",
  lines: [],
  expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
};

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("approval card", () => {
  it("shows what will happen, says nothing has changed, and sends only the card id", async () => {
    const onDecide = vi.fn();
    render(<AiApprovalCard approval={{ ...CARD, state: "pending" }} onDecide={onDecide} />);
    expect(screen.getByText(CARD.summary)).toBeTruthy();
    expect(screen.getByText(/Nothing has changed yet/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onDecide).toHaveBeenCalledWith("card-123", "approve");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onDecide).toHaveBeenCalledWith("card-123", "decline");
  });

  it("has no buttons once it is settled, and says so in words", () => {
    const { rerender } = render(<AiApprovalCard approval={{ ...CARD, state: "done", resultSummary: "Role updated" }} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Done. Role updated");
    rerender(<AiApprovalCard approval={{ ...CARD, state: "cancelled" }} />);
    expect(screen.getByRole("status").textContent).toContain("Nothing was changed");
    rerender(<AiApprovalCard approval={{ ...CARD, state: "failed", resultSummary: "Only Admin Office" }} />);
    expect(screen.getByRole("alert").textContent).toContain("Not done. Only Admin Office");
  });

  it("treats a card past its time as expired even if the page was left open", () => {
    render(<AiApprovalCard approval={{ ...CARD, state: "pending", expiresAt: new Date(Date.now() - 1000).toISOString() }} />);
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("expired");
  });
});

// A stream the way the server sends it: a card for a sensitive action, then the model's words.
function sseResponse(events) {
  const body = events.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  const bytes = new TextEncoder().encode(body);
  let sent = false;
  return {
    ok: true,
    status: 200,
    headers: { get: () => "text/event-stream" },
    body: { getReader: () => ({ read: async () => (sent ? { done: true } : ((sent = true), { done: false, value: bytes })) }) },
  };
}

function chatWithCard(approveAnswer) {
  const calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, options = {}) => {
      calls.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null });
      if (String(url).endsWith("/chat/stream")) {
        return sseResponse([
          ["tool_start", { id: "s1", tool: "update_user_role", label: "Preparing role change for your approval" }],
          [
            "tool_done",
            { id: "s1", tool: "update_user_role", label: "Waiting for your approval", summary: CARD.summary, mutated: false, pendingApproval: CARD },
          ],
          ["delta", { text: "Please check the card and press Confirm." }],
          [
            "done",
            {
              reply: "Please check the card and press Confirm.",
              actions: [{ id: "s1", tool: "update_user_role", label: "Waiting for your approval", summary: CARD.summary, mutated: false, pendingApproval: CARD }],
              followUps: [],
            },
          ],
        ]);
      }
      if (String(url).endsWith("/approve")) return jsonResponse(approveAnswer.body, approveAnswer.status ?? 200);
      return jsonResponse({});
    })
  );
  return calls;
}

async function askAssistant() {
  render(
    <AiAgentSessionProvider email="admin@omniworkforce.ph" role="Admin Office" authHeader={{ Authorization: "Bearer t" }} showToast={() => {}}>
      <AiAgentWorkspace role="Admin Office" email="admin@omniworkforce.ph" authHeader={{ Authorization: "Bearer t" }} showToast={() => {}} onEscalateToHuman={() => {}} />
    </AiAgentSessionProvider>
  );
  await userEvent.type(screen.getByRole("textbox"), "make sam an admin{enter}");
  await screen.findByText(CARD.summary, { selector: ".ai-approval-summary" });
}

describe("assistant chat with an approval card", () => {
  it("Confirm sends only the card id, then shows the result", async () => {
    const calls = chatWithCard({ body: { status: "done", label: "Changed staff role", summary: "sam@omniworkforce.ph is now Admin Office", mutated: true } });
    await askAssistant();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("sam@omniworkforce.ph is now Admin Office"));
    const approve = calls.find((c) => c.url.endsWith("/approve"));
    expect(approve.body).toEqual({ approvalId: "card-123", decision: "approve" });
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });

  it("Cancel tells the server and leaves everything unchanged", async () => {
    const calls = chatWithCard({ body: { status: "declined", label: "Cancelled", summary: "Nothing was changed.", mutated: false } });
    await askAssistant();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Cancelled. Nothing was changed."));
    expect(calls.find((c) => c.url.endsWith("/approve")).body).toEqual({ approvalId: "card-123", decision: "decline" });
  });

  it("explains a card the server says has expired", async () => {
    chatWithCard({ status: 410, body: { error: "That approval expired.", code: "expired" } });
    await askAssistant();
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("expired"));
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });
});
