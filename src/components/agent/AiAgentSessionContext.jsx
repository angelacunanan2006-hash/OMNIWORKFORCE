import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

const AiAgentSessionContext = createContext(null);

function buildStorageKey(email, role) {
  if (!email || !role) return "";
  return `owf_ai_session::${email}::${role}`;
}

function loadSavedMessages(storageKey) {
  if (!storageKey || typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Restore only settled messages so stale streaming states never hang after reload
    return parsed
      .filter((msg) => msg && typeof msg.id === "string" && (msg.role === "user" || msg.role === "agent"))
      .slice(-40)
      .map((msg) => {
        const settled =
          msg.status === "streaming"
            ? { ...msg, status: msg.text ? "stopped" : "error", livePhase: "" }
            : msg;
        if (!Array.isArray(settled.actions)) return settled;
        return {
          ...settled,
          actions: settled.actions.map((act) =>
            act?.approval?.state === "working" ? { ...act, approval: { ...act.approval, state: "pending" } } : act
          ),
        };
      });
  } catch {
    return [];
  }
}

function toApproval(pending, previous) {
  if (!pending || typeof pending !== "object" || !pending.id) return undefined;
  // Keep what the person already did if the final "done" event repeats this card.
  if (previous?.id === pending.id && previous.state !== "pending") return previous;
  return {
    id: pending.id,
    summary: pending.summary || "",
    lines: Array.isArray(pending.lines) ? pending.lines : [],
    expiresAt: pending.expiresAt || null,
    state: "pending",
  };
}

