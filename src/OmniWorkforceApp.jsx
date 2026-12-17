import { Suspense, useEffect, useRef, useState } from "react";
import { lazyScreen } from "./utils/lazyScreen";
import ErrorBoundary from "./components/shared/ErrorBoundary";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import LoginView from "./components/auth/LoginView";
import PasswordRecoveryView from "./components/auth/PasswordRecoveryView";
import TopNavbar from "./components/layout/TopNavbar";
import Sidebar from "./components/layout/Sidebar";
import useSidebarMenu from "./components/layout/useSidebarMenu";
import ComposeModal from "./components/mail/ComposeModal";
import WorkforceSideDock from "./components/agent/WorkforceSideDock";
import { AiAgentSessionProvider } from "./components/agent/AiAgentSessionContext";
import Toast from "./components/shared/Toast";
import { EASE_OUT, pageVariants } from "./components/shared/MotionPrimitives";
import useAuth from "./hooks/useAuth";
import useNotifications from "./hooks/useNotifications";
import useToasts from "./hooks/useToasts";
import useEmails from "./hooks/useEmails";
import useMainBoard from "./hooks/useMainBoard";
import useSocket from "./hooks/useSocket";
import { ROLES, ALL_ROLES } from "./constants/roles";

// Screens load on demand, so the first page (sign-in) downloads a small script instead of the
// whole workspace. Each screen is fetched the first time someone opens it.
const ReferralDashboard = lazyScreen(() => import("./components/dashboard/ReferralDashboard"));
const ApplicantsView = lazyScreen(() => import("./components/dashboard/ApplicantsView"));
const HRDashboard = lazyScreen(() => import("./components/dashboard/HRDashboard"));
const RecruitmentDashboard = lazyScreen(() => import("./components/dashboard/RecruitmentDashboard"));
const EmployeeDashboard = lazyScreen(() => import("./components/dashboard/EmployeeDashboard"));
const AdminDashboard = lazyScreen(() => import("./components/dashboard/AdminDashboard"));
const AgentTasksView = lazyScreen(() => import("./components/tasks/AgentTasksView"));
const AtsPipeline = lazyScreen(() => import("./components/ats/AtsPipeline"));
const OwnPayslips = lazyScreen(() => import("./components/payroll/OwnPayslips"));
const MainBoard = lazyScreen(() => import("./components/mainboard/MainBoard"));
const AnalyticsDashboard = lazyScreen(() => import("./components/analytics/AnalyticsDashboard"));
const AuditLogView = lazyScreen(() => import("./components/security/AuditLogView"));
const SecurityModal = lazyScreen(() => import("./components/security/SecurityModal"));
const GmailPanel = lazyScreen(() => import("./components/mail/GmailPanel"));
const AiAgentWorkspace = lazyScreen(() => import("./components/agent/AiAgentWorkspace"));
const HumanAgentWorkspace = lazyScreen(() => import("./components/agent/HumanAgentWorkspace"));
const loadAdminPortal = () => import("./components/admin/AdminPortal");
const AdminAtsSync = lazyScreen(loadAdminPortal, "AdminAtsSync");
const AdminHrDashboard = lazyScreen(loadAdminPortal, "AdminHrDashboard");
const AdminPayrollDashboard = lazyScreen(loadAdminPortal, "AdminPayrollDashboard");
const AdminTeamMessenger = lazyScreen(loadAdminPortal, "AdminTeamMessenger");
const AdminUsersPage = lazyScreen(loadAdminPortal, "AdminUsersPage");

// Which screen is open is kept for this browser tab only, so a page refresh returns to the same screen.
// It is saved with the account's email and role and used only for that same account.
const NAV_STORAGE_KEY = "owf_nav";

function readSavedNav() {
	try {
		const saved = JSON.parse(window.sessionStorage.getItem(NAV_STORAGE_KEY) || "null");
		return saved && typeof saved === "object" ? saved : null;
	} catch {
		return null;
	}
}

function ViewFallback() {
	return (
		<div role="status" aria-live="polite" style={{ padding: "48px 16px", textAlign: "center", color: "var(--text-muted, #5b6b82)" }}>
			Loading…
		</div>
	);
}

