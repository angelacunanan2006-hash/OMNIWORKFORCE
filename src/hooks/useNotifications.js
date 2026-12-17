import { useEffect, useRef, useState } from "react";

const API_BASE = "/api";

// Backend fields (title, description, is_read) renamed to what
// TopNavbar.jsx actually renders (title, desc, unread) — same reasoning
// as mapPost in useMainBoard: the backend's field names don't have to
// match the component's, a small mapper keeps that decoupled.
function mapNotification(n) {
  return { id: String(n.id), title: n.title, desc: n.description, unread: !n.is_read };
}

// How often to look for new notifications when no live connection is available (the hosted site has none).
export const NOTIFICATION_POLL_MS = 60_000;

export default function useNotifications(token, authHeader, socket, showToast, { socketConnected = false, onFresh } = {}) {
  const [notifications, setNotifications] = useState([]);
  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false);
  // Ids already shown, so a notification is announced once whether it came live or from the periodic check.
  const seenIds = useRef(new Set());
  const loaded = useRef(false);
  // The newest versions of these, so the timer below never has to restart when they change.
  const latest = useRef({});
  latest.current = { authHeader, showToast, onFresh };

  useEffect(() => {
    seenIds.current = new Set();
    loaded.current = false;
    if (!token) {
      setNotifications([]);
      return;
    }
    fetch(`${API_BASE}/notifications`, { headers: { ...authHeader } })
      .then((res) => res.json())
      .then((data) => {
        const rows = Array.isArray(data) ? data : [];
        seenIds.current = new Set(rows.map((n) => String(n.id)));
        loaded.current = true;
        setNotifications(rows.map(mapNotification));
      })
      .catch(() => {});
  }, [token, authHeader]);

  // A brand-new notification only ever gets sent to this one user's own
  // private room (see sockets/index.js emitToUser on the backend) — so
  // unlike posts, there's no "everyone including the sender" broadcast
  // pattern here to reuse; this is the only way a new one ever arrives.
  useEffect(() => {
    if (!socket) return;
    const onNew = (notification) => {
      seenIds.current.add(String(notification.id));
      setNotifications((items) => [mapNotification(notification), ...items]);
      showToast(notification.title);
    };
    socket.on("notification:new", onNew);
    return () => socket.off("notification:new", onNew);
  }, [socket]);

  // Without a live connection (the hosted site runs on serverless functions, which cannot keep one open), look for
  // new notifications once a minute while the tab is showing, and right away when the person comes back to it or
  // the connection returns.
  useEffect(() => {
    if (!token || socketConnected) return undefined;
    let busy = false;
    const check = async () => {
      if (busy || !loaded.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      busy = true;
      try {
        const res = await fetch(`${API_BASE}/notifications`, { headers: { ...latest.current.authHeader } });
        if (!res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data)) return;
        const fresh = data.filter((n) => !seenIds.current.has(String(n.id)));
        if (!fresh.length) return;
        fresh.forEach((n) => seenIds.current.add(String(n.id)));
        setNotifications(data.map(mapNotification));
        const unread = fresh.filter((n) => !n.is_read);
        if (unread.length === 1) latest.current.showToast(unread[0].title);
        else if (unread.length > 1) latest.current.showToast(`${unread.length} new notifications`);
        unread.forEach((n) => latest.current.onFresh?.(n));
      } catch {
        // A failed check is not worth a message; the next one tries again.
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(check, NOTIFICATION_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", check);
    };
  }, [token, socketConnected]);

  const markNotifRead = async (id) => {
    setNotifications((items) => items.map((item) => (item.id === id ? { ...item, unread: false } : item)));
    try {
      await fetch(`${API_BASE}/notifications/${id}/read`, { method: "PATCH", headers: { ...authHeader } });
    } catch {
      // Local state already flipped; a failed sync here isn't worth
      // reverting the UI over — next full reload reconciles it either way.
    }
  };

  const markAllNotifsRead = async () => {
    setNotifications((items) => items.map((item) => ({ ...item, unread: false })));
    try {
      await fetch(`${API_BASE}/notifications/read-all`, { method: "PATCH", headers: { ...authHeader } });
      showToast("All notifications marked as read.");
    } catch {
      showToast("Could not sync read status with the server.");
    }
  };

  return {
    notifications,
    setNotifications,
    notifDropdownOpen,
    setNotifDropdownOpen,
    unreadNotifCount: notifications.filter((item) => item.unread).length,
    markNotifRead,
    markAllNotifsRead,
  };
}
