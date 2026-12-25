"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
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

/**
 * What covers a page on a phone is a step of its own there: Back closes it, and doesn't leave the page under it.
 * `take` the step as it opens. `leave` closes it the same way, and says whether there was a step to leave.
 */
export function useStep(onBack: () => void) {
  /** The page it covers, and what the browser holds for it, as the router last wrote that. */
  const step = useRef<{ href: string; state: unknown } | null>(null);
  useEffect(() => {
    if (step.current) step.current.state = history.state;
  });
  const back = useEffectEvent(onBack);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const from = step.current;
      step.current = null;
      if (!from || location.href !== from.href) return;
      // The page is the same one, so this isn't for the router: it would open it again as it was some time ago.
      e.stopImmediatePropagation();
      history.replaceState(from.state, "");
      back();
    };
    window.addEventListener("popstate", onPop, true);
    return () => window.removeEventListener("popstate", onPop, true);
  }, []);
  return {
    take: () => {
      if (step.current || !isNarrow()) return;
      history.pushState(null, "");
      step.current = { href: location.href, state: history.state };
    },
    leave: (): boolean => {
      if (!step.current) return false;
      history.back();
      return true;
    },
  };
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
