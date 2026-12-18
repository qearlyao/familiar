import { useEffect, useRef, useState } from "react";
import { IconSmile } from "./organicIcons";
import "./reactions.css";

/** the few you'd reach for; the agent can use any emoji, but a tap only needs these */
const QUICK_REACTIONS = ["❤️", "😂", "🥹", "😮", "😢", "👍"];

/** the emoji the other side put on a message, sitting on its edge */
export function ReactionBadge({ emoji, side }: { emoji?: string; side: "yours" | "theirs" }) {
  if (!emoji) return null;
  return (
    <span className="chat-reaction" data-side={side} role="img" aria-label={`reacted ${emoji}`}>
      {emoji}
    </span>
  );
}

/**
 * Your reaction on one of its replies: a quiet face in the turn's corner that shows on hover (a tap, on touch),
 * and the badge once you've picked. Either one opens the strip; the emoji you already chose takes it back.
 */
export function ReactToReply({ emoji, onReact }: { emoji?: string; onReact: (emoji: string) => void }) {
  const [open, setOpen] = useState<"corner" | "badge">();
  const corner = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key !== "Escape" : [corner, badge].some((ref) => ref.current?.contains(event.target as Node))) return;
      setOpen(undefined);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const pick = (choice: string) => {
    setOpen(undefined);
    onReact(choice === emoji ? "" : choice);
  };
  const strip = (
    <div className="chat-react-strip" role="menu" aria-label="react">
      {QUICK_REACTIONS.map((choice) => (
        <button key={choice} type="button" role="menuitemradio" aria-checked={choice === emoji} onClick={() => pick(choice)}>
          {choice}
        </button>
      ))}
    </div>
  );
  const toggle = (from: "corner" | "badge") => setOpen((was) => (was === from ? undefined : from));

  return (
    <>
      <div ref={corner} className="chat-react-corner" data-open={open === "corner" || undefined}>
        <button type="button" className="chat-react-trigger" aria-expanded={open === "corner"} title="react" aria-label="react" onClick={() => toggle("corner")}>
          <IconSmile size={15} />
        </button>
        {open === "corner" && strip}
      </div>
      {emoji && (
        <div ref={badge} className="chat-react-badge">
          <button type="button" className="chat-reaction" data-side="theirs" aria-expanded={open === "badge"} aria-label={`you reacted ${emoji}; change it`} onClick={() => toggle("badge")}>
            {emoji}
          </button>
          {open === "badge" && strip}
        </div>
      )}
    </>
  );
}
