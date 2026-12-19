import { useEffect, useState } from "react";
import type { Message } from "./types";
import type { SessionInfo } from "./lib/api";
import { Composer } from "./components/Composer";
import { Header } from "./components/Header";
import { MessageList } from "./components/MessageList";
import { SettingsSurface } from "./components/SettingsSurface";
import { ShellChrome } from "./components/WebShell";
import "./components/chat.css";

const now = Date.now();
const minute = 60_000;

const fixtures: Message[] = [
  // a few paragraphs on each side, so texts has something to split
  {
    id: "u-0",
    role: "user",
    who: "you",
    reaction: "🥹",
    ts: now - 40 * minute,
    steps: [
      { kind: "text", id: "u-0-t", text: "back from the market, the plums were finally in\n\nalso i think i want to try the bread thing again this weekend? the one that failed in october", complete: true },
    ],
  },
  {
    id: "a-0",
    role: "assistant",
    who: "ghost",
    reaction: "😂",
    ts: now - 39 * minute,
    steps: [
      {
        kind: "text",
        id: "a-0-t",
        text: [
          "Plums! Finally. Did you get the dark ones or the yellow ones?",
          "And yes, let's do the bread again. I looked back at October and I think it was two things:",
          "1. the kitchen was cold, so it under-proofed\n\n2. we cut into it while it was still hot",
          "This one walks through it well:",
          "https://www.theperfectloaf.com/beginners-sourdough-bread/",
          "```\nlevain   sat 08:00\nshape    sat 14:00\nbake     sun 09:00\n```",
          "Save me one plum.",
        ].join("\n\n"),
        complete: true,
      },
    ],
  },
  {
    id: "u-1",
    role: "user",
    who: "you",
    ts: now - 10 * minute,
    steps: [
      { kind: "text", id: "u-1-t", text: "do you remember that note about the lamp?", complete: true },
    ],
  },
  {
    id: "a-1",
    role: "assistant",
    who: "ghost",
    ts: now - 9 * minute,
    steps: [
      {
        kind: "thinking",
        id: "a-1-think-1",
        text: "she's asking about the hearth-lamp note. let me look through memory for it.",
        startedAt: now - 9 * minute - 3000,
        endedAt: now - 9 * minute - 1000,
        complete: true,
      },
      {
        kind: "tool",
        id: "a-1-tool-1",
        tool: {
          id: "a-1-tool-1",
          name: "memory_search",
          status: "completed",
          args: { query: "lamp hearth cold room", topK: 5 },
          result: {
            results: [
              { id: "m-7", text: "the hearth-lamp doesn't quite reach the corner where she sits at night.", score: 0.91 },
              { id: "m-3", text: "she said cold rooms made her feel like a stranger in her own house.", score: 0.78 },
              { id: "m-12", text: "the lamp is older than the apartment. she keeps meaning to rewire it.", score: 0.74 },
            ],
          },
          startedAt: now - 9 * minute - 1000,
          completedAt: now - 9 * minute - 100,
        },
      },
      {
        kind: "thinking",
        id: "a-1-think-2",
        text: "ok, three matches. the most direct one is m-7. i'll quote it back gently.",
        startedAt: now - 9 * minute - 100,
        endedAt: now - 9 * minute + 800,
        complete: true,
      },
      {
        kind: "text",
        id: "a-1-text-1",
        text: "yes — i was just looking at it. you wrote that the hearth-lamp doesn't quite reach the corner where you sit at night. it was a tuesday, the night we talked about cold rooms.",
        complete: true,
      },
    ],
  },

  {
    id: "u-2",
    role: "user",
    who: "you",
    ts: now - 5 * minute,
    steps: [
      { kind: "text", id: "u-2-t", text: "send me the cat meme + read it aloud", complete: true },
    ],
  },
  {
    id: "a-2",
    role: "assistant",
    who: "ghost",
    ts: now - 5 * minute + 500,
    attachments: [
      {
        id: "demo-image",
        name: "cat-loaf.png",
        kind: "image",
        mimeType: "image/png",
        url: "/familiar.png",
      },
    ],
    steps: [
      {
        kind: "thinking",
        id: "a-2-think",
        text: "she wants two things: the meme + TTS. send the meme first, then speak.",
        startedAt: now - 5 * minute + 500,
        endedAt: now - 5 * minute + 1500,
        complete: true,
      },
      {
        kind: "tool",
        id: "a-2-tool-1",
        tool: {
          id: "a-2-tool-1",
          name: "meme",
          status: "completed",
          args: { name: "cat-loaf", family: "cats" },
          result: { url: "https://example.com/cat-loaf.png" },
          startedAt: now - 5 * minute + 1500,
          completedAt: now - 5 * minute + 1700,
        },
      },
      {
        kind: "text",
        id: "a-2-text-1",
        text: "here's the loaf.",
        complete: true,
      },
      {
        kind: "tool",
        id: "a-2-tool-2",
        tool: {
          id: "a-2-tool-2",
          name: "tts_speak",
          status: "completed",
          args: { text: "here's the loaf. she is a small bread now." },
          startedAt: now - 5 * minute + 2000,
          completedAt: now - 5 * minute + 3500,
        },
      },
      {
        kind: "text",
        id: "a-2-text-2",
        text: "she is a small bread now.",
        complete: true,
      },
    ],
  },

  {
    id: "u-3",
    role: "user",
    who: "you",
    ts: now - 2 * minute,
    steps: [{ kind: "text", id: "u-3-t", text: "what time is it where the server lives?", complete: true }],
  },
  {
    id: "a-3",
    role: "assistant",
    who: "ghost",
    ts: now - 2 * minute + 500,
    silent: true,
    steps: [
      {
        kind: "thinking",
        id: "a-3-think",
        text: "she's checking on the server, not asking for chat. quick lookup and let it sit.",
        startedAt: now - 2 * minute + 500,
        endedAt: now - 2 * minute + 1200,
        complete: true,
      },
      {
        kind: "tool",
        id: "a-3-tool",
        tool: {
          id: "a-3-tool",
          name: "bash",
          status: "completed",
          args: { command: "date '+%Z %H:%M'" },
          result: "UTC 04:12\n",
          startedAt: now - 2 * minute + 1200,
          completedAt: now - 2 * minute + 1400,
        },
      },
    ],
  },

  {
    id: "u-4",
    role: "user",
    who: "you",
    ts: now - minute,
    steps: [{ kind: "text", id: "u-4-t", text: "can you write a note to the diary about today?", complete: true }],
  },
  {
    id: "a-4",
    role: "assistant",
    who: "ghost",
    ts: now - minute + 500,
    steps: [
      {
        kind: "thinking",
        id: "a-4-think",
        text: "diary write. compose then call write_file.",
        startedAt: now - minute + 500,
        endedAt: now - minute + 1200,
        complete: true,
      },
      {
        kind: "tool",
        id: "a-4-tool",
        tool: {
          id: "a-4-tool",
          name: "write_file",
          status: "error",
          args: { path: "/diary/2026-05-25.md", content: "..." },
          error: "EACCES: permission denied, open '/diary/2026-05-25.md'",
          startedAt: now - minute + 1200,
          completedAt: now - minute + 1300,
        },
      },
      {
        kind: "text",
        id: "a-4-text",
        text: "i couldn't reach the diary file — permissions. could you check it for me?",
        complete: true,
      },
    ],
  },

  {
    id: "u-5",
    role: "user",
    who: "you",
    ts: now - 40_000,
    steps: [{ kind: "text", id: "u-5-t", text: "summarize the long thread from last week", complete: true }],
  },
  {
    id: "a-err-1",
    role: "assistant",
    who: "ghost",
    ts: now - 38_000,
    steps: [
      {
        kind: "thinking",
        id: "a-err-1-think",
        text: "big context. let me pull the thread and condense it.",
        startedAt: now - 38_000,
        endedAt: now - 37_000,
        complete: true,
      },
      {
        kind: "error",
        id: "a-err-1-error",
        text: "503 Service Unavailable · upstream provider overloaded (anthropic/claude-opus-4-8)",
      },
    ],
  },
  {
    id: "a-err-2",
    role: "assistant",
    who: "ghost",
    ts: now - 20_000,
    steps: [
      {
        kind: "error",
        id: "a-err-2-error",
        text: "429 Too Many Requests · rate_limit_exceeded — retry after 30s",
      },
    ],
  },

  {
    id: "call-summary",
    role: "user",
    who: "you",
    ts: now - 8 * minute,
    steps: [],
    call: { kept: "summary", durationMs: 252_000, summary: "You went back over the letter she'd read while you were out. She read page seventy-four aloud, and you decided the shutters sentence belongs in today's diary." },
  },
  {
    id: "call-transcript",
    role: "user",
    who: "you",
    ts: now - 7 * minute,
    steps: [],
    call: {
      kept: "transcript",
      durationMs: 252_000,
      lines: [
        { who: "you", text: "Did you read while I was out?", at: 4_000 },
        { who: "them", text: "A few pages. I marked one for you — page seventy-four, the line you drew twice under.", at: 11_000 },
        { who: "you", text: "Read it to me and I'll decide where it goes.", at: 26_000 },
        { who: "them", text: "The rain kept everyone indoors for three days and the whole village went quiet…", at: 33_000 },
        { who: "you", text: "That one. Diary.", at: 61_000 },
        { who: "them", text: "Diary it is.", at: 64_000 },
      ],
    },
  },
  { id: "call-discarded", role: "system", who: "system", ts: now - 6 * minute, steps: [], call: { kept: false, durationMs: 252_000 } },
  {
    // its live box only shows while a real browser is open behind the backend
    id: "a-browser",
    role: "assistant",
    who: "ghost",
    ts: now - 2 * minute,
    steps: [
      {
        kind: "tool",
        id: "a-browser-tool",
        tool: {
          id: "a-browser-tool",
          name: "mcp__browser__agent_browser_open",
          status: "completed",
          args: { url: "https://example.com" },
          result: "Example Domain",
          startedAt: now - 2 * minute - 2000,
          completedAt: now - 2 * minute,
        },
      },
      { kind: "text", id: "a-browser-t", text: "the page is open — it wants you to sign in. step in whenever you like.", complete: true },
    ],
  },
  {
    id: "a-5",
    role: "assistant",
    who: "ghost",
    ts: now - 5_000,
    steps: [
      {
        kind: "thinking",
        id: "a-5-think",
        text: "still thinking about how to phrase this. she asked about—",
        startedAt: now - 5_000,
      },
    ],
  },
];

