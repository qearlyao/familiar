import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { isSingleEmoji } from "../../../src/conversation/reactions.js";
import { copyToClipboard } from "@/lib/clipboard";
import { IconCheck, IconCopy, IconPlus, IconSmile } from "./organicIcons";
import "./reactions.css";

/** the few you'd reach for; + takes any other from the device's own emoji */
const QUICK_REACTIONS = ["❤️", "😂", "🥹", "😮", "😢", "👍"];

/** how long a finger rests on a reply before it counts as a press, and how far it may drift meanwhile */
const PRESS_MS = 450;
const PRESS_SLOP_PX = 10;
/** how soon after a press's lift a click still belongs to that lift */
const LIFT_CLICK_MS = 400;

/** a page can't open the system's emoji panel itself; this says how to, where there's a shortcut */
function emojiHint(): string {
  const platform = navigator.userAgent;
  if (/iPhone|iPad|Android/.test(platform)) return "tap 😀 on your keyboard";
  if (/Mac/.test(platform)) return "⌃⌘ space for emoji";
  if (/Windows/.test(platform)) return "win + . for emoji";
  return "type an emoji";
}

/** the first emoji in what was typed or picked, if there is one */
function firstEmoji(text: string): string | undefined {
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
    if (isSingleEmoji(segment)) return segment;
  }
  return undefined;
}

/** the emoji the other side put on a message, sitting on its edge */
export function ReactionBadge({ emoji, side }: { emoji?: string; side: "yours" | "theirs" }) {
  if (!emoji) return null;
  return (
    <span className="chat-reaction" data-side={side} role="img" aria-label={`reacted ${emoji}`}>
      {emoji}
    </span>
  );
}

