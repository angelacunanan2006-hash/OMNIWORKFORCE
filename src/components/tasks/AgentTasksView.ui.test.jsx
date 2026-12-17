import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AgentTasksView from "./AgentTasksView";
import { ROLES } from "../../constants/roles";
import { mockFetch } from "../../test/helpers";

const AUTH = { Authorization: "Bearer test-token" };
const OPTIONS = {
  categories: [
    "Customer Queue", "Quality & Coaching", "Training & Compliance", "Back-office", "Scheduling",
    "Recruitment & Hiring", "Payroll & Benefits", "HR & People Ops", "Operations & Admin",
  ],
  priorities: ["Low", "Normal", "High", "Urgent"],
};

function makeTask(id, title, status, overrides = {}) {
  return {
    id,
    title,
    description: "",
    category: "Customer Queue",
    priority: "Normal",
    status,
    due_at: null,
    completed_at: null,
    assignee_name: "Maria Santos",
    assigner_email: "hr@omniworkforce.ph",
    ...overrides,
  };
}

/** A tiny fake server that remembers task changes, so a screen can be tested end to end. */
function fakeTaskServer(initial) {
  const state = { tasks: initial.map((task) => ({ ...task })), posted: null, patched: null };
  const summary = () => ({
    total: state.tasks.length,
    todo: state.tasks.filter((t) => t.status === "To Do").length,
    inProgress: state.tasks.filter((t) => t.status === "In Progress").length,
    done: state.tasks.filter((t) => t.status === "Done").length,
    overdue: 0,
  });
  const fetchMock = mockFetch((url, options) => {
    const method = options.method || "GET";
    if (url === "/api/agent-tasks" && method === "GET") return { tasks: state.tasks, summary: summary(), options: OPTIONS };
    if (url === "/api/agent-tasks/agents") {
      return {
        agents: [
          { id: 5, name: "Maria Santos", email: "employee@omniworkforce.ph", role: "Agent/Employee" },
          { id: 6, name: "Paolo Reyes", email: "payroll@omniworkforce.ph", role: "Payroll Officers" },
        ],
      };
    }
    const patch = url.match(/^\/api\/agent-tasks\/(\d+)\/status$/);
    if (patch && method === "PATCH") {
      const { status } = JSON.parse(options.body);
      state.patched = { id: Number(patch[1]), status };
      state.tasks = state.tasks.map((t) => (t.id === Number(patch[1]) ? { ...t, status } : t));
      return {};
    }
    if (url === "/api/agent-tasks" && method === "POST") {
      state.posted = JSON.parse(options.body);
      state.tasks = [makeTask(99, state.posted.title, "To Do"), ...state.tasks];
      return {};
    }
    return { status: 404, body: { error: "unexpected request" } };
  });
  return { state, fetchMock };
}

const TASKS = [
  makeTask(1, "Call back 5 members with open claims", "To Do", { priority: "High" }),
  makeTask(2, "Complete data-privacy refresher", "In Progress", { category: "Training & Compliance" }),
  makeTask(3, "Update the shift swap tracker", "Done", { category: "Scheduling" }),
];