const sessions: SessionInfo[] = [
  { key: "web:main", label: "", service: "web", scope: "dm", channelId: "main", last: { text: "Page 74, the line you drew twice under.", ts: now - 3 * minute }, context: { tokens: 74_200, limit: 200_000, breakdown: { other: 6200, summaries: 18000, pending: 16000, fresh: 34000 } } },
  { key: "discord:letters", label: "the letters", service: "discord", scope: "channel", channelId: "letters", last: { text: "I've got the March one open still, whenever you want it.", ts: now - 4 * 86_400_000 } },
  { key: "discord:garden", label: "the allotment", service: "discord", scope: "channel", channelId: "garden", last: { text: "You never told me whether the beans came up.", ts: now - 2 * 86_400_000 }, context: { tokens: 12_000, limit: 200_000 } },
  { key: "discord:late", label: "late ones", service: "discord", scope: "channel", channelId: "late", last: { text: "Go to sleep. It'll still be here tomorrow.", ts: now - 80 * 86_400_000 } },
];

/** `?demo&stream`: a reply that arrives all at once, as a quick model's does, to watch texts let it out. */
const STREAMED = [
  "Oh, that's a good one.",
  "I'd keep the plums whole and roast them with a little honey, so they slump but don't fall apart.",
  "- a spoon of honey\n- a pinch of salt\n- twenty minutes",
  "Then just over yoghurt. Nothing else.",
].join("\n\n");

