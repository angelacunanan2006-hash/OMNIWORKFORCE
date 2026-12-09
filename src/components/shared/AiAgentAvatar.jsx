// Modern luminous enterprise AI Agent avatar.
// Renders cleanly at any size (18px toolbar, 24px dock, 32px chat, 56px hero).
export default function AiAgentAvatar({ thinking = false, className = "", style }) {
  return (
    <img
      src="/src/assets/images/ai_agent_avatar_1796817379536.jpg"
      alt=""
      aria-hidden="true"
      draggable={false}
      referrerPolicy="no-referrer"
      className={`${className}${thinking ? " ai-avatar-thinking" : ""}`.trim()}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        objectFit: "cover",
        borderRadius: "inherit",
        ...style,
      }}
    />
  );
}
