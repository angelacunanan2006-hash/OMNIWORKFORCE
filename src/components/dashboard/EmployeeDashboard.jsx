import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { adminApiRequest } from "../../hooks/useAdminRows";
import { dueInfo, openTasks } from "../../utils/taskFormat";
import { SPRING_SNAPPY, staggerContainer, staggerItem } from "../shared/MotionPrimitives";
import "../admin/AdminPortal.css";
import "../tasks/AgentTasksView.css";

export default function EmployeeDashboard({ email, navigate, authHeader }) {
  const [queue, setQueue] = useState({ loaded: false, tasks: [], summary: null });

  // The queue card is a convenience: if it cannot load, the rest of the dashboard still works.
  useEffect(() => {
    if (!authHeader) return undefined;
    let cancelled = false;
    adminApiRequest("/agent-tasks", authHeader)
      .then((data) => {
        if (!cancelled) setQueue({ loaded: true, tasks: data.tasks || [], summary: data.summary });
      })
      .catch(() => {
        if (!cancelled) setQueue({ loaded: true, tasks: [], summary: null });
      });
    return () => {
      cancelled = true;
    };
  }, [authHeader]);

  const nextUp = openTasks(queue.tasks).slice(0, 3);
  const openCount = queue.summary ? queue.summary.todo + queue.summary.inProgress : 0;

  return (
    <section className="admin-page">
      <div className="admin-page-heading">
        <div>
          <h1>Agent / Employee Dashboard</h1>
          <p>Welcome{email ? `, ${email}` : ""}. Work your task queue, check your payslips and stay in touch with your team.</p>
        </div>
      </div>
      <motion.div
        className="dashboard-grid"
        variants={staggerContainer}
        initial="hidden"
        animate="show"
      >
        <motion.section
          className="dash-card"
          variants={staggerItem}
          whileHover={{ y: -2 }}
          transition={SPRING_SNAPPY}
        >
          <h2>My Work Queue</h2>
          {!queue.loaded ? (
            <p>Loading your tasks…</p>
          ) : nextUp.length === 0 ? (
            <p>{queue.summary ? "Your queue is clear. New tasks from your team lead will show up here." : "Open your task list to see the work assigned to you."}</p>
          ) : (
            <>
              <p className="task-mini-counts">
                {openCount} open {openCount === 1 ? "task" : "tasks"}
                {queue.summary?.overdue ? ` · ${queue.summary.overdue} overdue` : ""}
              </p>
              <ul className="task-mini-list">
                {nextUp.map((task) => {
                  const due = dueInfo(task);
                  return (
                    <li key={task.id}>
                      <span title={task.title}>{task.title}</span>
                      <span className={due.overdue ? "task-due-late" : ""}>{due.text}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <motion.button
            className="btn-primary btn-small"
            type="button"
            onClick={() => navigate("employee-tasks")}
            whileTap={{ scale: 0.96 }}
          >
            Open My Tasks
          </motion.button>
        </motion.section>
        <motion.section
          className="dash-card"
          variants={staggerItem}
          whileHover={{ y: -2 }}
          transition={SPRING_SNAPPY}
        >
          <h2>My Payslip Details</h2>
          <p>View your paid payslips, pay periods, earnings, and deductions.</p>
          <motion.button
            className="btn-primary btn-small"
            type="button"
            onClick={() => navigate("employee-payslips")}
            whileTap={{ scale: 0.96 }}
          >
            View My Payslips
          </motion.button>
        </motion.section>
        <motion.section
          className="dash-card"
          variants={staggerItem}
          whileHover={{ y: -2 }}
          transition={SPRING_SNAPPY}
        >
          <h2>Team Messenger</h2>
          <p>Start or continue direct and group conversations with colleagues.</p>
          <motion.button
            className="btn-primary btn-small"
            type="button"
            onClick={() => navigate("employee-messenger")}
            whileTap={{ scale: 0.96 }}
          >
            Open Messenger
          </motion.button>
        </motion.section>
        <motion.section
          className="dash-card"
          variants={staggerItem}
          whileHover={{ y: -2 }}
          transition={SPRING_SNAPPY}
        >
          <h2>Department Email</h2>
          <p>Check your department inbox and send a message to another department.</p>
          <motion.button
            className="btn-primary btn-small"
            type="button"
            onClick={() => navigate("messages")}
            whileTap={{ scale: 0.96 }}
          >
            Open Email
          </motion.button>
        </motion.section>
      </motion.div>
    </section>
  );
}
