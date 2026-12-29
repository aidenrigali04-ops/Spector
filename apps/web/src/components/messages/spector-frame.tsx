"use client";

import { checkAgainst, isAfter, PART_TITLES, inParts, type MessageRow, type SaidLink, type SaidPoint } from "@spector/core/messages";
import { Square, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { RecordLinks } from "@/components/ai/record-links";
import { SpectorMark } from "@/components/brand/logos";
import { Button, FOCUS_RING, IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Reply } from "./asking";

/* The card what Spector says in Messages comes in, for whoever asked alone, and the points it says it in. */

export function SpectorFrame({
  status,
  about,
  label,
  onStop,
  onDismiss,
  onDone,
  className,
  children,
  footer,
}: {
  status: Reply<object>["status"];
  /** What was asked. */
  about: string;
  /** What there is to scroll through, once it's there. */
  label?: string;
  onStop: () => void;
  onDismiss: () => void;
  /** Puts the keyboard back where it was asked from. */
  onDone: () => void;
  className?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const heading = useId();
  // The Stop button goes with the wait, and the keyboard with it if it's there.
  const onIt = useRef(false);
  useEffect(() => {
    if (status !== "asking" && onIt.current) onDone();
    onIt.current = false;
    // Only as an answer comes: not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  return (
    <section aria-labelledby={heading} className={cn("flex shrink-0 flex-col rounded-md border border-line-strong bg-paper shadow-button", className)}>
      <header className="flex shrink-0 items-center gap-2 pt-2 pr-2 pl-3">
        <SpectorMark size={16} />
        <h3 id={heading} className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
          Spector <span className="text-xs font-normal text-muted">Only you can see this</span>
        </h3>
        <IconButton
          label="Dismiss"
          size="sm"
          onClick={() => {
            onDismiss();
            onDone();
          }}
        >
          <X />
        </IconButton>
      </header>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-3 pb-2 text-sm leading-[1.55] text-ink" tabIndex={label ? 0 : undefined} role={label ? "group" : undefined} aria-label={label}>
        <p className="pb-1.5 break-words whitespace-pre-wrap text-muted">{about}</p>
        <div aria-live="polite" aria-busy={status === "asking"}>
          {children}
        </div>
      </div>
      {status === "asking" || footer ? (
        <footer className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 px-3 pb-2">
          {status === "asking" ? (
            <Button size="sm" onFocus={() => (onIt.current = true)} onBlur={(e) => e.relatedTarget && (onIt.current = false)} onClick={onStop}>
              <Square aria-hidden className="size-3 fill-current" /> Stop
            </Button>
          ) : null}
          {footer}
        </footer>
      ) : null}
    </section>
  );
}

/** What has become of a message since it was read at `to`, by the messages on the screen as they are now. */
const since = (rows: readonly MessageRow[], to: string, id: string) => {
  const now = rows.find((r) => r.id === id);
  return now?.deletedAt ? "deleted since" : now?.editedAt && isAfter(now.editedAt, to) ? "edited since" : null;
};

/** Points, each leading to the messages it rests on, under what they are. */
export function SaidPoints({
  points,
  channelId,
  rows,
  to,
  titles: Title = "h4",
}: {
  points: readonly SaidPoint[];
  /** Null when each message says which conversation it's in. */
  channelId: string | null;
  rows: readonly MessageRow[];
  to: string;
  titles?: "h4" | "h5";
}) {
  return inParts(points).map(({ part, points: its }) => (
    <div key={part ?? "all"} className="flex flex-col gap-1.5">
      {part ? <Title className="text-xs font-semibold text-ink-2">{PART_TITLES[part]}</Title> : null}
      <ul className="flex flex-col gap-2">
        {its.map((point, i) => (
          <li key={i} className="flex flex-col gap-0.5">
            <p className="break-words">{point.text}</p>
            {point.from.length ? <SaidLinks from={point.from} channelId={channelId} rows={rows} to={to} /> : null}
            {point.records?.length ? (
              <p className="flex flex-wrap gap-x-3 leading-6">
                <RecordLinks records={point.records} />
              </p>
            ) : null}
            {point.unsure.length ? (
              <p className="text-xs text-chip-warn-ink">
                {checkAgainst(point)}: {point.unsure.join(", ")}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  ));
}

/** The messages something rests on, read at `to`. */
export const SaidLinks = ({ from, channelId, rows, to }: { from: readonly SaidLink[]; channelId: string | null; rows: readonly MessageRow[]; to: string }) => (
  <p className="flex flex-wrap gap-x-3">
    {from.map((m) => (
      <SaidBy key={m.id} message={m} channelId={channelId} since={since(rows, to, m.id)} />
    ))}
  </p>
);

/** Points that named nothing they rest on aren't shown: that there were some is. */
export const Dropped = ({ count, full = false, of = "point" }: { count: number; /** There are as many as are listed at once. */ full?: boolean; of?: "point" | "item" }) => (
  <>
    {count ? (
      <p className="text-xs text-muted">
        {count === 1 ? `One ${of} was` : `${count} ${of}s were`} left out: Spector couldn&apos;t show where {count === 1 ? "it comes" : "they come"} from.
      </p>
    ) : null}
    {full ? <p className="text-xs text-muted">That&apos;s as much as Spector lists at once, so there may be more.</p> : null}
  </>
);

/** "Sam Ortiz, Mon, Dec 28, 2:14 PM", and where when that isn't here: to the message. */
function SaidBy({ message: { id, by, at, text, where, channelId: its }, channelId, since }: { message: SaidLink; channelId: string | null; since: string | null }) {
  return (
    <Link
      href={`/messages/${its ?? channelId}?m=${id}`}
      title={text.replace(/\s+/g, " ").slice(0, 400)}
      className={cn("max-w-full truncate rounded-sm text-xs leading-6 text-cta-ink underline-offset-2 hover:underline", FOCUS_RING)}
    >
      <span className="sr-only">Go to the message from </span>
      {by}
      {where ? ` in ${where}` : null}, {at}
      {since ? ` (${since})` : null}
    </Link>
  );
}