function Strip({ current, copyText, onPick, onClose }: { current?: string; copyText?: string; onPick: (emoji: string) => void; onClose: () => void }) {
  const [picking, setPicking] = useState(false);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const copy = () =>
    void copyToClipboard(copyText ?? "").then(() => {
      setCopied(true);
      setTimeout(onClose, 700);
    }, (error) => console.error("[reactions] copy failed", error));
  return (
    <div className="chat-react-strip" role="menu" aria-label="react" data-picking={picking || undefined}>
      {QUICK_REACTIONS.map((choice) => (
        <button key={choice} type="button" role="menuitemradio" aria-checked={choice === current} onClick={() => onPick(choice === current ? "" : choice)}>
          {choice}
        </button>
      ))}
      <button
        type="button"
        role="menuitem"
        className="chat-react-tool is-first"
        aria-label="any emoji"
        title="any emoji"
        onClick={() => {
          setPicking(true);
          // focused in the tap itself, or a phone won't raise its keyboard
          input.current?.focus();
        }}
      >
        <IconPlus size={16} />
      </button>
      {/* always there, so the tap on + can focus it; it opens out only while picking */}
      <input
        ref={input}
        className="chat-react-any"
        aria-label="any emoji"
        placeholder={emojiHint()}
        enterKeyHint="done"
        autoComplete="off"
        tabIndex={picking ? 0 : -1}
        onChange={(event) => {
          const emoji = firstEmoji(event.target.value);
          if (emoji) onPick(emoji);
          else event.target.value = "";
        }}
      />
      {copyText && (
        <button type="button" role="menuitem" className="chat-react-tool" aria-label={copied ? "copied" : "copy the words"} onClick={copy}>
          {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
        </button>
      )}
    </div>
  );
}

type Opened = { from: "corner" | "badge" } | { from: "press"; top: number };

/**
 * Your reaction on one of its replies, and the badge once you've picked. With a mouse, a quiet face shows on
 * hover, stuck to the reply: beside its name in letters, centred beside its first bubble in texts. On touch, a
 * long press anywhere on the reply opens the strip where the finger is; it takes over the press that would
 * select text, so the strip carries copy too. Tapping the badge opens it as well, and the emoji you already
 * chose takes it back.
 */
export function ReactToReply({ emoji, copyText, onReact }: { emoji?: string; copyText: string; onReact: (emoji: string) => void }) {
  const [open, setOpen] = useState<Opened>();
  const [place, setPlace] = useState<CSSProperties>();
  const corner = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLDivElement>(null);
  const press = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key !== "Escape" : [corner, badge, press].some((ref) => ref.current?.contains(event.target as Node))) return;
      setOpen(undefined);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  // the face follows the reply's name, or its first bubble, wherever they land as the room resizes
  useLayoutEffect(() => {
    const face = corner.current;
    const turn = face?.offsetParent;
    const group = face?.closest(".chat-turn-group");
    if (!face || !turn || !group || !window.matchMedia("(hover: hover)").matches) return;
    const measure = () => {
      const bubble = group.querySelector(".chat-bubble:not(.is-bare)") ?? group.querySelector(".chat-bubble");
      const speaker = group.querySelector(".chat-assistant-turn > .chat-speaker");
      if (!bubble && !speaker) return setPlace(undefined);
      // the name's own words, not its row: the row stretches across the turn
      const words = document.createRange();
      if (speaker) words.selectNodeContents(speaker);
      const at = bubble ? bubble.getBoundingClientRect() : words.getBoundingClientRect();
      const origin = turn.getBoundingClientRect();
      const size = face.offsetWidth;
      setPlace(
        bubble
          ? { left: at.right - origin.left + 6, top: at.top - origin.top + (at.height - size) / 2 }
          : { left: at.right - origin.left + 4, top: at.top - origin.top + (at.height - size) / 2 },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    return () => observer.disconnect();
  }, []);

  // the long press, on the whole turn group (a reply's tool rows included), for touch only
  useEffect(() => {
    const turn = corner.current?.closest(".chat-assistant-turn");
    const group = corner.current?.closest(".chat-turn-group");
    if (!turn || !group || !window.matchMedia("(hover: none)").matches) return;
    let timer: number | undefined;
    let start: { x: number; y: number } | undefined;
    // the lift that ends a press is not also a tap on the turn. Chrome sends a click for that lift and iOS
    // Safari doesn't, so only a click right after it is swallowed; one held for "the next click" ate the tap on +
    let pressed = false;
    let liftedAt = Number.NEGATIVE_INFINITY;
    const lift = () => {
      if (pressed) liftedAt = performance.now();
      pressed = false;
      cancel();
    };
    const click = (event: Event) => {
      if (performance.now() - liftedAt > LIFT_CLICK_MS) return;
      liftedAt = Number.NEGATIVE_INFINITY;
      event.stopPropagation();
      event.preventDefault();
    };
    const cancel = () => {
      window.clearTimeout(timer);
      timer = undefined;
      start = undefined;
    };
    const down = (event: Event) => {
      const pointer = event as PointerEvent;
      if (pointer.pointerType !== "touch" || (pointer.target as Element).closest("button, a, input, textarea, audio, video, .chat-react-strip")) return;
      start = { x: pointer.clientX, y: pointer.clientY };
      timer = window.setTimeout(() => {
        timer = undefined;
        // the strip rises just above the finger, so the finger doesn't cover it
        setOpen({ from: "press", top: pointer.clientY - turn.getBoundingClientRect().top });
        pressed = true;
      }, PRESS_MS);
    };
    const move = (event: Event) => {
      const pointer = event as PointerEvent;
      if (start && Math.hypot(pointer.clientX - start.x, pointer.clientY - start.y) > PRESS_SLOP_PX) cancel();
    };
    // Android answers a long press with a menu of its own
    const menu = (event: Event) => event.preventDefault();
    group.addEventListener("pointerdown", down);
    group.addEventListener("pointermove", move);
    group.addEventListener("pointerup", lift);
    group.addEventListener("click", click, { capture: true });
    group.addEventListener("pointercancel", lift);
    group.addEventListener("contextmenu", menu);
    return () => {
      cancel();
      group.removeEventListener("pointerdown", down);
      group.removeEventListener("pointermove", move);
      group.removeEventListener("pointerup", lift);
      group.removeEventListener("click", click, { capture: true });
      group.removeEventListener("pointercancel", lift);
      group.removeEventListener("contextmenu", menu);
    };
  }, []);

  const close = () => setOpen(undefined);
  const pick = (choice: string) => {
    close();
    onReact(choice);
  };
  const toggle = (from: "corner" | "badge") => setOpen((was) => (was?.from === from ? undefined : { from }));

  return (
    <>
      <div ref={corner} className="chat-react-corner" style={place} data-open={open?.from === "corner" || undefined}>
        <button type="button" className="chat-react-trigger" aria-expanded={open?.from === "corner"} title="react" aria-label="react" onClick={() => toggle("corner")}>
          <IconSmile size={15} />
        </button>
        {open?.from === "corner" && <Strip current={emoji} onPick={pick} onClose={close} />}
      </div>
      {open?.from === "press" && (
        <div ref={press} className="chat-react-press" style={{ top: open.top }}>
          <Strip current={emoji} copyText={copyText} onPick={pick} onClose={close} />
        </div>
      )}
      {emoji && (
        <div ref={badge} className="chat-react-badge">
          <button type="button" className="chat-reaction" data-side="theirs" aria-expanded={open?.from === "badge"} aria-label={`you reacted ${emoji}; change it`} onClick={() => toggle("badge")}>
            {emoji}
          </button>
          {open?.from === "badge" && <Strip current={emoji} onPick={pick} onClose={close} />}
        </div>
      )}
    </>
  );
}