describe("My Tasks (agent)", () => {
  it("shows the agent's own queue with one next-step button per task", async () => {
    fakeTaskServer(TASKS);
    render(<AgentTasksView role={ROLES.EMPLOYEE} authHeader={AUTH} showToast={() => {}} />);

    expect(await screen.findByText("Call back 5 members with open claims")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "My Tasks" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark done" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
    // Agents cannot hand out work.
    expect(screen.queryByText("Assign a task")).toBeNull();
  });

  it("starts a task, tells the server, and shows the new status", async () => {
    const showToast = vi.fn();
    const { state } = fakeTaskServer(TASKS);
    render(<AgentTasksView role={ROLES.EMPLOYEE} authHeader={AUTH} showToast={showToast} />);

    await screen.findByText("Call back 5 members with open claims");
    await userEvent.click(screen.getByRole("button", { name: "Start" }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Task moved to In Progress."));
    expect(state.patched).toEqual({ id: 1, status: "In Progress" });
    // Two tasks are now in progress, so there are two "Mark done" buttons.
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Mark done" }).length).toBe(2));
  });

  it("congratulates the agent when a task is finished", async () => {
    const showToast = vi.fn();
    const { state } = fakeTaskServer(TASKS);
    render(<AgentTasksView role={ROLES.EMPLOYEE} authHeader={AUTH} showToast={showToast} />);

    await screen.findByText("Complete data-privacy refresher");
    await userEvent.click(screen.getByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Nice work — task marked done."));
    expect(state.patched).toEqual({ id: 2, status: "Done" });
  });

  it("filters by status", async () => {
    fakeTaskServer(TASKS);
    render(<AgentTasksView role={ROLES.EMPLOYEE} authHeader={AUTH} showToast={() => {}} />);
    await screen.findByText("Call back 5 members with open claims");

    await userEvent.click(screen.getByRole("tab", { name: "Done" }));
    expect(screen.getByText("Update the shift swap tracker")).toBeTruthy();
    expect(screen.queryByText("Call back 5 members with open claims")).toBeNull();
    expect(screen.getByRole("tab", { name: "Done" }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows a friendly empty state", async () => {
    fakeTaskServer([]);
    render(<AgentTasksView role={ROLES.EMPLOYEE} authHeader={AUTH} showToast={() => {}} />);
    expect(await screen.findByText("Nothing in the queue yet")).toBeTruthy();
    expect(screen.getByText(/When your team lead assigns work/i)).toBeTruthy();
  });

  it("shows the server's message when the queue cannot be loaded", async () => {
    mockFetch(() => ({ status: 500, body: { error: "The database is busy." } }));
    render(<AgentTasksView role={ROLES.EMPLOYEE} authHeader={AUTH} showToast={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toBe("The database is busy.");
  });
});

describe("My Tasks (Recruitment and Payroll)", () => {
  for (const [role, intro] of [
    [ROLES.RECRUITMENT, /hiring work/i],
    [ROLES.PAYROLL, /payroll work/i],
  ]) {
    it(`${role} gets their own queue, with their department's wording and no assigning`, async () => {
      fakeTaskServer([makeTask(1, "Send this week's job offers", "To Do", { category: "Recruitment & Hiring" })]);
      render(<AgentTasksView role={role} authHeader={AUTH} showToast={() => {}} />);

      expect(await screen.findByText("Send this week's job offers")).toBeTruthy();
      expect(screen.getByRole("heading", { name: "My Tasks" })).toBeTruthy();
      expect(screen.getByText(intro)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
      expect(screen.queryByText("Assign a task")).toBeNull();
    });
  }
});

describe("Team Tasks (managers)", () => {
  it("a manager works their own tasks, and can show only those", async () => {
    const showToast = vi.fn();
    const { state } = fakeTaskServer([
      makeTask(1, "Review the audit log", "To Do", { is_mine: true, assignee_name: "Admin" }),
      makeTask(2, "Call back 5 members", "To Do", { is_mine: false }),
    ]);
    render(<AgentTasksView role={ROLES.ADMIN} authHeader={AUTH} showToast={showToast} />);
    await screen.findByText("Review the audit log");

    // only their own task has a Start button; the agent's task does not
    expect(screen.getAllByRole("button", { name: "Start" }).length).toBe(1);
    expect(screen.getByText("Assigned to you")).toBeTruthy();

    await userEvent.click(screen.getByRole("tab", { name: "Assigned to me" }));
    expect(screen.queryByText("Call back 5 members")).toBeNull();
    expect(screen.getByText("Review the audit log")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Task moved to In Progress."));
    expect(state.patched).toEqual({ id: 1, status: "In Progress" });
  });

  it("picking a Payroll person pre-selects the Payroll & Benefits category", async () => {
    fakeTaskServer(TASKS);
    render(<AgentTasksView role={ROLES.RECRUITERS_HR} authHeader={AUTH} showToast={() => {}} />);
    await screen.findByText("Assign a task");
    await waitFor(() => expect(screen.getByRole("option", { name: /Paolo Reyes/ })).toBeTruthy());

    await userEvent.selectOptions(screen.getByLabelText("Give to"), "6");
    expect(screen.getByLabelText("Category").value).toBe("Payroll & Benefits");
    await userEvent.selectOptions(screen.getByLabelText("Give to"), "5");
    expect(screen.getByLabelText("Category").value).toBe("Customer Queue");
  });

  for (const role of [ROLES.ADMIN, ROLES.RECRUITERS_HR]) {
    it(`${role} can assign work but has no Start/Done buttons on other people's tasks`, async () => {
      fakeTaskServer(TASKS);
      render(<AgentTasksView role={role} authHeader={AUTH} showToast={() => {}} />);

      expect(await screen.findByRole("heading", { name: "Team Tasks" })).toBeTruthy();
      expect(await screen.findByText("Assign a task")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull();
      expect(screen.getAllByText(/For Maria Santos/).length).toBe(3);
    });
  }

  it("assigns a new task to an agent", async () => {
    const showToast = vi.fn();
    const { state } = fakeTaskServer(TASKS);
    render(<AgentTasksView role={ROLES.RECRUITERS_HR} authHeader={AUTH} showToast={showToast} />);
    await screen.findByText("Assign a task");

    const assign = screen.getByRole("button", { name: "Assign task" });
    expect(assign.disabled).toBe(true);

    await waitFor(() => expect(screen.getByRole("option", { name: /Maria Santos/ })).toBeTruthy());
    await userEvent.selectOptions(screen.getByLabelText("Give to"), "5");
    expect(assign.disabled).toBe(true); // still needs a title
    await userEvent.type(screen.getByLabelText("Task"), "Review escalated tickets");
    expect(assign.disabled).toBe(false);

    await userEvent.click(assign);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Task assigned to Maria Santos."));
    expect(state.posted).toMatchObject({ assignedTo: 5, title: "Review escalated tickets", category: "Customer Queue", priority: "Normal" });
    expect(await screen.findByText("Review escalated tickets")).toBeTruthy();
  });

  it("shows the server's reason when assigning fails", async () => {
    fakeTaskServer(TASKS);
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url, options = {}) => {
      if (url === "/api/agent-tasks" && options.method === "POST") {
        return { ok: false, status: 400, json: async () => ({ error: "That person is not an agent." }) };
      }
      return original(url, options);
    }));
    render(<AgentTasksView role={ROLES.ADMIN} authHeader={AUTH} showToast={() => {}} />);
    await screen.findByText("Assign a task");
    await waitFor(() => expect(screen.getByRole("option", { name: /Maria Santos/ })).toBeTruthy());

    await userEvent.selectOptions(screen.getByLabelText("Give to"), "5");
    await userEvent.type(screen.getByLabelText("Task"), "Review escalated tickets");
    await userEvent.click(screen.getByRole("button", { name: "Assign task" }));

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.some((node) => node.textContent === "That person is not an agent.")).toBe(true);
  });
});

describe("My Tasks on the hosted website (no live connection)", () => {
  afterEach(() => vi.useRealTimers());

  it("picks up a task someone else assigned within a minute, and keeps the list if a refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { state, fetchMock } = fakeTaskServer(TASKS);
    const offlineSocket = { connected: false, on: () => {}, off: () => {} };
    render(<AgentTasksView role={ROLES.EMPLOYEE} authHeader={AUTH} showToast={() => {}} socket={offlineSocket} />);
    await screen.findByText("Call back 5 members with open claims");
    expect(screen.queryByText("Brand new task from HR")).toBeNull();

    state.tasks = [makeTask(50, "Brand new task from HR", "To Do"), ...state.tasks];
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(await screen.findByText("Brand new task from HR")).toBeTruthy();

    // The next refresh fails: the list stays and no error message appears.
    fetchMock.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByText("Brand new task from HR")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
