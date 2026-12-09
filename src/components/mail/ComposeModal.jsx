import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import { EASE_OUT } from "../shared/MotionPrimitives";
import { formatFileSize } from "../../utils/mapEmail";

const MAX_ATTACHMENTS = 5;
const MAX_FILE_BYTES = 2.5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;

const ACCEPTED_EXTENSIONS = ".pdf,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.gif";

const ALLOWED_EXTENSIONS = new Set([
  "pdf",
  "txt",
  "csv",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
]);

function getExtension(filename = "") {
  const parts = String(filename).split(".");
  return parts.length > 1 ? parts.pop().toLowerCase() : "";
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export default function ComposeModal({
  open,
  roles,
  recipientRole,
  setRecipientRole,
  subject,
  setSubject,
  body,
  setBody,
  attachments = [],
  setAttachments,
  sending = false,
  showToast,
  onClose,
  onSend,
}) {
  const fileInputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const canSend = Boolean(recipientRole && subject.trim() && body.trim() && !sending);

  const addFiles = async (fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length || !setAttachments) return;

    const currentTotal = attachments.reduce((sum, item) => sum + Number(item.size || 0), 0);
    let runningTotal = currentTotal;
    const nextItems = [];

    for (const file of incoming) {
      if (attachments.length + nextItems.length >= MAX_ATTACHMENTS) {
        showToast?.(`You can attach up to ${MAX_ATTACHMENTS} files per email.`);
        break;
      }

      const ext = getExtension(file.name);
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        showToast?.(`"${file.name}" is not a supported file type.`);
        continue;
      }

      if (file.size === 0) {
        showToast?.(`"${file.name}" is empty.`);
        continue;
      }

      if (file.size > MAX_FILE_BYTES) {
        showToast?.(`"${file.name}" exceeds the 2.5 MB file limit.`);
        continue;
      }

      if (runningTotal + file.size > MAX_TOTAL_BYTES) {
        showToast?.("Total attachments cannot exceed 4 MB per email.");
        break;
      }

      try {
        const dataUrl = await readFileAsDataUrl(file);
        runningTotal += file.size;
        nextItems.push({
          localId: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          mime_type: file.type || "",
          size: file.size,
          dataUrl,
        });
      } catch {
        showToast?.(`Could not read "${file.name}".`);
      }
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems]);
    }
  };

  const handleFileChange = async (event) => {
    await addFiles(event.target.files);
    event.target.value = "";
  };

  const handleRemoveAttachment = (localId) => {
    setAttachments?.((prev) => prev.filter((item) => item.localId !== localId));
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setDragging(false);
    await addFiles(event.dataTransfer?.files);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className={`compose-modal active ${dragging ? "is-dragging" : ""}`}
          role="dialog"
          aria-label="New Department Message"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 18, scale: 0.97 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
          style={{ transformOrigin: "bottom right" }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!dragging) setDragging(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setDragging(false);
            }
          }}
          onDrop={handleDrop}
        >
          <div className="compose-header">
            <div className="compose-header-title">
              <Icon style={{ width: 15, height: 15 }}>
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                <polyline points="22,6 12,13 2,6" />
              </Icon>
              <span>New Department Message</span>
            </div>
            <button
              type="button"
              className="compose-close-btn"
              onClick={onClose}
              aria-label="Close compose window"
            >
              <Icon style={{ width: 16, height: 16 }}>
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </Icon>
            </button>
          </div>

          <div className="compose-body">
            <label className="compose-field">
              <span>To Department</span>
              <select
                className="compose-select"
                value={recipientRole}
                onChange={(event) => setRecipientRole(event.target.value)}
              >
                <option value="">Choose a department…</option>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </label>

            <label className="compose-field">
              <span>Subject</span>
              <input
                type="text"
                className="compose-input"
                placeholder="Enter message subject"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              />
            </label>

            <label className="compose-field">
              <span>Message</span>
              <textarea
                className="compose-textarea"
                placeholder="Write your department email or drop files here to attach…"
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>

            {attachments.length > 0 && (
              <div className="compose-attachments" aria-label="Attached files">
                {attachments.map((file) => {
                  const ext = getExtension(file.name).toUpperCase() || "FILE";
                  return (
                    <div key={file.localId} className="compose-attachment-chip">
                      <span className="compose-att-badge">{ext}</span>
                      <span className="compose-att-name" title={file.name}>
                        {file.name}
                      </span>
                      <span className="compose-att-size">{formatFileSize(file.size)}</span>
                      <button
                        type="button"
                        className="compose-att-remove"
                        onClick={() => handleRemoveAttachment(file.localId)}
                        aria-label={`Remove ${file.name}`}
                      >
                        <Icon style={{ width: 12, height: 12 }}>
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </Icon>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_EXTENSIONS}
            onChange={handleFileChange}
            style={{ display: "none" }}
          />

          <div className="compose-footer">
            <button
              type="button"
              className="compose-attach-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={sending || attachments.length >= MAX_ATTACHMENTS}
              title="Attach PDF, Office docs, CSV, TXT, or images (up to 5 files, 4 MB total)"
            >
              <Icon style={{ width: 15, height: 15 }}>
                <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </Icon>
              <span>
                {attachments.length > 0
                  ? `Attach (${attachments.length}/${MAX_ATTACHMENTS})`
                  : "Attach files"}
              </span>
            </button>

            <div className="compose-footer-actions">
              <button type="button" className="compose-cancel-btn" onClick={onClose} disabled={sending}>
                Discard
              </button>
              <motion.button
                type="button"
                className="btn-primary compose-send-btn"
                disabled={!canSend}
                onClick={onSend}
                whileTap={canSend ? { scale: 0.97 } : undefined}
              >
                <Icon style={{ width: 14, height: 14 }}>
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </Icon>
                <span>{sending ? "Sending…" : "Send Message"}</span>
              </motion.button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
