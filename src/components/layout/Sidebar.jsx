import { motion } from "motion/react";
import Icon from "../shared/Icon";
import { SPRING_SNAPPY } from "../shared/MotionPrimitives";
import { ROLES } from "../../constants/roles";

export default function Sidebar({
	role,
	activeNav,
	switchNavTab,
	compact = false,
	email = "",
	onLogout,
	expanded = true,
	isPhone = false,
	onCloseDrawer,
}) {
	const asRail = !expanded;
	const asDrawer = expanded && isPhone;
	const item = (id, label, icon) => {
		const isActive = activeNav === id;
		return (
			<motion.button
				type="button"
				className={`nav-item ${isActive ? "active" : ""}`}
				onClick={() => {
					switchNavTab(id);
					onCloseDrawer?.();
				}}
				whileTap={{ scale: 0.985 }}
				transition={{ duration: 0.12 }}
				title={label}
				aria-label={label}
				aria-current={isActive ? "page" : undefined}
				key={id}
			>
				{isActive && (
					<motion.span
						layoutId="owf-sidebar-active-bg"
						className="nav-item-active-bg"
						transition={SPRING_SNAPPY}
						aria-hidden="true"
					/>
				)}
				<Icon>{icon}</Icon>
				<span>{label}</span>
			</motion.button>
		);
	};
	const section = (label) => (
		<div className="nav-section-label" role="presentation" key={`section-${label}`}>
			{label}
		</div>
	);
	const dashboardIcon = <><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /></>;
	const feedIcon = <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />;
	const mailIcon = <><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></>;
	const atsIcon = <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /></>;
	const usersIcon = <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>;
	const payrollIcon = <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 8h10M7 12h4M7 16h6" /></>;
	const agentIcon = <><rect x="3" y="11" width="18" height="10" rx="2" /><circle cx="12" cy="5" r="2" /><path d="M12 7v4" /><line x1="8" y1="16" x2="8" y2="16" /><line x1="16" y1="16" x2="16" y2="16" /></>;
	const humanAgentIcon = <><path d="M3 18v-6a9 9 0 0 1 18 0v6" /><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" /></>;
	const tasksIcon = <><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></>;
	const auditIcon = <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12h6M9 16h4" /></>;
	const analyticsIcon = <><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></>;

	return (
		<div className="sidebar-slot">
			{asDrawer && <div className="sidebar-backdrop" onClick={onCloseDrawer} aria-hidden="true" />}
			<aside
				id="owf-sidebar"
				className={`sidebar ${compact ? "compact" : ""} ${asRail ? "is-rail" : ""} ${asDrawer ? "is-drawer" : ""}`}
				aria-label="Workspace navigation"
			>
			{role === ROLES.ADMIN ? (
				<>
					{section("Operations")}
					{item("main-dash", "Recruitment Dashboard", dashboardIcon)}
					{item("admin-users", "Users & Profiles Directory", usersIcon)}
					{item("admin-hr", "Recruiters & HR Dashboard", usersIcon)}
					{item("admin-payroll", "Payroll Officers Dashboard", payrollIcon)}
					{item("admin-ats", "ATS & Payroll Sync", atsIcon)}
					{item("admin-tasks", "Team Tasks", tasksIcon)}
					{section("Communication")}
					{item("main-board", "Main Board Feed", feedIcon)}
					{item("messages", "Department Email", mailIcon)}
					{item("admin-messenger", "Team Messenger", mailIcon)}
					{section("Insights & Support")}
					{item("analytics", "Data & AI Analytics", analyticsIcon)}
					{item("admin-audit", "Security Audit Log", auditIcon)}
					{item("ai-agent", "AI Agent", agentIcon)}
					{item("human-agent", "Human Agent", humanAgentIcon)}
				</>
			) : (
				<>
					{section("Workspace")}
					{item("main-dash", role === ROLES.RECRUITERS_HR ? "Recruitment Dashboard" : role ? `${role} Dashboard` : "Dashboard", dashboardIcon)}
					{role === ROLES.EMPLOYEE && item("employee-tasks", "My Tasks", tasksIcon)}
					{role === ROLES.RECRUITMENT && item("recruitment-tasks", "My Tasks", tasksIcon)}
					{role === ROLES.PAYROLL && item("payroll-tasks", "My Tasks", tasksIcon)}
					{role === ROLES.RECRUITERS_HR && item("hr-users", "Users & Profiles Directory", usersIcon)}
					{role === ROLES.RECRUITERS_HR && item("hr-candidates", "HR & Recruiters Dashboard", usersIcon)}
					{role === ROLES.RECRUITERS_HR && item("hr-tasks", "Team Tasks", tasksIcon)}
					{role === ROLES.RECRUITERS_HR && item("hr-payslips", "Own Payslip", payrollIcon)}
					{role === ROLES.RECRUITMENT && item("recruitment-payslips", "Own Payslip", payrollIcon)}
					{role === ROLES.PAYROLL && item("ats-pipeline", "ATS & Payroll Sync", atsIcon)}
					{role === ROLES.EMPLOYEE && item("employee-payslips", "Own Payslip Details", payrollIcon)}
					{section("Communication")}
					{item("main-board", "Main Board Feed", feedIcon)}
					{item("messages", "Department Email", mailIcon)}
					{role === ROLES.RECRUITERS_HR && item("hr-messenger", "Team Messenger", mailIcon)}
					{role === ROLES.RECRUITMENT && item("recruitment-messenger", "Team Messenger", mailIcon)}
					{role === ROLES.PAYROLL && item("payroll-messenger", "Team Messenger", mailIcon)}
					{role === ROLES.EMPLOYEE && item("employee-messenger", "Team Messenger", mailIcon)}
					{section("Insights & Support")}
					{item("analytics", "Data & AI Analytics", analyticsIcon)}
					{item("ai-agent", "AI Agent", agentIcon)}
					{item("human-agent", "Human Agent", humanAgentIcon)}
				</>
			)}
				{(email || onLogout) && (
					<div className="sidebar-account">
						{role && (
							<div className="sidebar-workspace">
								<span className="sidebar-workspace-label">Workspace</span>
								<span className="sidebar-workspace-value">{role}</span>
							</div>
						)}
						<div className="sidebar-user">
							<span className="sidebar-avatar" aria-hidden="true">
								{(email || role || "?").trim().charAt(0).toUpperCase()}
							</span>
							<span className="sidebar-user-email" title={email}>
								{email}
							</span>
							{onLogout && (
								<button type="button" className="sidebar-logout" onClick={onLogout} title="Log out" aria-label="Log out of this account">
									<Icon>
										<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
										<polyline points="16 17 21 12 16 7" />
										<line x1="21" y1="12" x2="9" y2="12" />
									</Icon>
								</button>
							)}
						</div>
					</div>
				)}
			</aside>
		</div>
	);
}