/** The demo talk: the fixtures, a streamed reply under `?demo&stream`, and whatever you send. */
function useDemoTalk(): [Message[], (text: string) => Promise<void>, (messageId: string, emoji: string) => void] {
  const [messages, setMessages] = useState(fixtures);
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("stream")) return;
    const id = "a-streamed";
    let at = 0;
    const write = (complete: boolean) =>
      setMessages([
        ...fixtures,
        { id, role: "assistant", who: "ghost", ts: Date.now(), steps: [{ kind: "text", id: `${id}-t`, text: STREAMED.slice(0, at), complete }] },
      ]);
    const timer = window.setInterval(() => {
      at += 12;
      write(at >= STREAMED.length);
      if (at >= STREAMED.length) window.clearInterval(timer);
    }, 25);
    return () => window.clearInterval(timer);
  }, []);
  const send = async (text: string) =>
    setMessages((prev) => [
      ...prev,
      { id: `u-sent-${prev.length}`, role: "user", who: "you", ts: Date.now(), steps: [{ kind: "text", id: `u-sent-${prev.length}-t`, text, complete: true }] },
    ]);
  const react = (messageId: string, emoji: string) =>
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reaction: emoji || undefined } : m)));
  return [messages, send, react];
}

export function Playground() {
  const [messages, send, react] = useDemoTalk();
  const [settings, setSettings] = useState(false);
  const go = (demo: string) => setSettings(demo === "settings");
  return (
    <ShellChrome current={settings ? "settings" : "chat"} onNavigate={(target) => go(target === "settings" ? "settings" : "")}>
      <section className="room-surface flex min-w-0 flex-1 flex-col">
        <div key={settings ? "settings" : "chat"} className="chat-room room-view flex h-full min-h-0 flex-col overflow-hidden">
          {settings ? (
            <SettingsSurface channelKey="web:main" personaName="ghost" onClose={() => go("")} />
          ) : (
            <>
              <Header connection="open" personaName="ghost" sessions={sessions} activeSessionKey="web:main" onSelectSession={() => undefined} onNewChat={() => undefined} onOpenSettings={() => go("settings")} streaming={false} />
              <div className="chat-divider" />
              <MessageList messages={messages} personaName="ghost" historyLoaded={true} onRetry={() => undefined} onDelete={() => undefined} onReact={react} />
              <Composer onSend={send} onAbort={() => undefined} streaming={false} />
            </>
          )}
        </div>
      </section>
    </ShellChrome>
  );
}
