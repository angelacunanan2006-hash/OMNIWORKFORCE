import { useEffect, useRef, useState } from "react";

// How often a screen asks for fresh data when it has no live connection. A minute keeps the load small:
// one request per screen per person per minute.
export const FALLBACK_REFRESH_MS = 60_000;

// While a chat conversation is open on screen, ask a little more often so replies show up within seconds.
// Still one small request per open chat per person, and only without a live connection and while the tab is showing.
export const OPEN_CHAT_REFRESH_MS = 8_000;

// True when two lists hold the same items in the same order, judged by the items' ids and a changing field.
// Used so a quiet refresh does not redraw (or scroll) a list that has not changed.
export function sameItems(a, b, signature = (item) => `${item?.id}|${item?.updated_at ?? item?.status ?? ""}`) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (signature(a[i]) !== signature(b[i])) return false;
  }
  return true;
}

// The hosted website (Vercel) cannot keep a live connection open, so the instant "something new arrived" messages
// never reach it. When there is no live connection, this asks the screen's own refresh function again once a
// minute, but only while the tab is on screen and the device is online, and straight away when the person comes
// back to the tab or the connection returns. With a live connection it does nothing at all.
export default function useFallbackRefresh(socket, refresh, { enabled = true, intervalMs = FALLBACK_REFRESH_MS } = {}) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const [live, setLive] = useState(Boolean(socket?.connected));

  useEffect(() => {
    if (!socket) {
      setLive(false);
      return undefined;
    }
    const on = () => setLive(true);
    const off = () => setLive(false);
    setLive(Boolean(socket.connected));
    socket.on?.("connect", on);
    socket.on?.("disconnect", off);
    socket.on?.("connect_error", off);
    return () => {
      socket.off?.("connect", on);
      socket.off?.("disconnect", off);
      socket.off?.("connect_error", off);
    };
  }, [socket]);

  useEffect(() => {
    if (!enabled || live) return undefined;
    const canRun = () => document.visibilityState !== "hidden" && navigator.onLine !== false;
    const run = () => {
      if (!canRun()) return;
      Promise.resolve(refreshRef.current?.()).catch(() => {});
    };
    const timer = setInterval(run, intervalMs);
    const onShow = () => run();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("online", onShow);
    };
  }, [enabled, live, intervalMs]);
}
