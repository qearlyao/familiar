import { useEffect, useRef, useState } from "react";
import { IconCheck, IconCopy, IconSmile } from "./organicIcons";
import "./reactions.css";

/** the few you'd reach for; the agent can use any emoji, but a tap only needs these */
const QUICK_REACTIONS = ["❤️", "😂", "🥹", "😮", "😢", "👍"];

/** how long a finger rests on a reply before it counts as a press, and how far it may drift meanwhile */
const PRESS_MS = 450;
const PRESS_SLOP_PX = 10;

/** the emoji the other side put on a message, sitting on its edge */
export function ReactionBadge({ emoji, side }: { emoji?: string; side: "yours" | "theirs" }) {
  if (!emoji) return null;
  return (
    <span className="chat-reaction" data-side={side} role="img" aria-label={`reacted ${emoji}`}>
      {emoji}
    </span>
  );
}

type Opened = { from: "corner" | "badge" } | { from: "press"; top: number };

/**
 * Your reaction on one of its replies, and the badge once you've picked. With a mouse, a quiet face in the
 * turn's corner shows on hover. On touch, a long press anywhere on the reply opens the strip where the finger
 * is; it takes over the press that would select text, so the strip carries copy too. Tapping the badge opens
 * it as well, and the emoji you already chose takes it back.
 */
export function ReactToReply({ emoji, copyText, onReact }: { emoji?: string; copyText: string; onReact: (emoji: string) => void }) {
  const [open, setOpen] = useState<Opened>();
  const [copied, setCopied] = useState(false);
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

  // the long press, on the whole turn group (a reply's tool rows included), for touch only
  useEffect(() => {
    const turn = corner.current?.closest(".chat-assistant-turn");
    const group = corner.current?.closest(".chat-turn-group");
    if (!turn || !group || !window.matchMedia("(hover: none)").matches) return;
    let timer: number | undefined;
    let start: { x: number; y: number } | undefined;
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
        // the lift that ends the press is not also a tap on the turn
        window.addEventListener("click", (click) => {
          click.stopPropagation();
          click.preventDefault();
        }, { capture: true, once: true });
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
    group.addEventListener("pointerup", cancel);
    group.addEventListener("pointercancel", cancel);
    group.addEventListener("contextmenu", menu);
    return () => {
      cancel();
      group.removeEventListener("pointerdown", down);
      group.removeEventListener("pointermove", move);
      group.removeEventListener("pointerup", cancel);
      group.removeEventListener("pointercancel", cancel);
      group.removeEventListener("contextmenu", menu);
    };
  }, []);

  const pick = (choice: string) => {
    setOpen(undefined);
    onReact(choice === emoji ? "" : choice);
  };
  const copy = () =>
    void navigator.clipboard.writeText(copyText).then(() => {
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        setOpen(undefined);
      }, 700);
    });
  const strip = (withCopy = false) => (
    <div className="chat-react-strip" role="menu" aria-label="react">
      {QUICK_REACTIONS.map((choice) => (
        <button key={choice} type="button" role="menuitemradio" aria-checked={choice === emoji} onClick={() => pick(choice)}>
          {choice}
        </button>
      ))}
      {withCopy && copyText && (
        <button type="button" role="menuitem" className="chat-react-copy" aria-label={copied ? "copied" : "copy the words"} onClick={copy}>
          {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
        </button>
      )}
    </div>
  );
  const toggle = (from: "corner" | "badge") => setOpen((was) => (was?.from === from ? undefined : { from }));

  return (
    <>
      <div ref={corner} className="chat-react-corner" data-open={open?.from === "corner" || undefined}>
        <button type="button" className="chat-react-trigger" aria-expanded={open?.from === "corner"} title="react" aria-label="react" onClick={() => toggle("corner")}>
          <IconSmile size={15} />
        </button>
        {open?.from === "corner" && strip()}
      </div>
      {open?.from === "press" && (
        <div ref={press} className="chat-react-press" style={{ top: open.top }}>
          {strip(true)}
        </div>
      )}
      {emoji && (
        <div ref={badge} className="chat-react-badge">
          <button type="button" className="chat-reaction" data-side="theirs" aria-expanded={open?.from === "badge"} aria-label={`you reacted ${emoji}; change it`} onClick={() => toggle("badge")}>
            {emoji}
          </button>
          {open?.from === "badge" && strip()}
        </div>
      )}
    </>
  );
}
