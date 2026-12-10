import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { adminApiRequest } from "../../hooks/useAdminRows";
import { ROLES } from "../../constants/roles";
import { TASK_FILTERS, dueInfo, filterTasks, localInputToIso, nextStep } from "../../utils/taskFormat";
import StatusPill from "../shared/StatusPill";
import { SPRING_SNAPPY, staggerContainer, staggerItem } from "../shared/MotionPrimitives";
import "../admin/AdminPortal.css";
import "./AgentTasksView.css";

const STATUS_PILL = { "To Do": "pending", "In Progress": "interview", Done: "verified" };

const EMPTY_FORM = { assignedTo: "", title: "", description: "", category: "Customer Queue", priority: "Normal", dueAt: "" };

function SummaryTile({ label, value, tone }) {
  return (
    <div className={`task-summary-tile ${tone ? `task-summary-${tone}` : ""}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function TaskCard({ task, manager, busy, onMove }) {
  const due = dueInfo(task);
  const step = nextStep(task);
  return (
    <motion.article
      className={`dash-card task-card task-card-${STATUS_PILL[task.status] || "pending"} ${due.overdue ? "task-card-late" : ""}`}
      variants={staggerItem}
      whileHover={{ y: -2 }}
      transition={SPRING_SNAPPY}
    >
      <div className="task-card-main">
        <div className="task-tags">
          <span className="task-category">{task.category}</span>
          <span className={`task-priority task-priority-${String(task.priority).toLowerCase()}`}>{task.priority}</span>
        </div>
        <h3>{task.title}</h3>
        {task.description && <p>{task.description}</p>}
        <div className="task-meta">
          <span className={due.overdue ? "task-due-late" : due.soon ? "task-due-soon" : ""}>{due.text}</span>
          {manager && <span>For {task.assignee_name}</span>}
          {task.assigner_email && <span>Assigned by {task.assigner_email}</span>}
        </div>
      </div>
      <div className="task-card-side">
        <StatusPill type={STATUS_PILL[task.status] || "pending"}>{task.status}</StatusPill>
        {!manager && (
          <button
            type="button"
            className={step.quiet ? "task-btn-quiet" : "btn-primary btn-small"}
            disabled={busy}
            onClick={() => onMove(task, step.status)}
          >
            {step.label}
          </button>
        )}
      </div>
    </motion.article>
  );
}

export default function AgentTasksView({ role, authHeader, showToast, socket }) {
  const manager = role === ROLES.ADMIN || role === ROLES.RECRUITERS_HR;
  const [data, setData] = useState({ tasks: [], summary: null, options: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [agents, setAgents] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      setError("");
      try {
        const next = await adminApiRequest("/agent-tasks", authHeader);
        setData(next);
      } catch (requestError) {
        setError(requestError.message || "Could not load the tasks.");
      } finally {
        setLoading(false);
      }
    },
    [authHeader]
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!manager) return;
    adminApiRequest("/agent-tasks/agents", authHeader)
      .then((result) => setAgents(result.agents || []))
      .catch(() => setAgents([]));
  }, [manager, authHeader]);

  // New or changed tasks show up without a refresh.
  useEffect(() => {
    if (!socket) return undefined;
    const refresh = () => load(true);
    socket.on("agent-task:created", refresh);
    socket.on("agent-task:updated", refresh);
    return () => {
      socket.off("agent-task:created", refresh);
      socket.off("agent-task:updated", refresh);
    };
  }, [socket, load]);

  const categories = data.options?.categories || [];
  const priorities = data.options?.priorities || ["Low", "Normal", "High", "Urgent"];
  const visible = useMemo(() => filterTasks(data.tasks, statusFilter, categoryFilter), [data.tasks, statusFilter, categoryFilter]);
  const summary = data.summary || { total: 0, todo: 0, inProgress: 0, done: 0, overdue: 0 };

  const moveTask = async (task, status) => {
    setBusyId(String(task.id));
    try {
      await adminApiRequest(`/agent-tasks/${task.id}/status`, authHeader, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      showToast?.(status === "Done" ? "Nice work — task marked done." : `Task moved to ${status}.`);
      await load(true);
    } catch (requestError) {
      showToast?.(requestError.message || "Could not update the task.");
    } finally {
      setBusyId("");
    }
  };

  const setField = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));

  const assignTask = async (event) => {
    event.preventDefault();
    if (saving) return;
    setFormError("");
    setSaving(true);
    try {
      await adminApiRequest("/agent-tasks", authHeader, {
        method: "POST",
        body: JSON.stringify({
          assignedTo: Number(form.assignedTo),
          title: form.title,
          description: form.description,
          category: form.category,
          priority: form.priority,
          dueAt: localInputToIso(form.dueAt) || undefined,
        }),
      });
      const who = agents.find((agent) => String(agent.id) === String(form.assignedTo));
      showToast?.(`Task assigned${who ? ` to ${who.name}` : ""}.`);
      setForm((current) => ({ ...EMPTY_FORM, assignedTo: current.assignedTo, category: current.category }));
      await load(true);
    } catch (requestError) {
      setFormError(requestError.message || "Could not assign the task.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="admin-page tasks-page">
      <div className="admin-page-heading">
        <div>
          <h1>{manager ? "Team Tasks" : "My Tasks"}</h1>
          <p>
            {manager
              ? "Assign work to your agents and watch how the queue is moving — customer queue, QA coaching, compliance training, back-office and scheduling."
              : "Your work queue for this shift: take the next task, keep your CRM notes clean, and mark each one done."}
          </p>
        </div>
      </div>

      <div className="task-summary" aria-label="Task summary">
        <SummaryTile label="To do" value={summary.todo} />
        <SummaryTile label="In progress" value={summary.inProgress} tone="blue" />
        <SummaryTile label="Done" value={summary.done} tone="green" />
        <SummaryTile label="Overdue" value={summary.overdue} tone={summary.overdue ? "red" : undefined} />
      </div>

      {manager && (
        <form className="dash-card task-assign-form" onSubmit={assignTask}>
          <h2>Assign a task</h2>
          <div className="task-assign-grid">
            <label>
              Agent
              <select value={form.assignedTo} onChange={setField("assignedTo")} required>
                <option value="">Choose an agent…</option>
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name === agent.email ? agent.email : `${agent.name} (${agent.email})`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Category
              <select value={form.category} onChange={setField("category")}>
                {categories.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </label>
            <label>
              Priority
              <select value={form.priority} onChange={setField("priority")}>
                {priorities.map((priority) => (
                  <option key={priority}>{priority}</option>
                ))}
              </select>
            </label>
            <label className="task-assign-wide">
              Task
              <input
                value={form.title}
                onChange={setField("title")}
                placeholder="e.g. Call back 5 members with open escalated claims"
                maxLength={120}
                required
              />
            </label>
            <label>
              Due
              <input type="datetime-local" value={form.dueAt} onChange={setField("dueAt")} />
            </label>
            <label className="task-assign-full">
              Details (optional)
              <textarea value={form.description} onChange={setField("description")} rows={2} maxLength={1000} />
            </label>
          </div>
          {formError && (
            <div className="admin-notice admin-notice-error" role="alert">
              {formError}
            </div>
          )}
          <div className="admin-form-actions">
            <button type="submit" className="btn-primary" disabled={saving || !form.assignedTo || form.title.trim().length < 3}>
              {saving ? "Assigning…" : "Assign task"}
            </button>
          </div>
        </form>
      )}

      <div className="task-toolbar">
        <div className="task-filter-tabs" role="tablist" aria-label="Filter by status">
          {TASK_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              role="tab"
              aria-selected={statusFilter === filter}
              className={`task-filter-tab ${statusFilter === filter ? "active" : ""}`}
              onClick={() => setStatusFilter(filter)}
            >
              {filter}
            </button>
          ))}
        </div>
        <select
          className="table-filter-select"
          value={categoryFilter}
          onChange={(event) => setCategoryFilter(event.target.value)}
          aria-label="Filter by category"
        >
          <option value="All">All categories</option>
          {categories.map((category) => (
            <option key={category}>{category}</option>
          ))}
        </select>
      </div>

      {error && (
        <div className="admin-notice admin-notice-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="dash-card admin-notice">Loading the work queue…</div>
      ) : !error && visible.length === 0 ? (
        <div className="dash-card task-empty">
          <h2>{data.tasks.length === 0 ? "Nothing in the queue yet" : "No tasks match this filter"}</h2>
          <p>
            {data.tasks.length === 0
              ? manager
                ? "Assign the first task above and it will appear in the agent's queue straight away."
                : "When your team lead assigns work, it will show up here."
              : "Try another status or category."}
          </p>
        </div>
      ) : (
        <motion.div className="task-list" variants={staggerContainer} initial="hidden" animate="show" key={`${statusFilter}-${categoryFilter}`}>
          {visible.map((task) => (
            <TaskCard key={task.id} task={task} manager={manager} busy={busyId === String(task.id)} onMove={moveTask} />
          ))}
        </motion.div>
      )}
    </section>
  );
}
