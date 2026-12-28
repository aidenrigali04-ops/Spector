"use client";

import { cn } from "@/lib/cn";
import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";

export const NEW_SESSION_PROMPT = "Paste a brief or add a file to check its citations.";

export interface ChatColumnProps {
  /** The composer (U4). Centred under the prompt in a new session, docked at the bottom once a conversation exists. */
  composer: ReactNode;
  /** The conversation: the document, the run's progress and its results (U5). */
  children?: ReactNode;
  /** A new session: no conversation yet. Shows `prompt` with the composer centred. */
  empty: boolean;
  /** The one line over the centred composer. */
  prompt?: string;
  /** Replaces `prompt` with richer first-run content (greeting, mark and line). */
  intro?: ReactNode;
  /**
   * The stored session hasn't been read yet (server render and hydration). Renders a blank column for
   * that one frame, so a refresh during a run never flashes the first-run screen.
   */
  pending?: boolean;
  /** Under the composer: start errors, hints. Announced politely. */
  notice?: ReactNode;
  /**
   * The first screen keeps its heading and composer where they are while the composer grows, and what is under them
   * moves down. Without it the two are centred, which moves both when there is a lot under them.
   */
  steady?: boolean;
  /** Under the composer on the first screen only (Home's one card, when there is one); gone once a conversation starts. */
  below?: ReactNode;
  className?: string;
}

/** How long the composer takes to glide from the centre to the bottom as a conversation starts. */
export const COMPOSER_GLIDE_MS = 280;
/** A centred composer's place, read as it is used (Enter, or a press in it): the next docked column glides from it. */
let centredAt: { top: number; at: number } | null = null;
/** A docked column glides only from a place read this recently (the send that started its conversation). */
const GLIDE_WINDOW_MS = 2_000;

/**
 * The composer, docking at the bottom as a conversation starts, glides there from where it was centred (FLIP:
 * drawn at its new place, moved back to its old one, then let go), in this column or in the one that replaces
 * it (Home's first question opens its chat in place). Nothing moves for a reader who asked for reduced motion.
 */
function useComposerGlide(dock: RefObject<HTMLDivElement | null>, empty: boolean) {
  useLayoutEffect(() => {
    const el = dock.current;
    if (!el || empty) return;
    const from = centredAt;
    centredAt = null;
    if (!from || Date.now() - from.at > GLIDE_WINDOW_MS) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const shift = from.top - el.getBoundingClientRect().top;
    if (Math.abs(shift) < 2 || typeof el.animate !== "function") return;
    el.animate([{ transform: `translateY(${shift}px)` }, { transform: "translateY(0)" }], {
      duration: COMPOSER_GLIDE_MS,
      easing: "cubic-bezier(0.2, 0, 0, 1)",
    });
  }, [dock, empty]);
  return (e: KeyboardEvent | PointerEvent) => {
    const el = dock.current;
    if (!empty || !el || ("key" in e && e.key !== "Enter")) return;
    centredAt = { top: el.getBoundingClientRect().top, at: Date.now() };
  };
}

/**
 * The chat column: about 760px wide, centred in the space beside the sidebar and the preview. The
 * composer keeps its place in the tree in both layouts, so it never remounts (or loses focus) when the
 * first check starts, and glides from the centre to the bottom (`useComposerGlide`), never jumps.
 */
export function ChatColumn({
  composer,
  children,
  empty,
  prompt = NEW_SESSION_PROMPT,
  intro,
  pending = false,
  notice,
  below,
  steady = false,
  className,
}: ChatColumnProps) {
  const dock = useRef<HTMLDivElement>(null);
  const remember = useComposerGlide(dock, empty);
  if (pending) return <div aria-busy="true" className={cn("min-h-0 flex-1", className)} />;
  return (
    // The frame around this never scrolls, so the first screen does it itself. Whichever part scrolls is `relative`:
    // text for screen readers only is placed by its nearest positioned parent, and further out it would stretch the frame.
    <div className={cn("flex min-h-0 flex-1 flex-col", empty && "relative overflow-y-auto", className)}>
      <div
        className={cn(
          "flex flex-col items-center px-4 md:px-6",
          // The first screen keeps its heading's full height: when what's under it is tall, the page scrolls.
          // 30rem: the bar over the page, the heading, and a box with what it can do under it; the group sits a little
          // above the middle (owner, 2026-12-27).
          !empty ? "relative min-h-0 flex-1 overflow-y-auto" : steady ? "pt-[max(2rem,calc((100dvh-30rem)*0.42))] pb-8" : "flex-1 justify-end pt-8 pb-8",
        )}
      >
        <div className={cn("flex w-full max-w-[720px] flex-col", empty ? "" : "gap-6 py-6")}>
          {empty && intro ? (
            intro
          ) : empty ? (
            <p className="text-center text-lg font-medium tracking-headline text-balance">
              {prompt}
            </p>
          ) : (
            children
          )}
        </div>
      </div>
      <div
        className={cn(
          "flex flex-col items-center px-4 md:px-6",
          empty ? cn("flex-1 justify-start", steady ? "pb-8" : "pb-16") : "pt-2 pb-4",
        )}
      >
        <div
          ref={dock}
          data-composer-dock=""
          className="flex w-full max-w-[720px] flex-col gap-2"
          // Where the centred composer is as it is used: a send from here starts the conversation.
          onKeyDownCapture={remember}
          onPointerDownCapture={remember}
        >
          {composer}
          <div aria-live="polite" className="min-h-6 max-w-prose text-sm">
            {notice}
          </div>
        </div>
        {empty && below ? <div className="w-full max-w-[720px]">{below}</div> : null}
      </div>
    </div>
  );
}
