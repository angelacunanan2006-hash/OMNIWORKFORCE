import { motion } from "motion/react";
import { SPRING_SNAPPY, staggerContainer, staggerItem } from "../shared/MotionPrimitives";
import "../admin/AdminPortal.css";

export default function EmployeeDashboard({ email, navigate }) {
  return (
    <section className="admin-page">
      <div className="admin-page-heading">
        <div>
          <h1>Agent / Employee Dashboard</h1>
          <p>Welcome{email ? `, ${email}` : ""}. Access your payslips and team communication.</p>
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
