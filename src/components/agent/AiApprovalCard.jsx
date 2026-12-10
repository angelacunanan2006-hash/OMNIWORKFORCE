import "./AiApprovalCard.css";

/**
 * Confirm / Cancel card for an AI assistant action that needs the person's go-ahead.
 * The wording comes from the server (not from the AI model), and the buttons only send the card's id.
 */
export default function AiApprovalCard({ approval, onDecide }) {
  if (!approval) return null;
  const expiredByClock = approval.state === "pending" && approval.expiresAt && Date.parse(approval.expiresAt) < Date.now();
  const state = expiredByClock ? "expired" : approval.state;
  const lines = Array.isArray(approval.lines) ? approval.lines : [];

  return (
    <div className={`ai-approval-card is-${state}`} role="group" aria-label="Approval needed">
      <p className="ai-approval-kicker">{state === "pending" || state === "working" ? "Waiting for you. Nothing has changed yet." : "Approval"}</p>
      <p className="ai-approval-summary">{approval.summary}</p>
      {lines.length > 0 && (
        <ul className="ai-approval-lines">
          {lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}

      {(state === "pending" || state === "working") && (
        <div className="ai-approval-buttons">
          <button type="button" className="ai-approval-confirm" disabled={state === "working"} onClick={() => onDecide?.(approval.id, "approve")}>
            {state === "working" ? "Working…" : "Confirm"}
          </button>
          <button type="button" className="ai-approval-cancel" disabled={state === "working"} onClick={() => onDecide?.(approval.id, "decline")}>
            Cancel
          </button>
        </div>
      )}
      {state === "done" && (
        <p className="ai-approval-result" role="status">
          Done. {approval.resultSummary || approval.resultLabel}
        </p>
      )}
      {state === "cancelled" && (
        <p className="ai-approval-result" role="status">
          Cancelled. Nothing was changed.
        </p>
      )}
      {state === "failed" && (
        <p className="ai-approval-result is-problem" role="alert">
          Not done. {approval.resultSummary || approval.resultLabel || "Something went wrong."}
        </p>
      )}
      {state === "expired" && (
        <p className="ai-approval-result is-problem" role="alert">
          This request expired. Nothing was changed. Ask the assistant again.
        </p>
      )}
      {state === "used" && (
        <p className="ai-approval-result is-problem" role="alert">
          This request was already used or cancelled.
        </p>
      )}
      {state === "error" && (
        <p className="ai-approval-result is-problem" role="alert">
          {approval.resultSummary || "Could not reach the server. Nothing was changed. Try again."}
        </p>
      )}
    </div>
  );
}