function formatNow() {
  return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function AiAgentSessionProvider({
  email,
  role,
  authHeader,
  showToast,
  onNavigate,
  onAgentMutated,
  children,
}) {
  const storageKey = useMemo(() => buildStorageKey(email, role), [email, role]);
  const [messages, setMessages] = useState(() => loadSavedMessages(storageKey));
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const abortRef = useRef(null);
  const activeAgentIdRef = useRef(null);
  const messagesRef = useRef(messages);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Reset or load session whenever signed-in account changes
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    activeAgentIdRef.current = null;
    setStreaming(false);
    setError("");
    setMessages(loadSavedMessages(storageKey));
  }, [storageKey]);

  // Persist settled messages in sessionStorage for seamless tab continuity
  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    if (streaming) return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-40)));
    } catch {
      // Ignore storage quota issues
    }
  }, [messages, streaming, storageKey]);

  // Abort active stream on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const stopStreaming = useCallback(() => {
    const controller = abortRef.current;
    if (!controller) return;
    controller.abort();
    abortRef.current = null;
    const targetId = activeAgentIdRef.current;
    activeAgentIdRef.current = null;
    setStreaming(false);

    if (targetId) {
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.id !== targetId) return msg;
          const settledActions = (msg.actions || []).map((act) =>
            act.state === "running"
              ? { ...act, state: "stopped", summary: act.summary || "Cancelled" }
              : act
          );
          return {
            ...msg,
            status: "stopped",
            livePhase: "",
            actions: settledActions,
            text: msg.text || "Response stopped before completion.",
          };
        })
      );
    }
  }, []);

  const clearSession = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    activeAgentIdRef.current = null;
    setStreaming(false);
    setError("");
    setMessages([]);
    if (storageKey && typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // Ignore
      }
    }
  }, [storageKey]);

  const sendMessage = useCallback(
    async (rawText, { dashboardContext = "" } = {}) => {
      const text = String(rawText || "").trim();
      if (!text || abortRef.current) return false;

      const historySnapshot = messagesRef.current
        .filter((msg) => !msg.isError && msg.status !== "streaming" && msg.text)
        .slice(-10)
        .map((msg) => ({
          role: msg.role === "user" ? "user" : "model",
          text: msg.text,
        }));

      const now = Date.now();
      const timeLabel = formatNow();
      const userId = `u-${now}`;
      const agentId = `a-${now + 1}`;
      activeAgentIdRef.current = agentId;

      setMessages((prev) => [
        ...prev,
        {
          id: userId,
          role: "user",
          text,
          status: "complete",
          time: timeLabel,
        },
        {
          id: agentId,
          role: "agent",
          text: "",
          status: "streaming",
          livePhase: "Checking your request…",
          actions: [],
          followUps: [],
          sourcePrompt: text,
          time: timeLabel,
        },
      ]);

      setError("");
      setStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      const updateAgentMessage = (updater) => {
        setMessages((prev) =>
          prev.map((msg) => (msg.id === agentId ? updater(msg) : msg))
        );
      };

      const findApproval = (approvalId) =>
        messagesRef.current.flatMap((m) => m.actions || []).find((x) => x.approval?.id === approvalId)?.approval;

      const applyEvent = (eventType, payload) => {
        if (!payload || typeof payload !== "object") return;

        if (eventType === "status") {
          updateAgentMessage((msg) => ({
            ...msg,
            livePhase: payload.label || msg.livePhase,
          }));
          return;
        }

        if (eventType === "tool_start") {
          updateAgentMessage((msg) => ({
            ...msg,
            livePhase: `${payload.label || "Running action"}…`,
            actions: [
              ...(msg.actions || []),
              {
                id: payload.id || `step-${Date.now()}`,
                tool: payload.tool,
                label: payload.label || "Running check",
                summary: "",
                mutated: false,
                state: "running",
              },
            ],
          }));
          return;
        }

        if (eventType === "tool_done") {
          updateAgentMessage((msg) => {
            const list = msg.actions || [];
            const idx = list.findIndex((item) => item.id === payload.id);
            const completed = {
              id: payload.id || `step-${Date.now()}`,
              tool: payload.tool,
              label: payload.label || "Completed check",
              summary: payload.summary || "",
              mutated: Boolean(payload.mutated),
              state: "done",
              approval: toApproval(payload.pendingApproval, list[idx]?.approval),
            };
            const nextActions =
              idx >= 0
                ? list.map((item, i) => (i === idx ? completed : item))
                : [...list, completed];
            return {
              ...msg,
              actions: nextActions,
            };
          });
          return;
        }

        if (eventType === "delta") {
          const chunk = typeof payload.text === "string" ? payload.text : "";
          if (!chunk) return;
          updateAgentMessage((msg) => ({
            ...msg,
            livePhase: "",
            text: `${msg.text || ""}${chunk}`,
          }));
          return;
        }

        if (eventType === "done") {
          const finalActions = Array.isArray(payload.actions)
            ? payload.actions.map((a, i) => ({
                id: a.id || `done-${i}`,
                tool: a.tool,
                label: a.label,
                summary: a.summary || "",
                mutated: Boolean(a.mutated),
                state: "done",
                approval: toApproval(a.pendingApproval, a.pendingApproval?.id ? findApproval(a.pendingApproval.id) : undefined),
              }))
            : undefined;
          const followUps = Array.isArray(payload.followUps) ? payload.followUps : [];

          updateAgentMessage((msg) => ({
            ...msg,
            status: "complete",
            livePhase: "",
            text: payload.reply || msg.text || "Done.",
            actions: finalActions || msg.actions || [],
            followUps,
            time: formatNow(),
          }));

          if (payload.navTarget) {
            onNavigate?.(payload.navTarget);
          }

          const mutated = (finalActions || []).filter((a) => a.mutated);
          if (mutated.length > 0) {
            showToast?.(mutated[mutated.length - 1].label);
            onAgentMutated?.(mutated);
          }
          return;
        }

        if (eventType === "error") {
          const errMsg = payload.error || "The AI Agent could not complete your request.";
          setError(errMsg);
          updateAgentMessage((msg) => ({
            ...msg,
            status: "error",
            isError: true,
            livePhase: "",
            text: errMsg,
            time: formatNow(),
          }));
        }
      };

      try {
        const response = await fetch("/api/ai-agent/chat/stream", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            ...(authHeader || {}),
          },
          body: JSON.stringify({
            message: text,
            history: historySnapshot,
            dashboardContext,
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const errJson = await response.json().catch(() => ({}));
          throw new Error(errJson?.error || "The AI Agent could not process that request.");
        }

        const contentType = response.headers.get("content-type") || "";
        if (!response.body || !contentType.includes("text/event-stream")) {
          const data = await response.json().catch(() => ({}));
          applyEvent("done", data);
          return true;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let sawDoneOrError = false;

        const processBlock = (block) => {
          const lines = block.split("\n");
          let eventType = "message";
          const dataLines = [];
          for (const rawLine of lines) {
            const line = rawLine.trimEnd();
            if (!line || line.startsWith(":")) continue;
            if (line.startsWith("event:")) {
              eventType = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) return;
          try {
            const parsed = JSON.parse(dataLines.join("\n"));
            if (eventType === "done" || eventType === "error") {
              sawDoneOrError = true;
            }
            applyEvent(eventType, parsed);
          } catch {
            // Ignore malformed SSE frame
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          // Normalize CRLF to LF for clean block splitting
          buffer = buffer.replace(/\r\n/g, "\n");
          let sepIdx = buffer.indexOf("\n\n");
          while (sepIdx !== -1) {
            const block = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);
            processBlock(block);
            sepIdx = buffer.indexOf("\n\n");
          }
        }

        if (buffer.trim()) {
          processBlock(buffer);
        }

        if (!sawDoneOrError && !controller.signal.aborted) {
          updateAgentMessage((msg) => ({
            ...msg,
            status: msg.text ? "complete" : "error",
            isError: !msg.text,
            livePhase: "",
            text: msg.text || "The connection ended before a response was received.",
          }));
        }

        return true;
      } catch (err) {
        if (err?.name === "AbortError") {
          return false;
        }
        const msgText = err?.message || "Could not reach the AI Agent.";
        setError(msgText);
        updateAgentMessage((msg) => ({
          ...msg,
          status: "error",
          isError: true,
          livePhase: "",
          text: msgText,
          time: formatNow(),
        }));
        return false;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          activeAgentIdRef.current = null;
          setStreaming(false);
        }
      }
    },
    [authHeader, onNavigate, onAgentMutated, showToast]
  );

  const retryMessage = useCallback(
    async (messageId, options = {}) => {
      const target = messagesRef.current.find((m) => m.id === messageId);
      if (!target?.sourcePrompt || abortRef.current) return;
      // Remove the failed/stopped agent bubble and its immediate preceding user prompt to avoid duplicates
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === messageId);
        if (idx < 0) return prev;
        const removeFrom = idx > 0 && prev[idx - 1].role === "user" ? idx - 1 : idx;
        return [...prev.slice(0, removeFrom), ...prev.slice(idx + 1)];
      });
      await sendMessage(target.sourcePrompt, options);
    },
    [sendMessage]
  );

  // Confirm / Cancel on an approval card. Only the card's id is sent; the server holds the details.
  const decideApproval = useCallback(
    async (approvalId, decision) => {
      const setCard = (patch) =>
        setMessages((prev) =>
          prev.map((msg) =>
            Array.isArray(msg.actions) && msg.actions.some((act) => act.approval?.id === approvalId)
              ? {
                  ...msg,
                  actions: msg.actions.map((act) =>
                    act.approval?.id === approvalId ? { ...act, approval: { ...act.approval, ...patch } } : act
                  ),
                }
              : msg
          )
        );

      setCard({ state: "working" });
      try {
        const response = await fetch("/api/ai-agent/approve", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(authHeader || {}) },
          body: JSON.stringify({ approvalId, decision }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const state = data?.code === "expired" ? "expired" : data?.code === "already-used" || data?.code === "not-found" ? "used" : "error";
          setCard({ state, resultSummary: data?.error || "" });
          return false;
        }
        if (data.status === "declined") {
          setCard({ state: "cancelled" });
          return true;
        }
        setCard({
          state: data.status === "done" ? "done" : "failed",
          resultLabel: data.label || "",
          resultSummary: data.summary || "",
        });
        if (data.navTarget) onNavigate?.(data.navTarget);
        if (data.mutated) {
          showToast?.(data.label || "Done");
          onAgentMutated?.([{ tool: "approved_action", label: data.label, summary: data.summary, mutated: true }]);
        }
        return true;
      } catch {
        setCard({ state: "error", resultSummary: "Could not reach the server. Nothing was changed. Try again." });
        return false;
      }
    },
    [authHeader, onNavigate, onAgentMutated, showToast]
  );

  const value = useMemo(
    () => ({
      messages,
      streaming,
      error,
      setError,
      sendMessage,
      stopStreaming,
      retryMessage,
      clearSession,
      decideApproval,
    }),
    [messages, streaming, error, sendMessage, stopStreaming, retryMessage, clearSession, decideApproval]
  );

  return (
    <AiAgentSessionContext.Provider value={value}>
      {children}
    </AiAgentSessionContext.Provider>
  );
}

export function useAiAgentSession() {
  const ctx = useContext(AiAgentSessionContext);
  if (!ctx) {
    throw new Error("useAiAgentSession must be used inside AiAgentSessionProvider");
  }
  return ctx;
}
