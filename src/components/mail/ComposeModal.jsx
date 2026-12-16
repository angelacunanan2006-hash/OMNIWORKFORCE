import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import { EASE_OUT } from "../shared/MotionPrimitives";
import { formatFileSize } from "../../utils/mapEmail";
import { ATTACH_HINT, checkPickedFile, fileBadge } from "../../utils/attachmentRules";

const MAX_ATTACHMENTS = 5;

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
  people = [],
  recipientUserId = "",
  recipientUserLabel = "",
  setRecipientUserId,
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
  onDraftWithAi,
  replyContext = null,
}) {
  const fileInputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  // "Draft with AI": what the person wants to say, whether the AI is working, and the text from before the draft.
  const [aiOpen, setAiOpen] = useState(false);
  const [aiNote, setAiNote] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [beforeDraft, setBeforeDraft] = useState(null);

  useEffect(() => {
    if (!open) {
      setAiOpen(false);
      setAiNote("");
      setBeforeDraft(null);
    }
  }, [open]);

  const canSend = Boolean(recipientRole && subject.trim() && body.trim() && !sending);

  // People of the chosen department a message can go to privately. A reply keeps its chosen person in the list
  // even before (or without) the people list loading.
  const peopleInRole = people.filter((person) => person.role === recipientRole);
  const chosenPerson =
    peopleInRole.find((person) => String(person.id) === String(recipientUserId)) ||
    (recipientUserId ? { id: recipientUserId, email: recipientUserLabel || "the person you are replying to" } : null);
  const personOptions = chosenPerson && !peopleInRole.some((person) => String(person.id) === String(chosenPerson.id))
    ? [chosenPerson, ...peopleInRole]
    : peopleInRole;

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

      const problem = checkPickedFile(file, {
        count: attachments.length + nextItems.length,
        total: runningTotal,
        maxFiles: MAX_ATTACHMENTS,
      });
      if (problem) {
        showToast?.(problem);
        continue;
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

  const runDraft = async () => {
    if (!onDraftWithAi || drafting) return;
    setDrafting(true);
    try {
      const result = await onDraftWithAi({
        instruction: aiNote.trim(),
        subject: subject.trim(),
        body: body.trim(),
        recipientRole,
        recipientEmail: chosenPerson?.email && recipientUserId ? chosenPerson.email : "",
        replyTo: replyContext,
      });
      if (!result) return;
      setBeforeDraft({ subject, body });
      if (result.subject) setSubject(result.subject);
      setBody(result.body);
      showToast?.("Draft ready. Read it and change it before you send.");
    } finally {
      setDrafting(false);
    }
  };

  const undoDraft = () => {
    if (!beforeDraft) return;
    setSubject(beforeDraft.subject);
    setBody(beforeDraft.body);
    setBeforeDraft(null);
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
                onChange={(event) => {
                  setRecipientRole(event.target.value);
                  setRecipientUserId?.("");
                }}
              >
                <option value="">Choose a department…</option>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </label>

            {recipientRole && setRecipientUserId && (
              <label className="compose-field">
                <span>To person</span>
                <select
                  className="compose-select"
                  aria-label="To person"
                  value={recipientUserId}
                  onChange={(event) => setRecipientUserId(event.target.value)}
                >
                  <option value="">Everyone in {recipientRole}</option>
                  {personOptions.map((person) => (
                    <option key={person.id} value={String(person.id)}>
                      {person.email}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {recipientRole && (
              <p className="compose-privacy-note" role="note">
                {recipientUserId
                  ? `Private: only you and ${chosenPerson?.email || "that person"} will see this message and get the notification.`
                  : `Everyone in ${recipientRole} (and Admin Office) will see this message and get the notification. To keep it between two people, choose one person above.`}
              </p>
            )}

            {onDraftWithAi && (
              <div className="compose-ai">
                <button
                  type="button"
                  className="compose-ai-toggle"
                  aria-expanded={aiOpen}
                  onClick={() => setAiOpen((value) => !value)}
                >
                  <Icon style={{ width: 14, height: 14 }}>
                    <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
                    <path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z" />
                  </Icon>
                  <span>Draft with AI</span>
                </button>
                {aiOpen && (
                  <div className="compose-ai-panel">
                    <label className="compose-field">
                      <span>What do you want to say?</span>
                      <textarea
                        className="compose-textarea compose-ai-note-input"
                        aria-label="What do you want to say?"
                        maxLength={1000}
                        rows={2}
                        placeholder={
                          replyContext
                            ? "For example: say yes, I can attend on Friday"
                            : "For example: ask Payroll to check my overtime for the last cut-off"
                        }
                        value={aiNote}
                        onChange={(event) => setAiNote(event.target.value)}
                      />
                    </label>
                    <div className="compose-ai-actions">
                      <button
                        type="button"
                        className="compose-ai-run"
                        disabled={drafting || !(aiNote.trim() || subject.trim() || body.trim())}
                        onClick={runDraft}
                      >
                        {drafting ? "Writing…" : body.trim() && !aiNote.trim() ? "Improve my text" : "Write my email"}
                      </button>
                      {beforeDraft && !drafting && (
                        <button type="button" className="compose-ai-undo" onClick={undoDraft}>
                          Undo
                        </button>
                      )}
                    </div>
                    <p className="compose-ai-hint">
                      The AI only writes a draft. It does not know details you do not give it, so check names, dates and
                      amounts, then press Send yourself.
                    </p>
                  </div>
                )}
              </div>
            )}

            <label className="compose-field">
              <span>Subject</span>
              <input
                type="text"
                className="compose-input"
                placeholder="Enter message subject"
                maxLength={200}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              />
            </label>

            <label className="compose-field">
              <span>Message</span>
              <textarea
                className="compose-textarea"
                placeholder="Write your department email or drop files here to attach…"
                maxLength={10000}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>

            {attachments.length > 0 && (
              <div className="compose-attachments" aria-label="Attached files">
                {attachments.map((file) => {
                  const ext = fileBadge(file.name);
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
            onChange={handleFileChange}
            style={{ display: "none" }}
          />

          <div className="compose-footer">
            <button
              type="button"
              className="compose-attach-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={sending || attachments.length >= MAX_ATTACHMENTS}
              title={`${ATTACH_HINT} Up to ${MAX_ATTACHMENTS} files.`}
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
            <span className="compose-attach-hint">PDF, ZIP, Office files and more · 3 MB total</span>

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
