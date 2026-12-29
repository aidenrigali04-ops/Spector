"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent } from "react";
import { HOME } from "./places";

/*
 * On a phone (under Tailwind's `md`) Messages is one thing at a time: Home, which is the sidebar as a page, another of
 * its lists, or a conversation. The rail's tabs stand under the lists; what's opened from one has a way back.
 */

const media = (query: string) => ({
  subscribe: (changed: () => void) => {
    const list = window.matchMedia?.(query);
    list?.addEventListener("change", changed);
    return () => list?.removeEventListener("change", changed);
  },
  matches: () => window.matchMedia?.(query).matches ?? false,
});
const narrow = media("(width < 48rem)");
const touch = media("(pointer: coarse)");
const no = () => false;

export const isNarrow = narrow.matches;
export const useNarrow = () => useSyncExternalStore(narrow.subscribe, narrow.matches, no);
/** Worked with a finger. A field that takes the keyboard by itself would bring one up over half the screen. */
export const useTouch = () => useSyncExternalStore(touch.subscribe, touch.matches, no);

/** The part of the browser's Navigation API that says what a Back leads to. Not every browser has it. */
interface Visits {
  currentEntry: { index: number } | null;
  entries: () => { url: string | null }[];
}

function cameFromMessages(): boolean {
  const visits = (window as { navigation?: Visits }).navigation;
  const before = visits?.entries()[(visits.currentEntry?.index ?? 0) - 1]?.url;
  return Boolean(before && new URL(before).pathname.startsWith("/messages"));
}

export const BACK = "-ml-2 inline-flex size-9 shrink-0 items-center justify-center rounded-md text-icon outline-none hover:bg-surface hover:text-ink active:bg-surface-strong focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5";

/** The way back on a phone: to where you were in Messages, as you left it, or else to Home. */
export function Back() {
  const router = useRouter();
  return (
    <Link
      href={HOME}
      aria-label="Back"
      className={`${BACK} md:hidden`}
      onClick={(e) => {
        if (e.defaultPrevented || !cameFromMessages()) return;
        e.preventDefault();
        router.back();
      }}
    >
      <ChevronLeft aria-hidden />
    </Link>
  );
}

/** A step of the browser's history that stands for something covering the page. */
interface Step {
  n: number;
  /** The page under it, and what the browser holds for that, as the router last wrote it. */
  href: string;
  state: unknown;
  /** It's gone from the history: by Back, which closes what covers the page, or because the browser went elsewhere. */
  gone: (byBack: boolean) => void;
}

/** The steps on the page that's open. The last is on top: a message's actions can cover a thread, which covers its conversation. */
const steps = new Set<Step>();
/** One whose cover has closed by itself. It leaves the history next, unless something else covers the page first. */
let spare: Step | null = null;
let taken = 0;

function onPop(e: PopStateEvent) {
  const top = [...steps].sort((a, b) => b.n - a.n)[0];
  if (!top) return;
  if (location.href !== top.href) {
    for (const step of steps) step.gone(false);
    return steps.clear();
  }
  steps.delete(top);
  // The page is the same one, so this isn't for the router: it would open it again as it was some time ago.
  e.stopImmediatePropagation();
  history.replaceState(top.state, "");
  top.gone(true);
}

/** What covers a page on a phone is a step of its own there: Back closes it, and doesn't leave the page under it. */
export function useStep(onBack: () => void) {
  const router = useRouter();
  const mine = useRef<Step | null>(null);
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
    if (mine.current) mine.current.state = history.state;
  });
  useEffect(() => {
    window.addEventListener("popstate", onPop, true);
    // Its page is on screen again, and still covered.
    if (mine.current) steps.add(mine.current);
    return () => {
      if (mine.current) steps.delete(mine.current);
    };
  }, []);
  return useMemo(() => {
    /** The step, which isn't this one's anymore. */
    const give = () => {
      const step = mine.current;
      mine.current = null;
      return step;
    };
    return {
      /** Covers the page. */
      take: () => {
        if (mine.current || !isNarrow()) return;
        if (spare) steps.delete(spare);
        else history.pushState(null, "");
        spare = null;
        mine.current = {
          n: ++taken,
          href: location.href,
          state: history.state,
          gone: (byBack) => {
            mine.current = null;
            if (byBack) back.current();
          },
        };
        steps.add(mine.current);
      },
      /** Closes what covers the page the way Back does. False when there's no step, and it's still to be closed. */
      leave: (): boolean => {
        if (!mine.current) return false;
        history.back();
        return true;
      },
      /** What covered the page has closed: its step goes too. */
      drop: () => {
        const step = give();
        if (!step) return;
        step.gone = () => {};
        spare = step;
        setTimeout(() => {
          if (spare !== step) return;
          spare = null;
          history.back();
        });
      },
      /** Goes to another page from what covers this one, whose step that page becomes: Back from it leads here. */
      go: (href: string) => {
        const step = give();
        if (!step) return router.push(href);
        steps.delete(step);
        router.replace(href);
      },
    };
  }, [router]);
}

/**
 * Whether the keyboard is in what `keys` are spread on. It counts as there until the press that took it out has landed:
 * something that folds away as it leaves would move the page from under the pointer, and the click would miss.
 */
export function useWriting() {
  const [writing, setWriting] = useState(false);
  const at = useRef({ pressed: false, left: false });
  /** The click follows as soon as the press is over. */
  const settle = useCallback(() => {
    if (!at.current.pressed) setTimeout(() => at.current.left && setWriting(false));
  }, []);
  useEffect(() => {
    const down = () => void (at.current.pressed = true);
    const up = () => {
      at.current.pressed = false;
      settle();
    };
    const events = [["pointerdown", down], ["pointerup", up], ["pointercancel", up]] as const;
    for (const [name, on] of events) window.addEventListener(name, on, true);
    return () => {
      for (const [name, on] of events) window.removeEventListener(name, on, true);
    };
  }, [settle]);
  const keys = {
    onFocus: () => {
      at.current.left = false;
      setWriting(true);
    },
    onBlur: (e: FocusEvent) => {
      if (e.currentTarget.contains(e.relatedTarget)) return;
      at.current.left = true;
      // The browser can have put it there before React was listening (a field in the page's own HTML that takes it).
      setWriting(true);
      settle();
    },
  };
  return { writing, keys };
}

/** In a wide window the list stands beside a conversation, so Home opens one there: at once, or when a phone is turned. */
export function OpenWhenWide({ channelId }: { channelId: string }) {
  const router = useRouter();
  const turned = useNarrow();
  useEffect(() => {
    // Asked of the window: until the page has hydrated, the hook says it's wide.
    if (!isNarrow()) router.replace(`/messages/${channelId}`);
  }, [turned, channelId, router]);
  return null;
}
