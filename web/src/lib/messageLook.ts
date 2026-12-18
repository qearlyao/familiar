import { createContext, useSyncExternalStore } from "react";

/** letters reads like a page; texts breaks every paragraph into its own bubble. */
export type MessageStyle = "letters" | "texts";
/** the color behind their side, in texts; each one's colors live in texts.css under [data-tint] */
export const BUBBLE_TINTS = ["paper", "oat", "sage", "moss", "clay"] as const;
export type BubbleTint = (typeof BUBBLE_TINTS)[number];

export type MessageLook = { style: MessageStyle; tint: BubbleTint };

export const MESSAGE_STYLES: readonly MessageStyle[] = ["letters", "texts"];

// per device on purpose: the phone and the desk can each keep their own
const KEY = "familiar.messageLook";
const DEFAULT: MessageLook = { style: "letters", tint: "paper" };

function read(): MessageLook {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<MessageLook> | null;
    return {
      style: stored?.style === "texts" ? "texts" : DEFAULT.style,
      tint: BUBBLE_TINTS.find((tint) => tint === stored?.tint) ?? DEFAULT.tint,
    };
  } catch {
    return DEFAULT;
  }
}

let current = read();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    current = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setMessageLook(next: Partial<MessageLook>) {
  current = { ...current, ...next };
  localStorage.setItem(KEY, JSON.stringify(current));
  for (const listener of listeners) listener();
}

/** Whether the turns drawn here split into bubbles. Only the live talk and the settings preview
    set it: a kept clipping stays a page whatever the room is wearing. */
export const TextsMode = createContext(false);

export function useMessageLook(): MessageLook {
  return useSyncExternalStore(subscribe, () => current);
}
