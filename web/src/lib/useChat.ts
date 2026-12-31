import { useCallback, useEffect, useRef, useState } from "react";
import { applyMessageEditToSteps } from "../../../src/web/message-edit.js";
import type { Message, Step, ThinkingStep, ToolEvent, ToolStep, TextStep } from "../types";
import {
  editLatestAssistant as editLatestAssistantApi,
  reactToMessage,
  fetchAuthMode,
  fetchHistory,
  fetchSessions,
  sendLatestAssistantAction as sendLatestAssistantActionApi,
  sendControlCommand as sendControlCommandApi,
  sendMessage as sendMessageApi,
  streamUrl,
  type ConnectionState,
  type LatestAssistantAction,
  type LatestAssistantControlAction,
  type SessionInfo,
  type HistoryResponse,
  type StreamEvent,
  type StreamFrame,
} from "./api";
import { parseControlCommandText } from "./slashCommands";

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15000;
const HEARTBEAT_INTERVAL_MS = 25_000;
const HEARTBEAT_TIMEOUT_MS = 45_000;
const STALE_SOCKET_MS = 60_000;
const SEND_RESYNC_DELAY_MS = 1500;
/** how many messages one fetch brings, and how far back scrolling may reach in all */
const HISTORY_PAGE = 50;
const HISTORY_MAX = 200;

function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function mergeTool(existing: ToolEvent | undefined, patch: ToolEvent): ToolEvent {
  const terminal = patch.status === "completed" || patch.status === "error";
  return {
    ...existing,
    ...patch,
    args: patch.args ?? existing?.args,
    partialResult: terminal ? undefined : (patch.partialResult ?? existing?.partialResult),
    result: patch.result ?? existing?.result,
    error: patch.error ?? existing?.error,
    startedAt: existing?.startedAt ?? patch.startedAt,
  };
}

function closeContentSteps(steps: Step[], now: number): Step[] {
  if (steps.length === 0) return steps;
  return steps.map((step) => {
    if (step.kind === "thinking") {
      if (step.complete) return step;
      return { ...step, complete: true, endedAt: step.endedAt ?? now };
    }
    if (step.kind === "text") {
      if (step.complete) return step;
      return { ...step, complete: true };
    }
    return step;
  });
}

function appendDelta(
  steps: Step[],
  part: "thinking" | "text",
  content: string,
  now: number,
): Step[] {
  const last = steps[steps.length - 1];
  if (part === "thinking") {
    if (last && last.kind === "thinking" && !last.complete) {
      const updated: ThinkingStep = { ...last, text: last.text + content };
      return [...steps.slice(0, -1), updated];
    }
    const closed = closeContentSteps(steps, now);
    const next: ThinkingStep = {
      kind: "thinking",
      id: uid(),
      text: content,
      startedAt: now,
    };
    return [...closed, next];
  }
  if (last && last.kind === "text" && !last.complete) {
    const updated: TextStep = { ...last, text: last.text + content };
    return [...steps.slice(0, -1), updated];
  }
  const closed = closeContentSteps(steps, now);
  const next: TextStep = { kind: "text", id: uid(), text: content };
  return [...closed, next];
}

function upsertToolStep(steps: Step[], tool: ToolEvent, now: number): Step[] {
  const idx = steps.findIndex((s) => s.kind === "tool" && s.tool.id === tool.id);
  if (idx >= 0) {
    const existing = steps[idx] as ToolStep;
    const merged: ToolStep = { ...existing, tool: mergeTool(existing.tool, tool) };
    const next = steps.slice();
    next[idx] = merged;
    return next;
  }
  const closed = closeContentSteps(steps, now);
  const next: ToolStep = { kind: "tool", id: tool.id, tool };
  return [...closed, next];
}

