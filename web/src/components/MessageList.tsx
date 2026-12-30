import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Message } from "../types";
import { BrowserTurn, usesBrowser } from "@/lib/browserTurn";
import { CallEntry } from "./CallEntry";
import { MessageBubble } from "./MessageBubble";
import { TextsMode, useMessageLook, type MessageLook } from "@/lib/messageLook";
import "./texts.css";

const GAP_MS = 30 * 60 * 1000;
const SUSPEND_FOLLOW_THRESHOLD_PX = 50;
const RESUME_FOLLOW_THRESHOLD_PX = 10;
/** how close to the top before the turns above are asked for */
const LOAD_OLDER_THRESHOLD_PX = 320;

function formatGap(ts: number, prevTs: number): string {
  const now = new Date(ts);
  const prev = new Date(prevTs);
  const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase();
  if (now.toDateString() === prev.toDateString()) return time;
  const today = new Date();
  const sameYear = now.getFullYear() === today.getFullYear();
  const datePart = now
    .toLocaleDateString([], {
      weekday: "long",
      month: sameYear ? "long" : "short",
      day: "numeric",
      year: sameYear ? undefined : "numeric",
    })
    .toLowerCase();
  return `${datePart} · ${time}`;
}

/** which stretch of the talk is being picked out to keep, and what a tap on a message does */
export interface KeepPicking {
  /** first and last index of the picked span, once something is picked */
  range?: [number, number];
  onPick: (id: string) => void;
}

export interface MessageListHandle {
  /** back down to the newest turn, and following it again */
  toLatest: () => void;
}

/** The turns themselves, with no scrolling of their own: the talk draws them, and so does a clipping. */
export function MessageRows({
  messages,
  personaName,
  dated,
  streaming = false,
  pendingLatestAssistantAction,
  onRetry,
  onDelete,
  onEdit,
  onKeep,
  onReact,
  keep,
  look,
}: {
  messages: Message[];
  personaName: string;
  /** open with the day and hour of the first turn, as a kept moment does */
  dated?: boolean;
  /** how the live talk is wearing its messages; left out, the turns read as letters */
  look?: MessageLook;
  streaming?: boolean;
  pendingLatestAssistantAction?: "retry" | "delete" | "edit";
  onRetry?: () => void;
  onDelete?: () => void;
  onEdit?: (text: string) => Promise<void>;
  onKeep?: () => void;
  onReact?: (messageId: string, emoji: string) => void;
  keep?: KeepPicking;
}) {
  // the actions (and the room their folded row keeps) belong to a reply that is still the last word:
  // once you've answered it, they go the moment you send, not when the next reply starts
  const lastWord = messages.findLastIndex((message) => message.role !== "system");
  const latestAssistantIndex = streaming || keep || messages[lastWord]?.role !== "assistant" ? -1 : lastWord;
  const last = messages.length - 1;
  const browserTurn = useMemo(() => messages.findLast((message) => message.steps.some(usesBrowser))?.id, [messages]);
  // touch has no hover: a tap on a turn shows its actions, a second tap hides them
  const [tapped, setTapped] = useState<string>();
  return (
    <BrowserTurn value={browserTurn}>
    <TextsMode value={look?.style === "texts"}>
    <div
      className="chat-message-list"
      data-keeping={keep ? (keep.range ? "picked" : "") : undefined}
      data-look={look?.style}
      data-tint={look?.style === "texts" ? look.tint : undefined}
    >
      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const showGap = prev != null ? m.ts - prev.ts >= GAP_MS : dated;
        const latest = i === latestAssistantIndex;
        const live = (m.notice === "heartbeat" || m.notice === "cron" || m.notice === "wake") && (i === last || (i === last - 1 && streaming));
        const kept = keep?.range && i >= keep.range[0] && i <= keep.range[1];
        return (
          <div
            key={m.id}
            className="chat-turn-group"
            data-tapped={tapped === m.id || undefined}
            onClick={(event) => {
              if ((event.target as Element).closest("button, a, input, textarea, audio, video")) return;
              setTapped((was) => (was === m.id ? undefined : m.id));
            }}
            {...(keep && {
              role: "button",
              tabIndex: 0,
              "aria-pressed": !!kept,
              "data-kept": kept ? "" : undefined,
              // the whole turn is the target while picking: nothing inside it answers the tap
              onClickCapture: (event) => {
                event.preventDefault();
                event.stopPropagation();
                keep.onPick(m.id);
              },
              onKeyDown: (event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                keep.onPick(m.id);
              },
            })}
          >
            {showGap && <div className="chat-time-divider">{formatGap(m.ts, prev?.ts ?? 0)}</div>}
            {m.call ? (
              <CallEntry call={m.call} ts={m.ts} personaName={personaName} />
            ) : (
              <MessageBubble
                message={m}
                onRetry={latest ? onRetry : undefined}
                onDelete={latest ? onDelete : undefined}
                onEdit={latest ? onEdit : undefined}
                onKeep={latest ? onKeep : undefined}
                // a reply still being written has nothing finished to react to yet
                onReact={keep || (streaming && i === last) ? undefined : onReact}
                pendingLatestAssistantAction={latest ? pendingLatestAssistantAction : undefined}
                live={live}
              />
            )}
          </div>
        );
      })}
    </div>
    </TextsMode>
    </BrowserTurn>
  );
}

