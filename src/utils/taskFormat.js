// Small helpers for the BPO work-queue screens, kept free of React so they can be tested alone.

export const TASK_FILTERS = ["All", "To Do", "In Progress", "Done"];

/** "Due in 2 hours", "Overdue by 3 hours", "Due tomorrow"… plus whether it is late. */
export function dueInfo(task, now = new Date()) {
  if (!task?.due_at) return { text: "No due time", overdue: false, soon: false };
  const due = new Date(task.due_at);
  if (Number.isNaN(due.getTime())) return { text: "No due time", overdue: false, soon: false };
  if (task.status === "Done") return { text: `Finished ${shortDay(task.completed_at || task.due_at, now)}`, overdue: false, soon: false };

  const diffMs = due.getTime() - now.getTime();
  const hours = Math.round(Math.abs(diffMs) / 3_600_000);
  if (diffMs < 0) {
    return { text: hours < 1 ? "Overdue by minutes" : `Overdue by ${plural(hours, "hour")}`, overdue: true, soon: false };
  }
  if (hours < 1) return { text: "Due within the hour", overdue: false, soon: true };
  if (hours < 24) return { text: `Due in ${plural(hours, "hour")}`, overdue: false, soon: hours <= 4 };
  const days = Math.round(hours / 24);
  return { text: `Due in ${plural(days, "day")}`, overdue: false, soon: false };
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function shortDay(value, now) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? "today"
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Counts for the summary strip, worked out from the tasks being shown (same rules as the server). */
export function countTasks(tasks, now = new Date()) {
  const counts = { total: 0, todo: 0, inProgress: 0, done: 0, overdue: 0 };
  for (const task of tasks || []) {
    counts.total += 1;
    if (task.status === "Done") counts.done += 1;
    else {
      if (task.status === "In Progress") counts.inProgress += 1;
      else counts.todo += 1;
      if (task.due_at && new Date(task.due_at) < now) counts.overdue += 1;
    }
  }
  return counts;
}

export function filterTasks(tasks, status = "All", category = "All") {
  return (tasks || []).filter(
    (task) => (status === "All" || task.status === status) && (category === "All" || task.category === category)
  );
}

/** The one button an agent needs next for a task, or null when nothing is left to do. */
export function nextStep(task) {
  if (task.status === "To Do") return { label: "Start", status: "In Progress" };
  if (task.status === "In Progress") return { label: "Mark done", status: "Done" };
  return { label: "Reopen", status: "To Do", quiet: true };
}

/** Value for an <input type="datetime-local"> to an ISO string (or "" when empty/invalid). */
export function localInputToIso(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

export function openTasks(tasks) {
  return (tasks || []).filter((task) => task.status !== "Done");
}