export interface ChatHook {
  messages: Message[];
  connection: ConnectionState;
  personaName: string;
  sessions: SessionInfo[];
  activeSessionKey: string | undefined;
  historyLoaded: boolean;
  /** there is more of the talk above what's loaded, and room left to load it */
  hasOlder: boolean;
  loadOlder: () => Promise<void>;
  streaming: boolean;
  pendingLatestAssistantAction: LatestAssistantAction | undefined;
  selectSession: (key: string) => void;
  send: (text: string, attachments?: File[]) => Promise<void>;
  abort: () => void;
  retry: () => void;
  deleteLatest: () => void;
  editLatest: (text: string) => Promise<void>;
  /** your reaction on one of its replies; an empty emoji takes it back */
  react: (messageId: string, emoji: string) => void;
  notifyNewChat: () => void;
}

export function useChat(): ChatHook {
  const [messages, setMessages] = useState<Message[]>([]);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [personaName, setPersonaName] = useState<string>("Familiar");
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeSessionKey, setActiveSessionKey] = useState<string | undefined>(undefined);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const [streaming, setStreaming] = useState(false);
  const [pendingLatestAssistantAction, setPendingLatestAssistantAction] = useState<
    LatestAssistantAction | undefined
  >(undefined);

  const contextRefreshRef = useRef(0);
  const lastEventIdRef = useRef<string | null>(null);
  const lastEventAtRef = useRef<number>(0);
  const messagesRef = useRef<Message[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const sendRef = useRef<(text: string, attachments?: File[]) => Promise<void>>(async () => undefined);
  const dispatchLatestAssistantActionRef = useRef<(action: LatestAssistantControlAction) => Promise<void>>(
    async () => undefined,
  );
  const activeAssistantMessageIdsRef = useRef<Set<string>>(new Set());
  const pendingLatestAssistantActionRef = useRef<LatestAssistantAction | undefined>(undefined);
  const pendingLatestAssistantMessageIdRef = useRef<string | undefined>(undefined);
  const latestAssistantActionResyncTimerRef = useRef<number | null>(null);
  const scheduleLatestAssistantActionRecoveryRef = useRef<() => void>(() => undefined);

  const appendSystemMessage = useCallback((text: string, notice?: Message["notice"]) => {
    setMessages((prev) => [
      ...prev,
      {
        id: uid(),
        role: "system",
        who: "",
        steps: [{ kind: "text", id: uid(), text, complete: true }],
        notice,
        ts: Date.now(),
      },
    ]);
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const stopLatestAssistantActionResync = useCallback(() => {
    const timer = latestAssistantActionResyncTimerRef.current;
    if (timer) {
      clearTimeout(timer);
      latestAssistantActionResyncTimerRef.current = null;
    }
  }, []);

  const resetPendingLatestAssistantAction = useCallback(() => {
    stopLatestAssistantActionResync();
    pendingLatestAssistantActionRef.current = undefined;
    pendingLatestAssistantMessageIdRef.current = undefined;
  }, [stopLatestAssistantActionResync]);

  const clearPendingLatestAssistantAction = useCallback(() => {
    resetPendingLatestAssistantAction();
    setPendingLatestAssistantAction(undefined);
  }, [resetPendingLatestAssistantAction]);

  const beginPendingLatestAssistantAction = useCallback(
    (action: LatestAssistantAction, messageId: string) => {
      stopLatestAssistantActionResync();
      pendingLatestAssistantActionRef.current = action;
      pendingLatestAssistantMessageIdRef.current = messageId;
      setPendingLatestAssistantAction(action);
    },
    [stopLatestAssistantActionResync],
  );

  const latestAssistantMessageId = useCallback((): string | undefined => {
    for (let i = messagesRef.current.length - 1; i >= 0; i -= 1) {
      const message = messagesRef.current[i];
      if (message.role === "assistant") return message.id;
    }
    return undefined;
  }, []);

  const reconcilePendingLatestAssistantAction = useCallback(
    (nextMessages: Message[]) => {
      const targetMessageId = pendingLatestAssistantMessageIdRef.current;
      if (!pendingLatestAssistantActionRef.current || !targetMessageId) return;
      for (let i = nextMessages.length - 1; i >= 0; i -= 1) {
        const message = nextMessages[i];
        if (message.role !== "assistant") continue;
        if (message.id === targetMessageId) return;
        clearPendingLatestAssistantAction();
        return;
      }
      clearPendingLatestAssistantAction();
    },
    [clearPendingLatestAssistantAction],
  );

  /** a fresh page of history replaces what's shown: the first load, and every resync after it */
  const applyHistory = useCallback(
    (res: HistoryResponse) => {
      reconcilePendingLatestAssistantAction(res.messages);
      setMessages(res.messages);
      setHasOlder(res.hasMore && res.messages.length < HISTORY_MAX);
      setHistoryLoaded(true);
      lastEventAtRef.current = Date.now();
    },
    [reconcilePendingLatestAssistantAction],
  );

  /** a resync asks for as much as is on screen, so older turns already scrolled back to stay put */
  const loadedDepth = useCallback(
    () => Math.min(Math.max(messagesRef.current.length, HISTORY_PAGE), HISTORY_MAX),
    [],
  );

  const loadOlder = useCallback(async () => {
    const first = messagesRef.current[0];
    const room = HISTORY_MAX - messagesRef.current.length;
    if (!activeSessionKey || !first || room <= 0 || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    try {
      const res = await fetchHistory(activeSessionKey, Math.min(HISTORY_PAGE, room), first.id);
      // a resync or another thread may have replaced the list while this was in flight: only join onto the same head
      if (messagesRef.current[0]?.id !== first.id) return;
      setMessages((prev) => {
        const known = new Set(prev.map((message) => message.id));
        return [...res.messages.filter((message) => !known.has(message.id)), ...prev];
      });
      setHasOlder(res.hasMore && room > res.messages.length);
    } catch {
      // the top of the list stays as it is; scrolling up again asks once more
    } finally {
      loadingOlderRef.current = false;
    }
  }, [activeSessionKey]);

  const resolvePendingLatestAssistantAction = useCallback(
    (event: StreamEvent) => {
      const pendingAction = pendingLatestAssistantActionRef.current;
      if (!pendingAction) return;
      const targetMessageId = pendingLatestAssistantMessageIdRef.current;
      switch (event.type) {
        case "message_started":
          if (pendingAction === "retry" && event.role === "assistant") {
            clearPendingLatestAssistantAction();
          }
          break;
        case "message_replaced":
          if (pendingAction === "retry" && (!targetMessageId || event.oldMessageId === targetMessageId)) {
            clearPendingLatestAssistantAction();
          }
          break;
        case "message_deleted":
          if (!targetMessageId || event.messageId === targetMessageId) {
            clearPendingLatestAssistantAction();
          }
          break;
        case "message_edited":
          if (pendingAction === "edit" && (!targetMessageId || event.messageId === targetMessageId)) {
            clearPendingLatestAssistantAction();
          }
          break;
        case "message_completed":
        case "model_error":
          if (pendingAction === "retry") {
            clearPendingLatestAssistantAction();
          }
          break;
        case "status":
          if (event.kind === "idle") {
            clearPendingLatestAssistantAction();
          }
          break;
        case "error":
        case "replay_window_lost":
          clearPendingLatestAssistantAction();
          break;
      }
    },
    [clearPendingLatestAssistantAction],
  );

  const patchSteps = useCallback((messageId: string, fn: (steps: Step[]) => Step[]) => {
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, steps: fn(m.steps) } : m)));
  }, []);

  const refreshContext = useCallback(() => {
    const request = ++contextRefreshRef.current;
    void fetchSessions().then((list) => {
      if (request !== contextRefreshRef.current) return;
      const updated = list.find((session) => session.key === activeSessionKey);
      if (!updated) return;
      setSessions((previous) => previous.map((session) =>
        session.key === activeSessionKey ? { ...session, context: updated.context } : session,
      ));
    }).catch((error: unknown) => {
      console.error("Could not refresh context breakdown", { sessionKey: activeSessionKey, error });
    });
  }, [activeSessionKey]);

  const handleEvent = useCallback(
    (event: StreamEvent) => {
      lastEventAtRef.current = Date.now();
      if ("eventId" in event) lastEventIdRef.current = event.eventId;
      resolvePendingLatestAssistantAction(event);

      switch (event.type) {
        case "message_started": {
          if (event.role === "assistant") {
            activeAssistantMessageIdsRef.current.add(event.messageId);
            setStreaming(true);
          }
          setMessages((prev) => {
            if (prev.some((m) => m.id === event.messageId)) return prev;
            return [
              ...prev,
              {
                id: event.messageId,
                role: event.role,
                who: event.who,
                steps: [],
                call: event.call,
                notice: event.notice,
                ts: event.ts,
              },
            ];
          });
          break;
        }

        case "message_replaced": {
          activeAssistantMessageIdsRef.current.delete(event.oldMessageId);
          activeAssistantMessageIdsRef.current.add(event.newMessageId);
          setStreaming(true);
          setMessages((prev) => prev.filter((m) => m.id !== event.oldMessageId));
          break;
        }

        case "message_deleted": {
          refreshContext();
          activeAssistantMessageIdsRef.current.delete(event.messageId);
          if (activeAssistantMessageIdsRef.current.size === 0) setStreaming(false);
          setMessages((prev) => prev.filter((m) => m.id !== event.messageId));
          break;
        }

        case "message_reacted": {
          setMessages((prev) => prev.map((m) => (m.id === event.messageId ? { ...m, reaction: event.emoji || undefined } : m)));
          break;
        }

        case "message_edited": {
          patchSteps(event.messageId, (steps) =>
            applyMessageEditToSteps(steps, event.text, () => ({
              kind: "text",
              id: uid(),
              text: event.text,
              complete: true,
            })),
          );
          break;
        }

        case "delta": {
          const now = Date.now();
          patchSteps(event.messageId, (steps) => appendDelta(steps, event.part, event.content, now));
          break;
        }

        case "tool_event": {
          const now = Date.now();
          patchSteps(event.messageId, (steps) => upsertToolStep(steps, event.tool, now));
          break;
        }

        case "message_completed": {
          const now = Date.now();
          if (activeAssistantMessageIdsRef.current.delete(event.messageId)) {
            setStreaming(activeAssistantMessageIdsRef.current.size > 0);
          }
          if (event.usage) {
            const tokens = event.usage.input + event.usage.cacheRead + event.usage.cacheWrite + event.usage.output;
            setSessions((prev) =>
              prev.map((session) =>
                session.key === activeSessionKey
                  ? { ...session, context: { tokens, limit: session.context?.limit ?? 200_000 } }
                  : session,
              ),
            );
          }
          if (event.usage) refreshContext();
          setMessages((prev) => {
            const existing = prev.find((m) => m.id === event.messageId);
            if (!existing) {
              return [
                ...prev,
                {
                  id: event.messageId,
                  role: "assistant",
                  who: personaName,
                  steps: [],
                  attachments: event.attachments,
                  usage: event.usage,
                  silent: event.silent,
                  ts: event.ts,
                },
              ];
            }
            return prev.map((m) => {
              if (m.id !== event.messageId) return m;
              return {
                ...m,
                steps: closeContentSteps(m.steps, now),
                attachments: event.attachments ?? m.attachments,
                usage: event.usage ?? m.usage,
                silent: event.silent ?? m.silent,
              };
            });
          });
          break;
        }

        case "model_error": {
          const now = Date.now();
          const errorStepId = `${event.messageId}-error`;
          setMessages((prev) => {
            const errorStep: Step = { kind: "error", id: errorStepId, text: event.message };
            const existing = prev.find((m) => m.id === event.messageId);
            if (!existing) {
              return [
                ...prev,
                { id: event.messageId, role: "assistant", who: personaName, steps: [errorStep], ts: event.ts },
              ];
            }
            return prev.map((m) => {
              if (m.id !== event.messageId) return m;
              if (m.steps.some((s) => s.id === errorStepId)) {
                return { ...m, steps: m.steps.map((s) => (s.id === errorStepId ? errorStep : s)) };
              }
              return { ...m, steps: [...closeContentSteps(m.steps, now), errorStep] };
            });
          });
          break;
        }

        case "status": {
          if (event.kind === "idle") {
            activeAssistantMessageIdsRef.current.clear();
            setStreaming(false);
          }
          break;
        }

        case "error": {
          activeAssistantMessageIdsRef.current.clear();
          setStreaming(false);
          setMessages((prev) => [
            ...prev,
            {
              id: uid(),
              role: "system",
              who: "",
              steps: [{ kind: "text", id: uid(), text: `${event.code}: ${event.message}`, complete: true }],
              notice: "error",
              ts: event.ts,
            },
          ]);
          break;
        }

        case "replay_window_lost": {
          lastEventIdRef.current = null;
          activeAssistantMessageIdsRef.current.clear();
          setStreaming(false);
          fetchHistory(activeSessionKey, loadedDepth())
            .then(applyHistory)
            .catch(() => undefined);
          break;
        }
      }
    },
    [activeSessionKey, personaName, patchSteps, applyHistory, loadedDepth, resolvePendingLatestAssistantAction, refreshContext],
  );

  const handleEventRef = useRef(handleEvent);
  useEffect(() => {
    handleEventRef.current = handleEvent;
  }, [handleEvent]);

  useEffect(() => {
    let cancelled = false;
    fetchAuthMode()
      .then((info) => {
        if (!cancelled) setPersonaName(info.personaName);
      })
      .catch(() => undefined);

    fetchSessions()
      .then((list) => {
        if (cancelled) return;
        setSessions(list);
        const stored = localStorage.getItem("familiar.activeSession");
        const fromStored = stored ? list.find((s) => s.key === stored) : undefined;
        const def = list.find((s) => s.isDefault) ?? list[0];
        const chosen = (fromStored ?? def)?.key;
        if (chosen) setActiveSessionKey(chosen);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  const sendControlFrame = useCallback((type: string): boolean => {
    const sock = wsRef.current;
    if (sock?.readyState !== WebSocket.OPEN) return false;
    sock.send(JSON.stringify({ type }));
    return true;
  }, []);

  useEffect(() => {
    if (!activeSessionKey) return;
    localStorage.setItem("familiar.activeSession", activeSessionKey);

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectAttempts = 0;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let resyncTimer: number | null = null;

    lastEventIdRef.current = null;
    activeAssistantMessageIdsRef.current.clear();
    lastEventAtRef.current = Date.now();
    resetPendingLatestAssistantAction();

    const resetTimer = window.setTimeout(() => {
      if (cancelled) return;
      setPendingLatestAssistantAction(undefined);
      setMessages([]);
      setHasOlder(false);
      setHistoryLoaded(false);
      setStreaming(false);
    }, 0);

    fetchHistory(activeSessionKey, HISTORY_PAGE)
      .then((res) => {
        if (!cancelled) applyHistory(res);
      })
      .catch(() => {
        if (!cancelled) setHistoryLoaded(true);
      });

    const refreshHistory = async (): Promise<void> => {
      const res = await fetchHistory(activeSessionKey, loadedDepth());
      if (!cancelled) applyHistory(res);
    };

    const refreshHistoryQuietly = (): void => {
      void refreshHistory().catch(() => undefined);
    };

    const recoverTransport = (): void => {
      if (cancelled) return;
      if (!lastEventIdRef.current) refreshHistoryQuietly();
      const socket = wsRef.current;
      if (socket && socket.readyState !== WebSocket.CLOSED) {
        socket.close(4000, "stale");
        return;
      }
    };

    const recoverIfStale = (): void => {
      if (cancelled) return;
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastEventAtRef.current < STALE_SOCKET_MS) return;
      recoverTransport();
    };

    const stopHeartbeat = (): void => {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    };

    const scheduleLatestAssistantActionRecovery = (): void => {
      stopLatestAssistantActionResync();
      latestAssistantActionResyncTimerRef.current = window.setTimeout(() => {
        latestAssistantActionResyncTimerRef.current = null;
        if (cancelled || !pendingLatestAssistantActionRef.current) return;
        refreshHistoryQuietly();
        recoverTransport();
      }, SEND_RESYNC_DELAY_MS);
    };
    scheduleLatestAssistantActionRecoveryRef.current = scheduleLatestAssistantActionRecovery;

    const sendHeartbeat = (): void => {
      if (cancelled || document.visibilityState !== "visible") return;
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastEventAtRef.current > HEARTBEAT_TIMEOUT_MS) {
        recoverTransport();
        return;
      }
      try {
        socket.send(JSON.stringify({ type: "ping" }));
      } catch {
        recoverTransport();
      }
    };

    const startHeartbeat = (): void => {
      stopHeartbeat();
      heartbeatTimer = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
    };

    const connect = () => {
      if (cancelled) return;
      setConnection("connecting");
      const socket = new WebSocket(streamUrl(activeSessionKey));
      ws = socket;
      wsRef.current = socket;

      socket.addEventListener("open", () => {
        if (cancelled) return;
        reconnectAttempts = 0;
        setConnection("open");
        lastEventAtRef.current = Date.now();
        socket.send(JSON.stringify({ type: "hello", lastEventId: lastEventIdRef.current }));
        startHeartbeat();
      });

      socket.addEventListener("message", (e) => {
        if (cancelled) return;
        lastEventAtRef.current = Date.now();
        try {
          const data = JSON.parse(e.data) as StreamFrame;
          if (data.type === "pong") return;
          handleEventRef.current(data);
        } catch {
          /* ignore malformed frame */
        }
      });

      socket.addEventListener("close", () => {
        if (cancelled) return;
        stopHeartbeat();
        if (wsRef.current === socket) wsRef.current = null;
        setConnection("closed");
        const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** reconnectAttempts);
        reconnectAttempts += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      });

      socket.addEventListener("error", () => {
        if (cancelled) return;
        setConnection("error");
        if (wsRef.current === socket && socket.readyState !== WebSocket.CLOSED) {
          socket.close(4000, "error");
        }
      });
    };

    connect();
    refreshContext();

    const onVisibilityChange = (): void => {
      recoverIfStale();
    };
    const onFocus = (): void => {
      recoverIfStale();
    };
    const onPageShow = (): void => {
      recoverIfStale();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onPageShow);

    sendRef.current = async (text: string, attachments: File[] = []) => {
      const trimmed = text.trim();
      if (!trimmed && attachments.length === 0) return;
      const control = attachments.length === 0 ? parseControlCommandText(trimmed) : undefined;
      if (control) {
        const result = await sendControlCommandApi(control.command, control.args, activeSessionKey);
        appendSystemMessage(result.message);
        refreshContext();
        return;
      }
      const messageId = uid();
      const result = await sendMessageApi(trimmed, messageId, activeSessionKey, attachments);
      if (resyncTimer) clearTimeout(resyncTimer);
      resyncTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (messagesRef.current.some((message) => message.id === result.id)) return;
        refreshHistoryQuietly();
        recoverTransport();
      }, SEND_RESYNC_DELAY_MS);
    };

    dispatchLatestAssistantActionRef.current = async (action: LatestAssistantControlAction) => {
      if (!sendControlFrame(action)) {
        await sendLatestAssistantActionApi(action, activeSessionKey);
      }
      scheduleLatestAssistantActionRecovery();
    };

    return () => {
      cancelled = true;
      contextRefreshRef.current += 1;
      clearTimeout(resetTimer);
      if (resyncTimer) clearTimeout(resyncTimer);
      stopLatestAssistantActionResync();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      stopHeartbeat();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onPageShow);
      if (wsRef.current === ws) wsRef.current = null;
      scheduleLatestAssistantActionRecoveryRef.current = () => undefined;
      ws?.close();
    };
  }, [
    activeSessionKey,
    appendSystemMessage,
    applyHistory,
    loadedDepth,
    resetPendingLatestAssistantAction,
    sendControlFrame,
    refreshContext,
    stopLatestAssistantActionResync,
  ]);

  const send = useCallback(
    (text: string, attachments: File[] = []) => sendRef.current(text, attachments),
    [],
  );
  const selectSession = useCallback((key: string) => setActiveSessionKey(key), []);

  const abort = useCallback(() => {
    sendControlFrame("abort");
  }, [sendControlFrame]);

  const retry = useCallback(() => {
    if (pendingLatestAssistantActionRef.current || streaming) return;
    const messageId = latestAssistantMessageId();
    if (!messageId) {
      appendSystemMessage("nothing to retry");
      return;
    }
    beginPendingLatestAssistantAction("retry", messageId);
    void dispatchLatestAssistantActionRef.current("retry").catch((error) => {
      clearPendingLatestAssistantAction();
      appendSystemMessage(error instanceof Error ? error.message : String(error), "error");
    });
  }, [
    appendSystemMessage,
    beginPendingLatestAssistantAction,
    clearPendingLatestAssistantAction,
    latestAssistantMessageId,
    streaming,
  ]);

  const deleteLatest = useCallback(() => {
    if (pendingLatestAssistantActionRef.current || streaming) return;
    const messageId = latestAssistantMessageId();
    if (!messageId) {
      appendSystemMessage("nothing to delete");
      return;
    }
    beginPendingLatestAssistantAction("delete", messageId);
    void dispatchLatestAssistantActionRef.current("delete").catch((error) => {
      clearPendingLatestAssistantAction();
      appendSystemMessage(error instanceof Error ? error.message : String(error), "error");
    });
  }, [
    appendSystemMessage,
    beginPendingLatestAssistantAction,
    clearPendingLatestAssistantAction,
    latestAssistantMessageId,
    streaming,
  ]);

  const editLatest = useCallback(
    async (text: string) => {
      if (pendingLatestAssistantActionRef.current || streaming) return;
      const messageId = latestAssistantMessageId();
      if (!messageId) {
        appendSystemMessage("nothing to edit");
        return;
      }
      beginPendingLatestAssistantAction("edit", messageId);
      try {
        await editLatestAssistantApi(text, activeSessionKey);
        scheduleLatestAssistantActionRecoveryRef.current();
      } catch (error) {
        clearPendingLatestAssistantAction();
        appendSystemMessage(error instanceof Error ? error.message : String(error), "error");
        throw error;
      }
    },
    [
      activeSessionKey,
      appendSystemMessage,
      beginPendingLatestAssistantAction,
      clearPendingLatestAssistantAction,
      latestAssistantMessageId,
      streaming,
    ],
  );

  // shown at once; the stream's message_reacted confirms it, and a refusal puts the old one back
  const react = useCallback(
    (messageId: string, emoji: string) => {
      let before: string | undefined;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          before = m.reaction;
          return { ...m, reaction: emoji || undefined };
        }),
      );
      void reactToMessage(messageId, emoji, activeSessionKey).catch((error) => {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reaction: before } : m)));
        appendSystemMessage(error instanceof Error ? error.message : String(error), "error");
      });
    },
    [activeSessionKey, appendSystemMessage],
  );

  const notifyNewChat = useCallback(() => {
    appendSystemMessage("started fresh", "reset");
    refreshContext();
  }, [appendSystemMessage, refreshContext]);

  return {
    messages,
    connection,
    personaName,
    sessions,
    activeSessionKey,
    historyLoaded,
    hasOlder,
    loadOlder,
    streaming,
    pendingLatestAssistantAction,
    selectSession,
    send,
    abort,
    retry,
    deleteLatest,
    editLatest,
    react,
    notifyNewChat,
  };
}
