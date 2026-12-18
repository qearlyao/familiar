import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** How long a bubble keeps them typing: longer words take a little longer, never long enough to drag. */
function typingTime(text: string): number {
  return Math.min(1400, Math.max(450, 250 + text.length * 14));
}

/**
 * Lets a live reply out one bubble at a time, at the pace of someone typing, however fast the words
 * actually came. The paragraph still being written is held until it is finished. Reads the bubbles
 * the markdown drew (held ones stay in the DOM, hidden) and answers how many to show; undefined
 * when the reply isn't paced and every bubble shows.
 */
export function useBubblePacing(
  container: RefObject<HTMLElement | null>,
  { paced, writing }: { paced: boolean; writing: boolean },
): number | undefined {
  const [shown, setShown] = useState(0);
  const lastRelease = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    if (!paced || !container.current) return;
    lastRelease.current ||= performance.now();
    const bubbles = container.current.querySelectorAll<HTMLElement>(":scope > .chat-bubble");
    const ready = writing ? bubbles.length - 1 : bubbles.length;
    if (shown >= ready || timer.current !== undefined) return;
    const wait = lastRelease.current + typingTime(bubbles[shown]?.textContent ?? "") - performance.now();
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      lastRelease.current = performance.now();
      setShown((count) => count + 1);
    }, Math.max(0, wait));
  });

  useLayoutEffect(() => () => window.clearTimeout(timer.current), []);

  return paced ? shown : undefined;
}
