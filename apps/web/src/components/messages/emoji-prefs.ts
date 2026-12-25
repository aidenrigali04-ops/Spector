import { useSyncExternalStore } from "react";

/* Your recent emoji and skin tone, on this device. */
interface EmojiPrefs {
  recent: string[];
  tone: number;
}

const KEY = "spector-emoji";
const NONE: EmojiPrefs = { recent: [], tone: 0 };
let held: EmojiPrefs | null = null;
const listeners = new Set<() => void>();

function read(): EmojiPrefs {
  if (held) return held;
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<EmojiPrefs> | null;
    held = {
      recent: Array.isArray(p?.recent) ? p.recent.filter((c): c is string => typeof c === "string").slice(0, 16) : [],
      tone: Number.isInteger(p?.tone) && p!.tone! >= 0 && p!.tone! <= 5 ? p!.tone! : 0,
    };
  } catch {
    held = NONE;
  }
  return held;
}

function write(next: EmojiPrefs) {
  held = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage is blocked: kept until the page goes.
  }
  for (const fn of listeners) fn();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const useEmojiPrefs = () => useSyncExternalStore(subscribe, read, () => NONE);
export const usedEmoji = (char: string) => write({ ...read(), recent: [char, ...read().recent.filter((c) => c !== char)].slice(0, 16) });
export const setTone = (tone: number) => write({ ...read(), tone });
