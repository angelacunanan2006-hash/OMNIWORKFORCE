import { useCallback, useEffect, useMemo, useState } from "react";
import { roleToEmailHandle } from "../utils/formatters";
import { mapEmail } from "../utils/mapEmail";

const API_BASE = "/api";

function getStarStorageKey(role) {
  return `owf_starred_emails_${role || "default"}`;
}

function readStarredIds(role) {
  try {
    const raw = localStorage.getItem(getStarStorageKey(role));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export default function useEmails(token, authHeader, socket, role, showToast) {
  const [emailFolder, setEmailFolder] = useState("inbox");
  const [inbox, setInbox] = useState([]);
  const [sent, setSent] = useState([]);
  const [starredIds, setStarredIds] = useState(() => readStarredIds(role));
  // The people a message can be sent to privately (id, email, role); never includes the person themselves.
  const [people, setPeople] = useState([]);

  useEffect(() => {
    setStarredIds(readStarredIds(role));
  }, [role]);

  const load = useCallback(
    async (folder) => {
      const res = await fetch(`${API_BASE}/emails?folder=${folder}`, { headers: { ...authHeader } });
      const data = await res.json();
      const rows = Array.isArray(data) ? data.map((email) => mapEmail(email, folder)) : [];
      (folder === "sent" ? setSent : setInbox)(rows);
    },
    [authHeader]
  );

  useEffect(() => {
    if (!token) {
      setInbox([]);
      setSent([]);
      setEmailFolder("inbox");
      return;
    }
    load("inbox").catch(() => showToast("Could not load your inbox."));
    if (emailFolder === "sent" || emailFolder === "starred") {
      load("sent").catch(() => showToast("Could not load sent mail."));
    }
  }, [token, emailFolder, load]);

  useEffect(() => {
    if (!token) {
      setPeople([]);
      return undefined;
    }
    let active = true;
    fetch(`${API_BASE}/conversations/colleagues`, { headers: { ...authHeader } })
      .then((res) => (res.ok ? res.json() : []))
      .then((rows) => {
        if (active) setPeople(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, authHeader]);

  useEffect(() => {
    if (!socket) return;
    const onNotification = (notification) => {
      if (notification.title === "New email") load("inbox").catch(() => {});
    };
    socket.on("notification:new", onNotification);
    return () => socket.off("notification:new", onNotification);
  }, [socket, load]);

  const toggleStar = useCallback(
    (emailId) => {
      const key = String(emailId);
      setStarredIds((prev) => {
        const next = prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key];
        try {
          localStorage.setItem(getStarStorageKey(role), JSON.stringify(next));
        } catch {
          // Ignore storage quota errors in restricted browsers.
        }
        return next;
      });
    },
    [role]
  );

  const openEmail = async (email) => {
    if (email.folder === "sent" || !email.unread) return;
    setInbox((items) => items.map((item) => (item.id === email.id ? { ...item, unread: false } : item)));
    try {
      await fetch(`${API_BASE}/emails/${email.id}/read`, { method: "PATCH", headers: { ...authHeader } });
    } catch {
      // Marked read locally already; the next reload reconciles it.
    }
  };

  // recipientUserId set = a private message to that one person (what a reply uses); otherwise a department message.
  const sendEmail = async ({ recipientRole, recipientUserId = "", recipientLabel = "", subject, body, attachments = [] }) => {
    if (!recipientRole || !subject || !body) {
      showToast("Choose a department and fill in the subject and message.");
      return false;
    }
    try {
      const payloadAttachments = Array.isArray(attachments)
        ? attachments.map((file) => ({
            name: file.name,
            mime_type: file.mime_type,
            dataUrl: file.dataUrl,
          }))
        : [];

      const res = await fetch(`${API_BASE}/emails`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader },
        body: JSON.stringify({
          recipient: `${roleToEmailHandle(recipientRole)}@omniworkforce.ph`,
          recipient_role: recipientRole,
          ...(recipientUserId ? { recipient_user_id: String(recipientUserId) } : {}),
          subject,
          body,
          attachments: payloadAttachments,
        }),
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({}));
        showToast(error || "Could not send the email.");
        return false;
      }
      const attSuffix =
        payloadAttachments.length > 0
          ? ` with ${payloadAttachments.length} attachment${payloadAttachments.length === 1 ? "" : "s"}`
          : "";
      showToast(
        recipientUserId
          ? `Private email sent to ${recipientLabel || "that person"}${attSuffix}.`
          : `Email sent to ${recipientRole}${attSuffix}.`
      );
      load("sent").catch(() => {});
      if (!recipientUserId && recipientRole === role) load("inbox").catch(() => {});
      return true;
    } catch {
      showToast("Could not reach the server.");
      return false;
    }
  };

  // Asks the AI to write a subject and message for the compose window. Nothing is sent; the person reads it,
  // edits it and presses Send themselves. Returns { subject, body } or null (a message was shown).
  const draftWithAi = useCallback(
    async (payload) => {
      try {
        const res = await fetch(`${API_BASE}/ai-agent/email-draft`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeader },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast(data.error || "The AI could not write a draft right now.");
          return null;
        }
        return { subject: String(data.subject || ""), body: String(data.body || "") };
      } catch {
        showToast("Could not reach the server.");
        return null;
      }
    },
    [authHeader, showToast]
  );

  // Fetches the inbox again (used when a new-email notice arrives without a live connection).
  const refreshInbox = useCallback(() => {
    load("inbox").catch(() => {});
  }, [load]);

  const downloadAttachment = useCallback(
    async (emailId, attachment) => {
      if (!emailId || !attachment?.id) return;
      try {
        const res = await fetch(
          `${API_BASE}/emails/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(attachment.id)}`,
          { headers: { ...authHeader } }
        );
        if (!res.ok) {
          const { error } = await res.json().catch(() => ({}));
          showToast(error || "Could not download attachment.");
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = attachment.name || "attachment";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        showToast("Could not download attachment.");
      }
    },
    [authHeader, showToast]
  );

  const fetchAttachmentBlobUrl = useCallback(
    async (emailId, attachment) => {
      if (!emailId || !attachment?.id) return null;
      try {
        const res = await fetch(
          `${API_BASE}/emails/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(attachment.id)}?inline=1`,
          { headers: { ...authHeader } }
        );
        if (!res.ok) return null;
        const blob = await res.blob();
        return URL.createObjectURL(blob);
      } catch {
        return null;
      }
    },
    [authHeader]
  );

  const starredSet = useMemo(() => new Set(starredIds), [starredIds]);

  const emails = useMemo(() => {
    if (emailFolder === "sent") {
      return sent.map((item) => ({ ...item, starred: starredSet.has(item.id) }));
    }
    if (emailFolder === "starred") {
      const combined = new Map();
      for (const item of [...inbox, ...sent]) {
        if (starredSet.has(item.id) && !combined.has(item.id)) {
          combined.set(item.id, { ...item, starred: true });
        }
      }
      return Array.from(combined.values());
    }
    return inbox.map((item) => ({ ...item, starred: starredSet.has(item.id) }));
  }, [emailFolder, inbox, sent, starredSet]);

  return {
    emailFolder,
    setEmailFolder,
    emails,
    people,
    inboxUnreadCount: inbox.filter((email) => email.unread).length,
    starredCount: starredIds.length,
    emailHandleDisplay: role ? `${roleToEmailHandle(role)}@omniworkforce.ph` : "",
    openEmail,
    toggleStar,
    sendEmail,
    refreshInbox,
    draftWithAi,
    downloadAttachment,
    fetchAttachmentBlobUrl,
  };
}
