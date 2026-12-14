import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AiAgentWorkspace from "./AiAgentWorkspace";
import AiAgentSideDock from "./AiAgentSideDock";
import { AiAgentSessionProvider } from "./AiAgentSessionContext";
import { jsonResponse, makeFile, makeFileOfSize } from "../../test/helpers";

const AUTH = { Authorization: "Bearer t" };

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

function sse(events) {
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

const SAVED = [
  { id: "c-1", title: "My latest payslip", updatedAt: new Date().toISOString(), messageCount: 2 },
  { id: "c-2", title: "File: notes.txt", updatedAt: new Date(Date.now() - 3 * 86400000).toISOString(), messageCount: 4 },
];

/**
 * A fake server. `chats` is the saved list; the chat stream answers and "saves" under `newChatId`.
 * Every request is recorded so a test can look at exactly what was sent.
 */
function fakeServer({ chats = SAVED, newChatId = "c-new", opened } = {}) {
  const calls = [];
  let list = [...chats];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, options = {}) => {
      const path = String(url);
      const method = options.method || "GET";
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ path, method, body });
      if (path.endsWith("/chat/stream")) {
        return sse([
          ["delta", { text: "I read it." }],
          ["done", { reply: "I read it.", actions: [], followUps: [] }],
          ["saved", { conversationId: newChatId, title: "New chat", created: true }],
        ]);
      }
      if (path.endsWith("/api/ai-agent/conversations") && method === "GET") return jsonResponse(list);
      if (path.endsWith("/api/ai-agent/conversations") && method === "DELETE") {
        list = [];
        return jsonResponse({ deleted: true });
      }
      const one = path.match(/\/api\/ai-agent\/conversations\/([^/]+)$/);
      if (one && method === "GET") {
        return jsonResponse(
          opened || {
            id: one[1],
            title: "My latest payslip",
            messages: [
              { id: "h-1", role: "user", text: "Show my latest payslip", actions: [], followUps: [], attachments: [], createdAt: new Date().toISOString() },
              { id: "h-2", role: "agent", text: "Your latest payslip is for November.", actions: [], followUps: [], attachments: [], createdAt: new Date().toISOString() },
            ],
          }
        );
      }
      if (one && method === "DELETE") {
        list = list.filter((item) => item.id !== one[1]);
        return jsonResponse({ deleted: true });
      }
      return jsonResponse({});
    })
  );
  return calls;
}

function renderWorkspace() {
  return render(
    <AiAgentSessionProvider email="sam@omniworkforce.ph" role="Agent/Employee" authHeader={AUTH} showToast={() => {}}>
      <AiAgentWorkspace role="Agent/Employee" email="sam@omniworkforce.ph" authHeader={AUTH} showToast={() => {}} onEscalateToHuman={() => {}} />
    </AiAgentSessionProvider>
  );
}

function renderDock() {
  return render(
    <AiAgentSessionProvider email="sam@omniworkforce.ph" role="Agent/Employee" authHeader={AUTH} showToast={() => {}}>
      <AiAgentSideDock open onToggle={() => {}} role="Agent/Employee" email="sam@omniworkforce.ph" activeNav="dashboard" onExpandFull={() => {}} />
    </AiAgentSessionProvider>
  );
}


// Opens the History panel and picks one saved chat from inside it (the welcome screen has similar-looking buttons).
async function openSavedChat(u, title) {
  await u.click(screen.getByRole("button", { name: "History" }));
  const panel = await screen.findByRole("region", { name: "Chat history" });
  await u.click(await within(panel).findByRole("button", { name: new RegExp(`^${title}`) }));
}

// On the full AI page every chat has a three-dots menu; Delete is inside it.
async function pressDeleteInMenu(u, panel, title) {
  await u.click(within(panel).getByRole("button", { name: `Options for chat: ${title}` }));
  await u.click(within(within(panel).getByRole("menu")).getByRole("menuitem", { name: "Delete" }));
}