export default function OmniWorkforceApp() {
	const { toasts, showToast } = useToasts();
	const [activeNav, setActiveNav] = useState("main-dash");
	const [activeSubTab, setActiveSubTab] = useState("dashboard-view");
	const [composeOpen, setComposeOpen] = useState(false);
	const [securityOpen, setSecurityOpen] = useState(false);
	const [composeRecipientRole, setComposeRecipientRole] = useState("");
	// One person (private message / reply); empty means the whole department.
	const [composeRecipientUserId, setComposeRecipientUserId] = useState("");
	const [composeRecipientUserLabel, setComposeRecipientUserLabel] = useState("");
	// The message being answered, so "Draft with AI" can write a fitting reply (null for a new email).
	const [composeReplyContext, setComposeReplyContext] = useState(null);
	const [composeSubject, setComposeSubject] = useState("");
	const [composeBody, setComposeBody] = useState("");
	const [composeAttachments, setComposeAttachments] = useState([]);
	const [composeSending, setComposeSending] = useState(false);
	const [pendingHumanTicketId, setPendingHumanTicketId] = useState("");
	const [aiDockOpen, setAiDockOpen] = useState(() =>
		typeof window !== "undefined" ? window.innerWidth >= 1240 : true
	);
	const [passwordResetToken, setPasswordResetToken] = useState(
		() => new URLSearchParams(window.location.search).get("resetToken") || ""
	);
	const auth = useAuth(
		showToast,
		() => setActiveNav("main-dash"),
		(user) => {
			// A page refresh with a sign-in that is still valid: open the same screen again.
			const saved = readSavedNav();
			if (saved && saved.email === user.email && saved.role === user.role && typeof saved.nav === "string") {
				setActiveNav(saved.nav);
				if (typeof saved.sub === "string") setActiveSubTab(saved.sub);
			}
		}
	);
	useEffect(() => {
		if (!auth.loggedIn) return;
		try {
			window.sessionStorage.setItem(
				NAV_STORAGE_KEY,
				JSON.stringify({ email: auth.loggedInEmail, role: auth.role, nav: activeNav, sub: activeSubTab })
			);
		} catch {
			// Storage can be unavailable (private mode): the person lands on the dashboard after a refresh.
		}
	}, [auth.loggedIn, auth.loggedInEmail, auth.role, activeNav, activeSubTab]);
	const sidebarMenu = useSidebarMenu();
	const { socket, connected: socketConnected } = useSocket(auth.token);
	// Without a live connection a notice about new mail also fetches the inbox (set below, once `emails` exists).
	const onFreshNotification = useRef(() => {});
	const notificationsState = useNotifications(auth.token, auth.authHeader, socket, showToast, {
		socketConnected,
		onFresh: (notification) => onFreshNotification.current(notification),
	});
	const emails = useEmails(auth.token, auth.authHeader, socket, auth.role, showToast);
	useEffect(() => {
		onFreshNotification.current = (notification) => {
			if (notification.title === "New email") emails.refreshInbox();
		};
	}, [emails.refreshInbox]);
	const board = useMainBoard(auth.token, auth.authHeader, socket, showToast);
	const switchNavTab = (tab) => {
		setActiveNav(tab);
		if (tab === "messages") emails.setEmailFolder("inbox");
	};
	const handleSendEmail = async () => {
		if (composeSending) return;
		setComposeSending(true);
		try {
			const sent = await emails.sendEmail({
				recipientRole: composeRecipientRole,
				recipientUserId: composeRecipientUserId,
				recipientLabel: composeRecipientUserLabel,
				subject: composeSubject.trim(),
				body: composeBody.trim(),
				attachments: composeAttachments,
			});
			if (!sent) return;
			setComposeOpen(false);
			setComposeRecipientRole("");
			setComposeRecipientUserId("");
			setComposeRecipientUserLabel("");
			setComposeReplyContext(null);
			setComposeSubject("");
			setComposeBody("");
			setComposeAttachments([]);
		} finally {
			setComposeSending(false);
		}
	};
	const copyLink = (url) => navigator.clipboard?.writeText(url).then(
		() => showToast("Referral link copied to clipboard!"),
		() => showToast("Referral link copied to clipboard!")
	);
	const logout = () => {
		setSecurityOpen(false);
		auth.logout();
		setActiveNav("main-dash");
		setActiveSubTab("dashboard-view");
	};
	const closePasswordRecovery = () => {
		window.history.replaceState({}, document.title, window.location.pathname);
		setPasswordResetToken("");
	};
	const subTabsVisible = activeNav === "main-dash"
		&& auth.role !== ROLES.ADMIN
		&& auth.role !== ROLES.RECRUITERS_HR
		&& auth.role !== ROLES.RECRUITMENT
		&& auth.role !== ROLES.PAYROLL
		&& auth.role !== ROLES.EMPLOYEE;
	const activeViewKey = `${auth.role || "guest"}-${activeNav}-${activeNav === "main-dash" ? activeSubTab : "view"}`;

	const navTitleMap = {
		"main-dash": "Dashboard",
		"admin-users": "Users & Profiles",
		"hr-users": "Users & Profiles",
		"admin-hr": "HR & Recruiters",
		"hr-candidates": "HR & Recruiters",
		"admin-payroll": "Payroll Officers",
		"admin-ats": "ATS & Payroll Sync",
		"ats-pipeline": "ATS & Payroll Sync",
		"hr-payslips": "Own Payslip",
		"recruitment-payslips": "Own Payslip",
		"employee-payslips": "Own Payslip",
		"employee-tasks": "My Tasks",
		"recruitment-tasks": "My Tasks",
		"payroll-tasks": "My Tasks",
		"admin-tasks": "Team Tasks",
		"hr-tasks": "Team Tasks",
		"main-board": "Main Board",
		"messages": "Department Mail",
		"admin-messenger": "Team Messenger",
		"hr-messenger": "Team Messenger",
		"recruitment-messenger": "Team Messenger",
		"payroll-messenger": "Team Messenger",
		"employee-messenger": "Team Messenger",
		"analytics": "Data & AI Analytics",
		"admin-audit": "Security Audit Log",
		"ai-agent": "AI Assistant",
		"human-agent": "Live Human Support",
	};
	const activeNavTitle = navTitleMap[activeNav] || "Workspace";

	return (
		<MotionConfig reducedMotion="user">
			<div
				style={{ minHeight: "100vh" }}
				onClick={() => notificationsState.notifDropdownOpen && notificationsState.setNotifDropdownOpen(false)}
			>
				<div className="owf">
					<AnimatePresence mode="wait">
						{!auth.loggedIn && auth.restoring ? (
							<motion.div
								key="restoring"
								role="status"
								aria-live="polite"
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								exit={{ opacity: 0 }}
								transition={{ duration: 0.2, ease: EASE_OUT }}
								style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "var(--text-muted, #5b6b82)" }}
							>
								Restoring your session…
							</motion.div>
						) : !auth.loggedIn ? (
							<motion.div
								key={passwordResetToken ? "recovery" : "login"}
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								exit={{ opacity: 0 }}
								transition={{ duration: 0.2, ease: EASE_OUT }}
							>
								{passwordResetToken ? (
									<PasswordRecoveryView token={passwordResetToken} onBack={closePasswordRecovery} />
								) : (
									<LoginView {...auth} />
								)}
							</motion.div>
						) : (
							<AiAgentSessionProvider
								email={auth.loggedInEmail}
								role={auth.role}
								authHeader={auth.authHeader}
								showToast={showToast}
								onNavigate={switchNavTab}
							>
								<motion.div
									key="workspace"
									id="appView"
									initial={{ opacity: 0 }}
									animate={{ opacity: 1 }}
									exit={{ opacity: 0 }}
									transition={{ duration: 0.22, ease: EASE_OUT }}
								>
								<TopNavbar
									role={auth.role}
									activeNavTitle={activeNavTitle}
									{...notificationsState}
									toggleNotifDropdown={(event) => {
										event.stopPropagation();
										notificationsState.setNotifDropdownOpen((open) => !open);
									}}
									logout={logout}
									onOpenSecurity={() => setSecurityOpen(true)}
									menuExpanded={sidebarMenu.expanded}
									onToggleMenu={sidebarMenu.toggle}
									aiDockOpen={aiDockOpen}
									onToggleAiDock={() => setAiDockOpen((open) => !open)}
									hideAiToggle={activeNav === "ai-agent"}
									onReturnHome={() => {
										notificationsState.setNotifDropdownOpen(false);
										switchNavTab("main-dash");
									}}
								/>
								<div className="app-body">
									<Sidebar
										role={auth.role}
										activeNav={activeNav}
										switchNavTab={switchNavTab}
										email={auth.loggedInEmail}
										onLogout={logout}
										expanded={sidebarMenu.expanded}
										isPhone={sidebarMenu.isPhone}
										onCloseDrawer={sidebarMenu.closeDrawer}
									/>
									<main className="main-content">
										<AnimatePresence mode="wait">
											<motion.div
												key={activeViewKey}
												variants={pageVariants}
												initial="initial"
												animate="animate"
												exit="exit"
											>
												<ErrorBoundary inline resetKey={activeViewKey}>
												<Suspense fallback={<ViewFallback />}>
												{activeNav === "main-dash" && (
													<>
														{subTabsVisible && (
															<div className="sub-tabs">
																<button className={`sub-tab-btn ${activeSubTab === "dashboard-view" ? "active" : ""}`} onClick={() => setActiveSubTab("dashboard-view")}>Dashboard</button>
																<button className={`sub-tab-btn ${activeSubTab === "applicants-view" ? "active" : ""}`} onClick={() => setActiveSubTab("applicants-view")}>My Applicants</button>
															</div>
														)}
														{auth.role === ROLES.ADMIN && <AdminDashboard authHeader={auth.authHeader} showToast={showToast} role={auth.role} />}
														{auth.role === ROLES.RECRUITERS_HR && <RecruitmentDashboard authHeader={auth.authHeader} showToast={showToast} role={auth.role} />}
														{auth.role === ROLES.RECRUITMENT && <RecruitmentDashboard authHeader={auth.authHeader} showToast={showToast} role={auth.role} />}
														{auth.role === ROLES.PAYROLL && <AdminPayrollDashboard authHeader={auth.authHeader} showToast={showToast} />}
														{auth.role === ROLES.EMPLOYEE && <EmployeeDashboard email={auth.loggedInEmail} navigate={switchNavTab} authHeader={auth.authHeader} />}
														{auth.role !== ROLES.ADMIN && auth.role !== ROLES.RECRUITERS_HR && auth.role !== ROLES.RECRUITMENT && auth.role !== ROLES.PAYROLL && auth.role !== ROLES.EMPLOYEE && activeSubTab === "dashboard-view" && <ReferralDashboard copyLink={copyLink} />}
														{auth.role !== ROLES.ADMIN && auth.role !== ROLES.RECRUITERS_HR && auth.role !== ROLES.RECRUITMENT && auth.role !== ROLES.PAYROLL && auth.role !== ROLES.EMPLOYEE && activeSubTab === "applicants-view" && <ApplicantsView showToast={showToast} />}
													</>
												)}
												{activeNav === "admin-users" && auth.role === ROLES.ADMIN && (
													<AdminUsersPage
														authHeader={auth.authHeader}
														showToast={showToast}
														currentRole={auth.role}
														currentEmail={auth.loggedInEmail}
													/>
												)}
												{activeNav === "hr-users" && auth.role === ROLES.RECRUITERS_HR && (
													<AdminUsersPage
														authHeader={auth.authHeader}
														showToast={showToast}
														currentRole={auth.role}
														currentEmail={auth.loggedInEmail}
														heading="Users & Profiles Directory"
														description="Browse staff accounts across the organization."
													/>
												)}
												{activeNav === "hr-candidates" && auth.role === ROLES.RECRUITERS_HR && <HRDashboard authHeader={auth.authHeader} showToast={showToast} role={auth.role} />}
												{activeNav === "hr-payslips" && auth.role === ROLES.RECRUITERS_HR && <OwnPayslips authHeader={auth.authHeader} showToast={showToast} />}
												{activeNav === "hr-messenger" && auth.role === ROLES.RECRUITERS_HR && (
													<AdminTeamMessenger
														authHeader={auth.authHeader}
														loggedInEmail={auth.loggedInEmail}
														socket={socket}
													/>
												)}
												{activeNav === "recruitment-payslips" && auth.role === ROLES.RECRUITMENT && <OwnPayslips authHeader={auth.authHeader} showToast={showToast} />}
												{activeNav === "recruitment-messenger" && auth.role === ROLES.RECRUITMENT && (
													<AdminTeamMessenger
														authHeader={auth.authHeader}
														loggedInEmail={auth.loggedInEmail}
														socket={socket}
														colleaguesPath="/conversations/colleagues"
													/>
												)}
												{activeNav === "employee-tasks" && auth.role === ROLES.EMPLOYEE && (
													<AgentTasksView role={auth.role} authHeader={auth.authHeader} showToast={showToast} socket={socket} />
												)}
												{activeNav === "recruitment-tasks" && auth.role === ROLES.RECRUITMENT && (
													<AgentTasksView role={auth.role} authHeader={auth.authHeader} showToast={showToast} socket={socket} />
												)}
												{activeNav === "payroll-tasks" && auth.role === ROLES.PAYROLL && (
													<AgentTasksView role={auth.role} authHeader={auth.authHeader} showToast={showToast} socket={socket} />
												)}
												{activeNav === "admin-tasks" && auth.role === ROLES.ADMIN && (
													<AgentTasksView role={auth.role} authHeader={auth.authHeader} showToast={showToast} socket={socket} />
												)}
												{activeNav === "hr-tasks" && auth.role === ROLES.RECRUITERS_HR && (
													<AgentTasksView role={auth.role} authHeader={auth.authHeader} showToast={showToast} socket={socket} />
												)}
												{activeNav === "employee-payslips" && auth.role === ROLES.EMPLOYEE && <OwnPayslips authHeader={auth.authHeader} showToast={showToast} />}
												{activeNav === "employee-messenger" && auth.role === ROLES.EMPLOYEE && (
													<AdminTeamMessenger
														authHeader={auth.authHeader}
														loggedInEmail={auth.loggedInEmail}
														socket={socket}
														colleaguesPath="/conversations/colleagues"
													/>
												)}
												{activeNav === "admin-payroll" && auth.role === ROLES.ADMIN && <AdminPayrollDashboard authHeader={auth.authHeader} showToast={showToast} />}
												{activeNav === "admin-hr" && auth.role === ROLES.ADMIN && <AdminHrDashboard authHeader={auth.authHeader} showToast={showToast} />}
												{activeNav === "admin-ats" && auth.role === ROLES.ADMIN && <AdminAtsSync authHeader={auth.authHeader} showToast={showToast} />}
												{activeNav === "admin-messenger" && auth.role === ROLES.ADMIN && (
													<AdminTeamMessenger
														authHeader={auth.authHeader}
														loggedInEmail={auth.loggedInEmail}
														socket={socket}
													/>
												)}
												{activeNav === "payroll-messenger" && auth.role === ROLES.PAYROLL && (
													<AdminTeamMessenger
														authHeader={auth.authHeader}
														loggedInEmail={auth.loggedInEmail}
														socket={socket}
														colleaguesPath="/conversations/colleagues"
													/>
												)}
												{activeNav === "main-board" && (
													<MainBoard
														{...board}
														role={auth.role}
														authHeader={auth.authHeader}
														showToast={showToast}
														onOpenAnalytics={() => switchNavTab("analytics")}
													/>
												)}
												{activeNav === "admin-audit" && auth.role === ROLES.ADMIN && (
													<AuditLogView authHeader={auth.authHeader} />
												)}
												{activeNav === "analytics" && (
													<AnalyticsDashboard
														authHeader={auth.authHeader}
														role={auth.role}
														showToast={showToast}
													/>
												)}
												{activeNav === "messages" && (
													<GmailPanel
														role={auth.role}
														emailFolder={emails.emailFolder}
														setEmailFolder={emails.setEmailFolder}
														emails={emails.emails}
														inboxUnreadCount={emails.inboxUnreadCount}
														starredCount={emails.starredCount}
														emailHandleDisplay={emails.emailHandleDisplay}
														openEmail={emails.openEmail}
														toggleStar={emails.toggleStar}
														downloadAttachment={emails.downloadAttachment}
														fetchAttachmentBlobUrl={emails.fetchAttachmentBlobUrl}
														openComposeModal={() => {
															setComposeRecipientUserId("");
															setComposeRecipientUserLabel("");
															setComposeReplyContext(null);
															setComposeAttachments([]);
															setComposeOpen(true);
														}}
														onReplyEmail={(email) => {
															// A reply goes only to the person who wrote the message, so only the two of them see it.
															setComposeRecipientRole(email.replyRole || "");
															setComposeRecipientUserId(email.replyUserId || "");
															setComposeRecipientUserLabel(email.replyName || "");
															setComposeReplyContext(
																email.folder === "sent"
																	? null
																	: { from: email.senderEmail || email.sender, subject: email.subject, body: email.body }
															);
															setComposeSubject(
																email.subject?.toLowerCase().startsWith("re:")
																	? email.subject
																	: `Re: ${email.subject || ""}`
															);
															setComposeBody("");
															setComposeAttachments([]);
															setComposeOpen(true);
														}}
													/>
												)}
												{activeNav === "ats-pipeline" && <AtsPipeline authHeader={auth.authHeader} showToast={showToast} />}
												{activeNav === "ai-agent" && (
													<AiAgentWorkspace
														role={auth.role}
														email={auth.loggedInEmail}
														authHeader={auth.authHeader}
														showToast={showToast}
														onNavigate={switchNavTab}
														onEscalateToHuman={(ticketId) => {
															setPendingHumanTicketId(String(ticketId || ""));
															setActiveNav("human-agent");
														}}
													/>
												)}
												{activeNav === "human-agent" && (
													<HumanAgentWorkspace
														role={auth.role}
														email={auth.loggedInEmail}
														authHeader={auth.authHeader}
														socket={socket}
														showToast={showToast}
														initialTicketId={pendingHumanTicketId}
														onClearInitialTicket={() => setPendingHumanTicketId("")}
													/>
												)}
												</Suspense>
												</ErrorBoundary>
											</motion.div>
										</AnimatePresence>
									</main>
									<WorkforceSideDock
										open={aiDockOpen}
										onToggle={() => setAiDockOpen((open) => !open)}
										role={auth.role}
										email={auth.loggedInEmail}
										activeNav={activeNav}
										authHeader={auth.authHeader}
										socket={socket}
										showToast={showToast}
										onNavigate={switchNavTab}
										onEscalateToHuman={(ticketId) => {
											setPendingHumanTicketId(String(ticketId || ""));
											setActiveNav("human-agent");
										}}
									/>
								</div>
							</motion.div>
							</AiAgentSessionProvider>
						)}
					</AnimatePresence>
					<ComposeModal
						open={composeOpen}
						roles={ALL_ROLES}
						recipientRole={composeRecipientRole}
						setRecipientRole={setComposeRecipientRole}
						onDraftWithAi={emails.draftWithAi}
						replyContext={composeReplyContext}
						people={emails.people}
						recipientUserId={composeRecipientUserId}
						recipientUserLabel={composeRecipientUserLabel}
						setRecipientUserId={(id) => {
							setComposeRecipientUserId(id);
							if (!id) setComposeRecipientUserLabel("");
						}}
						subject={composeSubject}
						setSubject={setComposeSubject}
						body={composeBody}
						setBody={setComposeBody}
						attachments={composeAttachments}
						setAttachments={setComposeAttachments}
						sending={composeSending}
						showToast={showToast}
						onClose={() => {
							setComposeOpen(false);
							setComposeAttachments([]);
						}}
						onSend={handleSendEmail}
					/>
					{securityOpen && auth.loggedIn && (
						<ErrorBoundary
							quiet
							onError={(message) => {
								showToast(message);
								setSecurityOpen(false);
							}}
						>
							<Suspense fallback={null}>
								<SecurityModal
									authHeader={auth.authHeader}
									account={auth.loggedInEmail}
									onClose={() => setSecurityOpen(false)}
									showToast={showToast}
									onSignedOutEverywhere={logout}
								/>
							</Suspense>
						</ErrorBoundary>
					)}
					<Toast toasts={toasts} />
				</div>
			</div>
		</MotionConfig>
	);
}
