import AiAgentSideDock from "./AiAgentSideDock";

export default function WorkforceSideDock({
  open,
  onToggle,
  role,
  email,
  activeNav,
  authHeader,
  showToast,
  onNavigate,
}) {
  // When the user is already inside the full-screen AI Agent workspace,
  // keep a single unified AI Agent view without duplicating a side dock.
  if (activeNav === "ai-agent") {
    return null;
  }

  return (
    <AiAgentSideDock
      open={open}
      onToggle={onToggle}
      role={role}
      email={email}
      activeNav={activeNav}
      authHeader={authHeader}
      showToast={showToast}
      onExpandFull={() => onNavigate("ai-agent")}
      onNavigate={onNavigate}
    />
  );
}
