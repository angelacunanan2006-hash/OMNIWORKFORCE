import { useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import AiAgentAvatar from "../shared/AiAgentAvatar";
import { EASE_OUT, SPRING_SNAPPY } from "../shared/MotionPrimitives";

export default function TopNavbar({
  role,
  activeNavTitle,
  notifications,
  unreadNotifCount,
  notifDropdownOpen,
  setNotifDropdownOpen,
  toggleNotifDropdown,
  markNotifRead,
  markAllNotifsRead,
  logout,
  aiDockOpen,
  onToggleAiDock,
  hideAiToggle,
  onReturnHome,
  onOpenSecurity,
  menuExpanded = true,
  onToggleMenu,
}) {
  useEffect(() => {
    if (!notifDropdownOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setNotifDropdownOpen?.(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [notifDropdownOpen, setNotifDropdownOpen]);

  return (
    <header className="top-navbar">
      <div className="brand-cluster">
        {onToggleMenu && (
          <button
            type="button"
            className="menu-toggle-btn"
            onClick={onToggleMenu}
            aria-label={menuExpanded ? "Close menu" : "Open menu"}
            aria-expanded={menuExpanded}
            aria-controls="owf-sidebar"
            title={menuExpanded ? "Close menu" : "Open menu"}
          >
            <Icon>
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </Icon>
          </button>
        )}
        <button
          type="button"
          className="brand-home-btn"
          onClick={onReturnHome}
          title="Return to Dashboard"
        >
          <span className="brand-logo-circle">
            <img
              src="/assets/aistudio/Omni_Workforce_System_Presentation_Template.pptx_b57a1fb6.jpg"
              alt="OmniWorkforce logo"
              className="brand-logo-img"
            />
          </span>
          <span className="brand-title">OmniWorkforce</span>
        </button>
        {activeNavTitle && (
          <span className="nav-section-breadcrumb">{activeNavTitle}</span>
        )}
      </div>

      <div className="header-actions">
        <div className="portal-role-label">{role || "Active Session"}</div>

        {!hideAiToggle && onToggleAiDock && (
          <motion.button
            type="button"
            className={`top-ai-toggle-btn ${aiDockOpen ? "active" : ""}`}
            onClick={onToggleAiDock}
            aria-pressed={aiDockOpen}
            title={aiDockOpen ? "Hide AI Agent panel" : "Show AI Agent panel"}
            whileTap={{ scale: 0.96 }}
          >
            <span
              style={{
                width: 18,
                height: 18,
                borderRadius: 5,
                overflow: "hidden",
                display: "inline-flex",
                flexShrink: 0,
              }}
              aria-hidden="true"
            >
              <AiAgentAvatar />
            </span>
            <span>AI Agent</span>
          </motion.button>
        )}

        <motion.button
          type="button"
          className="notif-btn"
          onClick={toggleNotifDropdown}
          title="Notification Center"
          aria-expanded={notifDropdownOpen}
          whileTap={{ scale: 0.94 }}
        >
          <Icon>
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />
          </Icon>
          <AnimatePresence>
            {unreadNotifCount > 0 && (
              <motion.span
                key={unreadNotifCount}
                className="notif-badge"
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.4, opacity: 0 }}
                transition={SPRING_SNAPPY}
              >
                {unreadNotifCount}
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>

        <AnimatePresence>
          {notifDropdownOpen && (
            <motion.div
              className="notif-dropdown active"
              onClick={(event) => event.stopPropagation()}
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
            >
              <div className="notif-dropdown-header">
                <h4>Notification Center</h4>
                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    style={{
                      fontSize: "0.74rem",
                      color: "var(--primary)",
                      cursor: "pointer",
                      fontWeight: 600,
                      border: 0,
                      background: "transparent",
                    }}
                    onClick={markAllNotifsRead}
                  >
                    Mark all read
                  </button>
                )}
              </div>
              {notifications.length === 0 ? (
                <div
                  className="notif-item"
                  style={{
                    textAlign: "center",
                    color: "var(--text-muted)",
                    cursor: "default",
                  }}
                >
                  <div className="notif-desc">
                    You&apos;re all caught up — no notifications yet.
                  </div>
                </div>
              ) : (
                notifications.map((notification) => (
                  <div
                    key={notification.id}
                    className={`notif-item ${notification.unread ? "unread" : ""}`}
                    onClick={() => markNotifRead(notification.id)}
                  >
                    <div className="notif-title">{notification.title}</div>
                    <div className="notif-desc">{notification.desc}</div>
                  </div>
                ))
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {onOpenSecurity && (
          <motion.button
            type="button"
            className="notif-btn"
            onClick={onOpenSecurity}
            title="My security (two-step sign-in)"
            aria-label="My security"
            whileTap={{ scale: 0.94 }}
          >
            <Icon>
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="m9 12 2 2 4-4" />
            </Icon>
          </motion.button>
        )}

        <motion.button
          type="button"
          className="logout-btn"
          onClick={logout}
          whileTap={{ scale: 0.96 }}
        >
          Log out
        </motion.button>
      </div>
    </header>
  );
}