// The accept list is a hint for the file picker; the app must also refuse wrong files that arrive another way (drag, paste).
const user = () => userEvent.setup({ applyAccept: false });

describe("attaching files for the assistant", () => {
  it("shows a chip for a picked file, and a file alone is enough to send", async () => {
    const calls = fakeServer();
    const u = user();
    renderWorkspace();
    expect(screen.getByRole("button", { name: "Send message" }).disabled).toBe(true);

    await u.upload(screen.getByLabelText("Choose files to attach"), makeFile("notes.txt", "hello team", "text/plain"));
    const tray = screen.getByRole("list", { name: "Files to send with your message" });
    expect(within(tray).getByText("notes.txt")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send message" }).disabled).toBe(false);

    await u.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(screen.getByText("I read it.")).toBeTruthy());

    const chat = calls.find((c) => c.path.endsWith("/chat/stream"));
    expect(chat.body.message).toBe("");
    expect(chat.body.attachments).toHaveLength(1);
    expect(chat.body.attachments[0].name).toBe("notes.txt");
    expect(atob(chat.body.attachments[0].data)).toBe("hello team");
    // Only the name and size are sent as "meta"; the tray is emptied and the sent message shows the name.
    expect(screen.queryByRole("list", { name: "Files to send with your message" })).toBeNull();
    expect(screen.getByRole("list", { name: "Attached files" }).textContent).toContain("notes.txt");
  });

  it("never keeps the file's contents in the browser's saved session", async () => {
    fakeServer();
    const u = user();
    renderWorkspace();
    await u.upload(screen.getByLabelText("Choose files to attach"), makeFile("secret.txt", "TOP-SECRET-CONTENT", "text/plain"));
    await u.type(screen.getByRole("textbox"), "what is in this?{enter}");
    await screen.findByText("I read it.");
    const stored = Object.values(window.sessionStorage).join("\n");
    expect(stored).toContain("secret.txt");
    expect(stored).not.toContain("TOP-SECRET-CONTENT");
    expect(stored).not.toContain(btoa("TOP-SECRET-CONTENT"));
  });

  it("refuses programs, Word/Excel files, empty and oversize files, and says why", async () => {
    fakeServer();
    const u = user();
    renderWorkspace();
    const input = screen.getByLabelText("Choose files to attach");

    await u.upload(input, makeFile("setup.exe", "MZ"));
    expect(screen.getByRole("alert").textContent).toContain("can run programs or scripts");

    await u.upload(input, makeFile("plan.docx", "x"));
    expect(screen.getByRole("alert").textContent).toContain("cannot be read by the assistant yet");

    await u.upload(input, makeFile("empty.txt", ""));
    expect(screen.getByRole("alert").textContent).toContain("is empty");

    await u.upload(input, makeFileOfSize("big.pdf", 3 * 1024 * 1024 + 1));
    expect(screen.getByRole("alert").textContent).toContain("over 3 MB");

    expect(screen.queryByRole("list", { name: "Files to send with your message" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send message" }).disabled).toBe(true);
  });

  it("allows at most three files and lets a person remove one", async () => {
    fakeServer();
    const u = user();
    renderWorkspace();
    const input = screen.getByLabelText("Choose files to attach");
    await u.upload(input, [makeFile("a.txt", "a"), makeFile("b.txt", "b"), makeFile("c.txt", "c")]);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);

    await u.upload(input, makeFile("d.txt", "d"));
    expect(screen.getByRole("alert").textContent).toContain("up to 3 files");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);

    await u.click(screen.getByRole("button", { name: "Remove b.txt" }));
    expect(screen.queryByText("b.txt")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("works the same way in the side panel", async () => {
    const calls = fakeServer();
    const u = user();
    renderDock();
    await u.upload(screen.getByLabelText("Choose files to attach"), makeFile("scan.png", "png-bytes", "image/png"));
    await u.click(screen.getByRole("button", { name: "Send to AI Agent" }));
    await screen.findByText("I read it.");
    const chat = calls.find((c) => c.path.endsWith("/chat/stream"));
    expect(chat.body.attachments.map((f) => f.name)).toEqual(["scan.png"]);
  });
});

describe("chat history", () => {
  it("lists saved chats when History is opened, and opens one into the conversation", async () => {
    const calls = fakeServer();
    const u = user();
    renderWorkspace();
    await u.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("region", { name: "Chat history" });
    await within(panel).findByText("My latest payslip");
    expect(within(panel).getByText("File: notes.txt")).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith("/api/ai-agent/conversations") && c.method === "GET")).toBe(true);

    await u.click(within(panel).getByRole("button", { name: /^My latest payslip/ }));
    await screen.findByText("Your latest payslip is for November.");
    expect(screen.getByText("Show my latest payslip")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Chat history" })).toBeNull();
  });

  it("the next message continues the opened chat, and a new chat starts a fresh one", async () => {
    const calls = fakeServer();
    const u = user();
    renderWorkspace();
    await openSavedChat(u, "My latest payslip");
    await screen.findByText("Your latest payslip is for November.");

    await u.type(screen.getByRole("textbox"), "and the one before?{enter}");
    await screen.findByText("I read it.");
    const first = calls.filter((c) => c.path.endsWith("/chat/stream"))[0];
    expect(first.body.conversationId).toBe("c-1");

    await u.click(screen.getByRole("button", { name: "New chat" }));
    await u.type(screen.getByRole("textbox"), "hello again{enter}");
    await screen.findByText("I read it.");
    const second = calls.filter((c) => c.path.endsWith("/chat/stream"))[1];
    expect(second.body.conversationId).toBeUndefined();
  });

  it("remembers the chat id the server saved, so the follow-up joins the same chat", async () => {
    const calls = fakeServer({ newChatId: "c-fresh" });
    const u = user();
    renderWorkspace();
    await u.type(screen.getByRole("textbox"), "first question{enter}");
    await screen.findByText("I read it.");
    await u.type(screen.getByRole("textbox"), "second question{enter}");
    await waitFor(() => expect(calls.filter((c) => c.path.endsWith("/chat/stream"))).toHaveLength(2));
    const [one, two] = calls.filter((c) => c.path.endsWith("/chat/stream"));
    expect(one.body.conversationId).toBeUndefined();
    expect(two.body.conversationId).toBe("c-fresh");
  });

  it("asks before deleting one chat, and Keep leaves it alone", async () => {
    const calls = fakeServer();
    const u = user();
    renderWorkspace();
    await u.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("region", { name: "Chat history" });
    await within(panel).findByText("File: notes.txt");

    await pressDeleteInMenu(u, panel, "File: notes.txt");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await u.click(within(panel).getByRole("button", { name: "Keep" }));
    expect(within(panel).getByText("File: notes.txt")).toBeTruthy();

    await pressDeleteInMenu(u, panel, "File: notes.txt");
    await u.click(within(panel).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(within(panel).queryByText("File: notes.txt")).toBeNull());
    expect(calls.find((c) => c.method === "DELETE").path).toContain("/conversations/c-2");
    expect(within(panel).getByText("My latest payslip")).toBeTruthy();
  });

  it("deleting the chat that is open clears the screen", async () => {
    fakeServer();
    const u = user();
    renderWorkspace();
    await openSavedChat(u, "My latest payslip");
    await screen.findByText("Your latest payslip is for November.");

    await u.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("region", { name: "Chat history" });
    await within(panel).findByText("My latest payslip");
    await pressDeleteInMenu(u, panel, "My latest payslip");
    await u.click(within(panel).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Your latest payslip is for November.")).toBeNull());
  });

  it("Delete all asks first, then empties the list", async () => {
    const calls = fakeServer();
    const u = user();
    renderWorkspace();
    await u.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("region", { name: "Chat history" });
    await within(panel).findByText("My latest payslip");

    await u.click(within(panel).getByRole("button", { name: "Delete all history" }));
    expect(within(panel).getByText("Delete all 2 chats?")).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await u.click(within(panel).getByRole("button", { name: "Delete all" }));
    await within(panel).findByText(/No saved chats yet/);
    expect(calls.some((c) => c.method === "DELETE" && c.path.endsWith("/api/ai-agent/conversations"))).toBe(true);
  });

  it("explains an empty history, and says files are not saved", async () => {
    fakeServer({ chats: [] });
    const u = user();
    renderWorkspace();
    await u.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("region", { name: "Chat history" });
    await within(panel).findByText(/No saved chats yet/);
    expect(panel.textContent).toContain("never saved");
  });

  it("shows a saved question that had a file as a chip (name only)", async () => {
    fakeServer({
      opened: {
        id: "c-2",
        title: "File: notes.txt",
        messages: [
          { id: "h-5", role: "user", text: "", actions: [], followUps: [], attachments: [{ name: "notes.txt", size: 2048, kind: "text" }], createdAt: new Date().toISOString() },
          { id: "h-6", role: "agent", text: "It is a list of tasks.", actions: [], followUps: [], attachments: [], createdAt: new Date().toISOString() },
        ],
      },
    });
    const u = user();
    renderWorkspace();
    await openSavedChat(u, "File: notes.txt");
    await screen.findByText("It is a list of tasks.");
    expect(screen.getByRole("list", { name: "Attached files" }).textContent).toContain("notes.txt");
  });

  it("is available from the side panel too", async () => {
    fakeServer();
    const u = user();
    renderDock();
    await openSavedChat(u, "My latest payslip");
    await screen.findByText("Your latest payslip is for November.");
  });
});

describe("the list of chats on the full AI page", () => {
  it("opens with the three-lines button, has New chat and a three-dots menu, and closes with the button", async () => {
    fakeServer();
    const u = user();
    renderWorkspace();
    expect(screen.queryByRole("region", { name: "Chat history" })).toBeNull();

    const toggle = screen.getByRole("button", { name: "History" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await u.click(toggle);
    const panel = await screen.findByRole("region", { name: "Chat history" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(panel).getByRole("button", { name: "New chat" })).toBeTruthy();
    expect(within(panel).getByText("Recents")).toBeTruthy();
    await within(panel).findByText("My latest payslip");

    // the three dots hold the chat's actions (only Delete for now); no loose trash buttons
    expect(within(panel).queryByRole("button", { name: /^Delete chat:/ })).toBeNull();
    await u.click(within(panel).getByRole("button", { name: "Options for chat: My latest payslip" }));
    const menu = within(panel).getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Delete"]);
    await u.keyboard("{Escape}");
    expect(within(panel).queryByRole("menu")).toBeNull();

    await u.click(toggle);
    expect(screen.queryByRole("region", { name: "Chat history" })).toBeNull();
  });

  it("closes the three-dots menu when you click somewhere else, and only one menu is open at a time", async () => {
    fakeServer();
    const u = user();
    renderWorkspace();
    await u.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("region", { name: "Chat history" });
    await within(panel).findByText("My latest payslip");

    await u.click(within(panel).getByRole("button", { name: "Options for chat: My latest payslip" }));
    await u.click(within(panel).getByRole("button", { name: "Options for chat: File: notes.txt" }));
    expect(within(panel).getAllByRole("menu")).toHaveLength(1);
    await u.click(screen.getByRole("log"));
    expect(within(panel).queryByRole("menu")).toBeNull();
  });

  it("New chat in the list starts an empty conversation", async () => {
    fakeServer();
    const u = user();
    renderWorkspace();
    await openSavedChat(u, "My latest payslip");
    await screen.findByText("Your latest payslip is for November.");

    await u.click(screen.getByRole("button", { name: "History" }));
    const panel = await screen.findByRole("region", { name: "Chat history" });
    await u.click(within(panel).getByRole("button", { name: "New chat" }));
    await waitFor(() => expect(screen.queryByText("Your latest payslip is for November.")).toBeNull());
  });
});
