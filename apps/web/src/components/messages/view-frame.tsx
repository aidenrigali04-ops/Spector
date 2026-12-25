"use client";

import { messageFullTime, listTime, type MessageRow } from "@spector/core/messages";
import { useEffect, useId, useRef } from "react";

/** One of Messages' own views (Threads, DMs, Activity, Later): its title, and what's in it. */
export function ViewFrame({ title, action, busy = false, children }: { title: string; action?: React.ReactNode; busy?: boolean; children?: React.ReactNode }) {
  const frame = useRef<HTMLElement>(null);
  const id = useId();
  // Come to with a shortcut, what had the keyboard is gone, or hidden with its page: the view takes it, so Tab goes on
  // from here. On a page that has only just loaded it stays at the top, with the link that skips to the content.
  useEffect(() => {
    const had = document.activeElement;
    const lost = !had || had === document.body || had.checkVisibility?.() === false;
    if (lost && navigator.userActivation?.hasBeenActive) frame.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section ref={frame} tabIndex={-1} aria-labelledby={id} aria-busy={busy || undefined} className="flex min-h-0 flex-1 flex-col outline-none">
      <header className="flex h-[53px] shrink-0 items-center gap-3 border-b border-line px-5">
        <h1 id={id} className="flex-1 text-[17px] font-semibold text-ink">
          {title}
        </h1>
        {action}
      </header>
      {children}
    </section>
  );
}

/** What a message says, in a list that leads to it. */
export function Excerpt({ message: m }: { message: Pick<MessageRow, "bodyText" | "deletedAt" | "files"> }) {
  const text = m.bodyText.trim();
  return (
    <span className="line-clamp-3 text-[15px] whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">
      {m.deletedAt ? <i>This message was deleted.</i> : text || (m.files?.length === 1 ? m.files[0]!.name : `${m.files?.length ?? 0} files`)}
    </span>
  );
}

export function When({ at, now, timeZone }: { at: string; now: Date; timeZone: string }) {
  return (
    <time dateTime={at} title={messageFullTime(at, now, timeZone)} className="shrink-0 text-xs text-muted">
      {listTime(at, now, timeZone)}
    </time>
  );
}
