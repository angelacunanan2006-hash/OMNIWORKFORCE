import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Icon from "../shared/Icon";
import HumanAvatar from "../shared/HumanAvatar";
import { EASE_OUT, SPRING_SNAPPY } from "../shared/MotionPrimitives";
import { formatFileSize } from "../../utils/mapEmail";

function isPreviewableImage(mimeType = "") {
  return ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
    String(mimeType).toLowerCase()
  );
}

function getFileExtension(name = "") {
  const parts = String(name).split(".");
  return parts.length > 1 ? parts.pop().toUpperCase().slice(0, 5) : "FILE";
}

export default function GmailPanel({
  role,
  emailFolder,
  setEmailFolder,
  emails,
  inboxUnreadCount,
  starredCount,
  emailHandleDisplay,
  openEmail,
  toggleStar,
  downloadAttachment,
  fetchAttachmentBlobUrl,
  openComposeModal,
  onReplyEmail,
}) {
  const [selectedEmailId, setSelectedEmailId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [previewUrls, setPreviewUrls] = useState({});
  const [loadingPreviewId, setLoadingPreviewId] = useState(null);
  const previewUrlsRef = useRef({});

  useEffect(() => {
    setSelectedEmailId(null);
  }, [emailFolder]);

  // Clean up object URLs whenever selected email changes or component unmounts
  useEffect(() => {
    return () => {
      Object.values(previewUrlsRef.current).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
      previewUrlsRef.current = {};
    };
  }, [selectedEmailId]);

  useEffect(() => {
    setPreviewUrls({});
    setLoadingPreviewId(null);
  }, [selectedEmailId]);

  const filteredEmails = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return emails;
    return emails.filter(
      (email) =>
        (email.sender || "").toLowerCase().includes(query) ||
        (email.subject || "").toLowerCase().includes(query) ||
        (email.body || "").toLowerCase().includes(query) ||
        (email.attachments || []).some((att) => (att.name || "").toLowerCase().includes(query))
    );
  }, [emails, searchQuery]);

  const selectedEmail = useMemo(
    () => emails.find((item) => item.id === selectedEmailId) || null,
    [emails, selectedEmailId]
  );

  const folderTitle =
    emailFolder === "sent"
      ? "Sent Messages"
      : emailFolder === "starred"
        ? "Starred Mail"
        : `Inbox · ${role}`;

  const handleSelectEmail = (email) => {
    setSelectedEmailId(email.id);
    openEmail(email);
  };

  const handleTogglePreview = async (emailId, attachment) => {
    if (!fetchAttachmentBlobUrl || !attachment?.id) return;
    if (previewUrls[attachment.id]) {
      URL.revokeObjectURL(previewUrls[attachment.id]);
      const next = { ...previewUrls };
      delete next[attachment.id];
      previewUrlsRef.current = next;
      setPreviewUrls(next);
      return;
    }

    setLoadingPreviewId(attachment.id);
    try {
      const url = await fetchAttachmentBlobUrl(emailId, attachment);
      if (url) {
        const next = { ...previewUrlsRef.current, [attachment.id]: url };
        previewUrlsRef.current = next;
        setPreviewUrls(next);
      }
    } finally {
      setLoadingPreviewId(null);
    }
  };

  return (
    <section className="mail-page">
      <div className="mail-page-header">
        <div>
          <h1>Department Email</h1>
          <p>Internal department correspondence routed securely across OmniWorkforce offices.</p>
        </div>
        {emailHandleDisplay && <span className="mail-page-address">{emailHandleDisplay}</span>}
      </div>

      <div className="gmail-container">
        <aside className="gmail-sidebar">
          <motion.button
            className="gmail-compose-btn"
            onClick={() => openComposeModal()}
            type="button"
            whileTap={{ scale: 0.97 }}
          >
            <Icon style={{ width: 16, height: 16 }}>
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
            </Icon>
            <span>Compose Mail</span>
          </motion.button>

          <nav className="gmail-nav-list" aria-label="Mailbox folders">
            <button
              type="button"
              className={`gmail-nav-item ${emailFolder === "inbox" ? "active" : ""}`}
              onClick={() => setEmailFolder("inbox")}
            >
              <span className="gmail-nav-label">
                <Icon style={{ width: 16, height: 16 }}>
                  <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
                  <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
                </Icon>
                <span>Inbox</span>
              </span>
              {inboxUnreadCount > 0 && <span className="gmail-count">{inboxUnreadCount}</span>}
            </button>

            <button
              type="button"
              className={`gmail-nav-item ${emailFolder === "sent" ? "active" : ""}`}
              onClick={() => setEmailFolder("sent")}
            >
              <span className="gmail-nav-label">
                <Icon style={{ width: 16, height: 16 }}>
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </Icon>
                <span>Sent</span>
              </span>
            </button>

            <button
              type="button"
              className={`gmail-nav-item ${emailFolder === "starred" ? "active" : ""}`}
              onClick={() => setEmailFolder("starred")}
            >
              <span className="gmail-nav-label">
                <Icon style={{ width: 16, height: 16 }}>
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </Icon>
                <span>Starred</span>
              </span>
              {starredCount > 0 && <span className="gmail-count muted">{starredCount}</span>}
            </button>
          </nav>

          <div className="mailbox-label">
            <strong>{role} Mailbox</strong>
            {emailHandleDisplay && <span>{emailHandleDisplay}</span>}
          </div>
        </aside>

        <div className="gmail-main-pane">
          <div className="gmail-toolbar">
            <div className="gmail-toolbar-left">
              {selectedEmail && (
                <button
                  type="button"
                  className="gmail-back-btn"
                  onClick={() => setSelectedEmailId(null)}
                >
                  <Icon style={{ width: 15, height: 15 }}>
                    <line x1="19" y1="12" x2="5" y2="12" />
                    <polyline points="12 19 5 12 12 5" />
                  </Icon>
                  <span>Back</span>
                </button>
              )}
              <h2>{selectedEmail ? selectedEmail.subject : folderTitle}</h2>
            </div>

            {!selectedEmail ? (
              <div className="gmail-search-wrap">
                <span className="gmail-search-icon" aria-hidden="true">
                  <Icon style={{ width: 14, height: 14 }}>
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </Icon>
                </span>
                <input
                  type="search"
                  className="gmail-search-input"
                  placeholder="Search mail & attachments..."
                  aria-label="Search department mail"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>
            ) : (
              <div className="gmail-reader-toolbar-actions">
                <button
                  type="button"
                  className={`gmail-star-btn ${selectedEmail.starred ? "starred" : ""}`}
                  onClick={() => toggleStar(selectedEmail.id)}
                  aria-label={selectedEmail.starred ? "Remove star" : "Star message"}
                  title={selectedEmail.starred ? "Remove star" : "Star message"}
                >
                  <Icon style={{ width: 16, height: 16 }}>
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </Icon>
                </button>
                <button
                  type="button"
                  className="gmail-reply-btn"
                  onClick={() => onReplyEmail?.(selectedEmail)}
                >
                  <Icon style={{ width: 14, height: 14 }}>
                    <polyline points="9 17 4 12 9 7" />
                    <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
                  </Icon>
                  <span>Reply</span>
                </button>
              </div>
            )}
          </div>

          <AnimatePresence mode="wait">
            {selectedEmail ? (
              <motion.article
                key={`reader-${selectedEmail.id}`}
                className="gmail-reader"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
              >
                <div className="gmail-reader-meta">
                  <div className="gmail-reader-sender">
                    <span className="gmail-reader-avatar" aria-hidden="true">
                      <HumanAvatar name={selectedEmail.sender} />
                    </span>
                    <div className="gmail-reader-sender-text">
                      <strong>{selectedEmail.sender}</strong>
                      <span>
                        {selectedEmail.folder === "sent"
                          ? `From ${emailHandleDisplay}`
                          : `To ${emailHandleDisplay}`}
                      </span>
                    </div>
                  </div>
                  <time className="gmail-date">{selectedEmail.time}</time>
                </div>

                <div className="gmail-reader-body">{selectedEmail.body || selectedEmail.snippet}</div>

                {selectedEmail.attachments?.length > 0 && (
                  <div className="gmail-attachments-section">
                    <div className="gmail-attachments-heading">
                      <Icon style={{ width: 14, height: 14 }}>
                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                      </Icon>
                      <span>
                        {selectedEmail.attachments.length} Attachment
                        {selectedEmail.attachments.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="gmail-attachments-grid">
                      {selectedEmail.attachments.map((att) => {
                        const canPreview = isPreviewableImage(att.mime_type);
                        const previewSrc = previewUrls[att.id];
                        return (
                          <div key={att.id} className="gmail-attachment-card">
                            <div className="gmail-attachment-row">
                              <span className="gmail-attachment-ext">
                                {getFileExtension(att.name)}
                              </span>
                              <div className="gmail-attachment-info">
                                <strong title={att.name}>{att.name}</strong>
                                <span>{formatFileSize(att.size)}</span>
                              </div>
                              <div className="gmail-attachment-actions">
                                {canPreview && (
                                  <button
                                    type="button"
                                    className="gmail-att-btn"
                                    onClick={() => handleTogglePreview(selectedEmail.id, att)}
                                    disabled={loadingPreviewId === att.id}
                                  >
                                    {loadingPreviewId === att.id
                                      ? "Loading…"
                                      : previewSrc
                                        ? "Hide"
                                        : "Preview"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="gmail-att-btn primary"
                                  onClick={() => downloadAttachment?.(selectedEmail.id, att)}
                                >
                                  <Icon style={{ width: 13, height: 13 }}>
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                    <polyline points="7 10 12 15 17 10" />
                                    <line x1="12" y1="15" x2="12" y2="3" />
                                  </Icon>
                                  <span>Download</span>
                                </button>
                              </div>
                            </div>

                            {previewSrc && (
                              <div className="gmail-attachment-preview">
                                <img
                                  src={previewSrc}
                                  alt={att.name}
                                  referrerPolicy="no-referrer"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="gmail-reader-footer">
                  <motion.button
                    type="button"
                    className="gmail-reply-btn"
                    onClick={() => onReplyEmail?.(selectedEmail)}
                    whileTap={{ scale: 0.96 }}
                  >
                    <Icon style={{ width: 14, height: 14 }}>
                      <polyline points="9 17 4 12 9 7" />
                      <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
                    </Icon>
                    <span>
                      {selectedEmail.replyUserId
                        ? `Reply privately to ${selectedEmail.replyName || "sender"}`
                        : `Reply to ${selectedEmail.replyRole || "Department"}`}
                    </span>
                  </motion.button>
                </div>
              </motion.article>
            ) : (
              <motion.div
                key={`folder-${emailFolder}`}
                className="gmail-email-list"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
              >
                {filteredEmails.length ? (
                  filteredEmails.map((email) => (
                    <div
                      key={email.id}
                      className={`gmail-email-row ${email.unread ? "unread" : ""}`}
                      onClick={() => handleSelectEmail(email)}
                    >
                      <motion.button
                        type="button"
                        className={`gmail-star-btn ${email.starred ? "starred" : ""}`}
                        aria-label={email.starred ? "Remove star" : "Star email"}
                        whileTap={{ scale: 0.8 }}
                        transition={SPRING_SNAPPY}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleStar(email.id);
                        }}
                      >
                        <Icon style={{ width: 15, height: 15 }}>
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </Icon>
                      </motion.button>

                      <button
                        type="button"
                        className="gmail-row-open"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleSelectEmail(email);
                        }}
                      >
                        <span className="gmail-sender-cell">
                          <span className="gmail-row-avatar" aria-hidden="true">
                            <HumanAvatar name={email.sender} />
                          </span>
                          <span className="gmail-sender">{email.sender}</span>
                          {email.unread && <span className="gmail-unread-dot" aria-label="Unread" />}
                        </span>

                        <span className="gmail-subject-snippet">
                          <strong>{email.subject}</strong>
                          <span className="gmail-snippet-sep"> — </span>
                          <span className="gmail-snippet-text">{email.snippet}</span>
                        </span>

                        <span className="gmail-row-meta">
                          {email.attachments?.length > 0 && (
                            <span
                              className="gmail-row-att"
                              title={`${email.attachments.length} file${email.attachments.length === 1 ? "" : "s"} attached`}
                            >
                              <Icon style={{ width: 13, height: 13 }}>
                                <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                              </Icon>
                              <span>{email.attachments.length}</span>
                            </span>
                          )}
                          <time className="gmail-date">{email.time}</time>
                        </span>
                      </button>
                    </div>
                  ))
                ) : (
                  <div className="empty-mail">
                    <div className="empty-mail-icon" aria-hidden="true">
                      <Icon style={{ width: 22, height: 22 }}>
                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                        <polyline points="22,6 12,13 2,6" />
                      </Icon>
                    </div>
                    <h3>{searchQuery ? "No matching messages" : "No messages in this folder"}</h3>
                    <p>
                      {searchQuery
                        ? "Try adjusting your search query."
                        : emailFolder === "starred"
                          ? "Star important emails to keep them pinned here."
                          : "Use Compose Mail to start a conversation with another department."}
                    </p>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
