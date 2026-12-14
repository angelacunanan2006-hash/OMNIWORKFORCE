import { useRef } from "react";
import Icon from "../shared/Icon";
import { AI_ACCEPT, AI_ATTACH_HINT, fileBadge, formatSize } from "../../utils/aiAttachmentRules";
import "./AiAttachmentTray.css";

/** The paperclip button with its hidden file picker. */
export function AiAttachButton({ onPick, disabled, compact = false }) {
  const inputRef = useRef(null);
  return (
    <>
      <button
        type="button"
        className={`ai-attach-btn ${compact ? "is-compact" : ""}`}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        aria-label="Attach files"
        title={AI_ATTACH_HINT}
      >
        <Icon style={{ width: compact ? 13 : 15, height: compact ? 13 : 15 }}>
          <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </Icon>
        {!compact && <span className="ai-attach-label">Attach</span>}
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={AI_ACCEPT}
        className="ai-attach-input"
        aria-label="Choose files to attach"
        tabIndex={-1}
        onChange={(event) => {
          onPick(event.target.files);
          event.target.value = ""; // the same file can be chosen again after removing it
        }}
      />
    </>
  );
}

/** Chips for the files waiting to be sent, plus the reason a file was refused. */
export default function AiAttachmentTray({ items, error, onRemove, disabled }) {
  if (!items.length && !error) return null;
  return (
    <div className="ai-attach-tray">
      {items.length > 0 && (
        <ul className="ai-attach-chips" aria-label="Files to send with your message">
          {items.map((item) => (
            <li key={item.id} className="ai-attach-chip">
              <span className="ai-attach-badge" aria-hidden="true">{fileBadge(item.name)}</span>
              <span className="ai-attach-name" title={item.name}>{item.name}</span>
              <span className="ai-attach-size">{formatSize(item.size)}</span>
              <button type="button" className="ai-attach-remove" disabled={disabled} onClick={() => onRemove(item.id)} aria-label={`Remove ${item.name}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="ai-attach-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Small read-only chips shown inside a sent message (name and size only: the file itself is not kept). */
export function SentAttachments({ attachments }) {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;
  return (
    <ul className="ai-sent-files" aria-label="Attached files">
      {attachments.map((file, index) => (
        <li key={`${file.name}-${index}`} className="ai-attach-chip is-sent" title="The file was read for this message and is not saved">
          <span className="ai-attach-badge" aria-hidden="true">{fileBadge(file.name)}</span>
          <span className="ai-attach-name">{file.name}</span>
          {file.size ? <span className="ai-attach-size">{formatSize(file.size)}</span> : null}
        </li>
      ))}
    </ul>
  );
}
