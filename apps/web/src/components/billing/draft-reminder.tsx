"use client";

import type { ReminderDraft, ReminderFact } from "@spector/core";
import { Check, Sparkles, Square } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useAsking } from "../ai/asking";
import { Dropped } from "../ai/spector-frame";
import { SpectorMark } from "../brand/logos";
import { Button } from "../ui";

export type DraftedNote = Extract<ReminderDraft, { status: "drafted" }>;

const SAYS: Record<Exclude<ReminderDraft["status"], "drafted">, string> = {
  nothing: "Spector found nothing on file to write.",
  unbacked: "Spector wrote something, but couldn't show where it comes from, so it isn't shown.",
  refused: "Spector couldn't draft this note.",
};

/**
 * "Draft with Spector" beside the note on a past-due invoice's email (M5, Slice 6f). It writes only when it's pressed,
 * and never over words someone typed: a draft that comes after they started waits to be put in.
 */
export function DraftReminder({
  me,
  invoiceId,
  note,
  drafted,
  onDraft,
}: {
  me: string;
  invoiceId: string;
  /** The note as it is now. */
  note: string;
  /** The draft that was put in. */
  drafted: DraftedNote | null;
  /** Puts it in, and the keyboard goes to it. */
  onDraft: (drafted: DraftedNote) => void;
}) {
  const heading = useId();
  const { asked, now, send, stop, dismiss } = useAsking<object, { draft: ReminderDraft }>(`${me}:${invoiceId}:reminder`, (body) => (body.draft ? (body as unknown as { draft: ReminderDraft }) : null));
  const [waiting, setWaiting] = useState<DraftedNote | null>(null);
  const as = useRef(note);
  useEffect(() => {
    as.current = note;
  }, [note]);
  // The dialog closed on it: one that came later would change a note nobody is looking at.
  const leave = useRef(dismiss);
  const gone = useRef(false);
  useEffect(() => {
    const drop = leave.current;
    gone.current = false;
    return () => {
      gone.current = true;
      drop();
    };
  }, []);

  const put = (d: DraftedNote) => {
    setWaiting(null);
    dismiss();
    onDraft(d);
  };
  const write = async () => {
    const before = as.current;
    setWaiting(null);
    await send({}, `/api/billing/invoices/${invoiceId}/reminder`, {});
    if (gone.current) return;
    const came = now()?.reply;
    if (came?.status !== "read" || came.draft.status !== "drafted") return;
    if (as.current === before) put(came.draft);
    else setWaiting(came.draft);
  };

  const reply = asked?.reply;
  const asking = reply?.status === "asking";
  const untouched = !note.trim() || note === drafted?.text;
  const not = reply?.status === "failed" ? reply.message : reply?.status === "stopped" ? "Stopped." : reply?.status === "read" && reply.draft.status !== "drafted" ? SAYS[reply.draft.status] : null;
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2 rounded-md border border-line px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <SpectorMark size={16} />
        <p className="min-w-48 flex-1 text-ink-2">
          <span id={heading} className="font-semibold text-ink">
            Draft with Spector
          </span>{" "}
          {asking ? "Reading what's on file…" : drafted ? "Read the note before you send it." : "A note on what was paid and what they said about paying."}
        </p>
        {asking ? (
          <Button size="sm" onClick={stop}>
            <Square aria-hidden className="size-3 fill-current" /> Stop
          </Button>
        ) : waiting ? (
          <Button size="sm" variant="secondary" onClick={() => put(waiting)}>
            <Check aria-hidden className="size-3.5" />
            Use the draft instead
          </Button>
        ) : untouched && !(reply?.status === "failed" && reply.final) ? (
          <Button size="sm" variant="secondary" onClick={() => void write()}>
            <Sparkles aria-hidden className="size-3.5" />
            {drafted ? "Draft again" : not ? "Try again" : "Draft it"}
          </Button>
        ) : null}
      </div>
      <div aria-live="polite" className="flex flex-col gap-1.5 empty:hidden">
        {waiting ? <p className="text-ink-2">You wrote something first, so the draft wasn&apos;t put in.</p> : null}
        {!waiting && not ? <p className="text-ink-2">{not}</p> : null}
        {drafted && !asking && !not ? (
          <>
            <WrittenFrom facts={drafted.from} />
            <Dropped count={drafted.dropped} />
          </>
        ) : null}
        {!untouched && !drafted && !waiting && !asking ? <p className="text-xs text-muted">To have Spector draft it, empty the note.</p> : null}
      </div>
    </section>
  );
}

/** What the note rests on, in the file's own words, so it can be checked without leaving the email. */
const WrittenFrom = ({ facts }: { facts: readonly ReminderFact[] }) => (
  <details className="text-xs text-muted">
    <summary className="cursor-pointer rounded-sm py-1 focus-visible:outline-2 focus-visible:outline-cta">{`Written from ${facts.length} ${facts.length === 1 ? "thing" : "things"} on file`}</summary>
    <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
      {facts.map((f, i) => (
        <li key={i} className="break-words text-ink-2">
          {/* What's on this invoice is on the page already. */}
          {f.href && f.kind !== "invoice" && f.kind !== "payment" && f.kind !== "email" ? (
            <a href={f.href} target="_blank" rel="noopener" aria-label={`Open ${f.label}, in a new tab`} className="rounded-sm text-cta-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-cta">
              {f.label}
            </a>
          ) : (
            f.label
          )}
          {f.who ? `, ${f.who}` : ""}: {f.kind === "said" || f.kind === "terms" ? `“${f.text}”` : f.text}
        </li>
      ))}
    </ul>
  </details>
);