export function MessageList({
  messages,
  personaName,
  historyLoaded,
  streaming = false,
  pendingLatestAssistantAction,
  onRetry,
  onDelete,
  onEdit,
  onKeep,
  onReact,
  keep,
  hasOlder = false,
  onLoadOlder,
  onAwayChange,
  handle,
}: {
  messages: Message[];
  personaName: string;
  historyLoaded: boolean;
  streaming?: boolean;
  pendingLatestAssistantAction?: "retry" | "delete" | "edit";
  onRetry?: () => void;
  onDelete?: () => void;
  onEdit?: (text: string) => Promise<void>;
  /** starts picking out a stretch to keep */
  onKeep?: () => void;
  onReact?: (messageId: string, emoji: string) => void;
  keep?: KeepPicking;
  /** more of the talk lies above what's loaded */
  hasOlder?: boolean;
  onLoadOlder?: () => void;
  /** told when the view is a screen or more above the newest turn, and when it comes back */
  onAwayChange?: (away: boolean) => void;
  handle?: RefObject<MessageListHandle | null>;
}) {
  // the live talk is the one place the room's chosen look applies
  const look = useMessageLook();
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followingEndRef = useRef(true);
  const lastMessageIdRef = useRef<string | undefined>(undefined);
  const lastScrollTopRef = useRef(0);
  const lastClientHeightRef = useRef(0);
  const firstMessageIdRef = useRef<string | undefined>(undefined);
  const lastMessage = messages.at(-1);

  const reportAway = useCallback(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    onAwayChange?.(scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop > scroll.clientHeight);
  }, [onAwayChange]);

  const scrollToEnd = useCallback(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    followingEndRef.current = true;
    scroll.scrollTop = scroll.scrollHeight;
    lastScrollTopRef.current = scroll.scrollTop;
    lastClientHeightRef.current = scroll.clientHeight;
  }, []);

  useImperativeHandle(handle, () => ({ toLatest: scrollToEnd }), [scrollToEnd]);

  useLayoutEffect(() => {
    const previousMessageId = lastMessageIdRef.current;
    const nextMessageId = lastMessage?.id;
    lastMessageIdRef.current = nextMessageId;
    if (!historyLoaded || !nextMessageId || nextMessageId === previousMessageId) return;
    if (lastMessage.role === "user" || followingEndRef.current) scrollToEnd();
  }, [historyLoaded, lastMessage?.id, lastMessage?.role, scrollToEnd]);

  // older turns joined above: put the one that was at the top back where it sat, so the page doesn't jump.
  // set from the last known position rather than nudged, so a browser that anchors scroll itself isn't doubled.
  useLayoutEffect(() => {
    const previousFirstId = firstMessageIdRef.current;
    firstMessageIdRef.current = messages[0]?.id;
    if (!previousFirstId || previousFirstId === messages[0]?.id) return;
    const scroll = scrollRef.current;
    const rows = contentRef.current?.firstElementChild;
    const row = rows?.children[messages.findIndex((message) => message.id === previousFirstId)];
    if (!scroll || !rows || !row) return;
    scroll.scrollTop = lastScrollTopRef.current + row.getBoundingClientRect().top - rows.getBoundingClientRect().top;
    lastScrollTopRef.current = scroll.scrollTop;
  }, [messages]);

  // the empty note stands in for the list, so the list is a new element once there is something to show
  const empty = historyLoaded && messages.length === 0;
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    // also fires as soon as it starts watching, which settles "away" for a list that has only just come back
    const observer = new ResizeObserver(() => {
      if (followingEndRef.current) scrollToEnd();
      reportAway();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [scrollToEnd, reportAway, empty]);

  if (empty) {
    return (
      <div className="chat-empty">
        <div className="chat-empty-note">
          <span className="chat-empty-name">{personaName}</span>
          <p>there’s room for whatever’s on your mind.</p>
          <span className="chat-empty-hint">write whenever.</span>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      className="chat-scroll"
      onScroll={(event) => {
        const scroll = event.currentTarget;
        const previousScrollTop = lastScrollTopRef.current;
        const previousClientHeight = lastClientHeightRef.current;
        const distanceFromEnd = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop;
        if (scroll.clientHeight >= previousClientHeight) {
          if (scroll.scrollTop !== 0 && scroll.scrollTop < previousScrollTop && distanceFromEnd > SUSPEND_FOLLOW_THRESHOLD_PX) {
            followingEndRef.current = false;
          } else if (distanceFromEnd < RESUME_FOLLOW_THRESHOLD_PX) {
            followingEndRef.current = true;
          }
        }
        lastScrollTopRef.current = scroll.scrollTop;
        lastClientHeightRef.current = scroll.clientHeight;
        if (hasOlder && scroll.scrollTop < LOAD_OLDER_THRESHOLD_PX) onLoadOlder?.();
        reportAway();
      }}
    >
      <div ref={contentRef}>
        <MessageRows
          messages={messages}
          personaName={personaName}
          streaming={streaming}
          pendingLatestAssistantAction={pendingLatestAssistantAction}
          onRetry={onRetry}
          onDelete={onDelete}
          onEdit={onEdit}
          onKeep={onKeep}
          onReact={onReact}
          keep={keep}
          look={look}
        />
      </div>
    </div>
  );
}
