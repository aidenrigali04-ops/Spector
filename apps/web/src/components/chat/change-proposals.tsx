"use client";

import { deleteEvent, moveEvent, undoEventChange, type EventUndo } from "@/app/(paper)/(app)/calendar/actions";
import { Button } from "@/components/ui";
import {
  AGREEMENT_CHANGED_COPY,
  CANCEL_FAILED_COPY,
  CANCEL_NOTE,
  CANCEL_UNDONE_COPY,
  CANCELLED_COPY,
  CHANGE_DONE_COPY,
  CHANGE_FAILED_COPY,
  CHANGE_NOTE,
  CHANGE_UNDONE_COPY,
  CHANGES_HEADING,
  changeLines,
  changeTitle,
  changeWaits,
  CONFIRM_CHANGE_COPY,
  DISMISS_CHANGE_COPY,
  DRAFT_NOTE,
  DRAFT_REMOVED_COPY,
  DRAFT_SAVED_COPY,
  EDIT_NOTE,
  OPEN_CHANNEL_COPY,
  FIELD_CHANGED_COPY,
  FIELD_UNDONE_COPY,
  MADE_COPY,
  MADE_FAILED_COPY,
  OPEN_CLIENT_COPY,
  OPEN_MATTER_COPY,
  OPEN_AGREEMENT_COPY,
  OPEN_DOCUMENT_COPY,
  SUGGESTED_COPY,
  UNDO_CHANGE_COPY,
} from "@/lib/change-copy";
import { confirmAgreementChange, confirmDocumentEdit, confirmFieldChange, confirmMessageDraft, confirmNew, undoNew, type Made } from "@/server/chat/change-actions";
import type { ChangeProposal } from "@spector/core";
import { Check } from "lucide-react";
import Link from "next/link";
import { Fragment, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

type ItemState =
  | { state: "open" }
  | { state: "working" }
  | { state: "done"; href?: string; made?: Made; undo?: EventUndo }
  | { state: "undone" }
  | { state: "failed"; error: string; undoing?: boolean; href?: string; made?: Made; undo?: EventUndo }
  | { state: "dismissed" };

type Outcome = { ok: true; href?: string; made?: Made; undo?: EventUndo } | { ok: false; message: string };

type NewKind = keyof typeof MADE_COPY;
/** A card for something new, and not a change to what's there. */
const isNew = (p: ChangeProposal): p is Extract<ChangeProposal, { kind: NewKind }> => p.kind in MADE_COPY;

/** What a card is called where only its buttons are heard: several may be for one matter. */
const cardName = (p: ChangeProposal) => (isNew(p) && p.title ? `${changeTitle(p)}, ${p.title}` : changeTitle(p));

/** Makes the change (or, for a move, takes it back) through its section's own action. `made`: what it had made. */
async function apply(p: ChangeProposal, back: boolean, made?: Made, undo?: EventUndo): Promise<Outcome> {
  if (isNew(p)) return back ? undoNew(p.kind, made ?? { id: "", as: "" }) : confirmNew(p);
  if (p.kind === "cancel_event") {
    // Through the calendar's own delete: the event waits in its trash. One time of a repeating event: only that one.
    if (back) {
      const r = await undoEventChange(undo ?? { restore: p.eventId });
      return r.ok ? { ok: true } : { ok: false, message: r.message };
    }
    const r = await (p.at ? deleteEvent(p.eventId, undefined, { scope: "this", at: p.at }) : deleteEvent(p.eventId));
    return r.ok ? { ok: true, undo: r.undo ?? { restore: p.eventId } } : { ok: false, message: r.message };
  }
  if (p.kind === "move_event") {
    // One time of a repeating event: only that one moves, and moves back.
    const to = back ? p.from : p.to;
    const r = await (p.at ? moveEvent(p.eventId, to, { scope: "this", at: p.at }) : moveEvent(p.eventId, to));
    return r.ok ? { ok: true } : { ok: false, message: r.message };
  }
  if (p.kind === "set_field") return confirmFieldChange(p, back);
  if (p.kind === "draft_message") return confirmMessageDraft(p, back);
  return p.kind === "edit_document" ? confirmDocumentEdit(p) : confirmAgreementChange(p, back);
}

/*
 * Cards and where each got to, kept for this visit under the answer they came with. Confirming a card can make the
 * page read itself again, and a chat begun on the home page then becomes its stored self, which holds no cards (seen
 * live, 2026-12-31: the first Confirm of three hid the other two, and its Undo). They are found again from here.
 * Nothing is kept past a reload.
 */
const kept = new Map<string, { proposals: readonly ChangeProposal[]; items: ItemState[] }>();
const watchers = new Set<() => void>();
const watch = (fn: () => void) => (watchers.add(fn), () => void watchers.delete(fn));

/** The cards kept for an answer, where a stored chat has none of its own; `gone` when there are none. */
export function KeptChangeProposals({ id, gone }: { id: string; gone: ReactNode }) {
  const entry = useSyncExternalStore(watch, () => kept.get(id), () => undefined);
  return entry ? <ChangeProposals proposals={entry.proposals} keep={id} /> : gone;
}

/**
 * Changes Spector proposes under a chat answer (chat actions, slice 2): what it would change, as it is and as it
 * would be, with Confirm and Dismiss. Nothing changes until a person presses Confirm. A move goes through the
 * calendar's own action and can be undone here, as can a client's or matter's field; a document's edit goes into the document as a suggestion, to accept
 * or reject there; an agreement's change is made to the draft. The cards are gone after a reload.
 *
 * Work handed on from a document (components/docs/hand-on.tsx) uses the same cards. There a person may change what a
 * card holds before confirming it (`fields`), and each says where it's from (`under`).
 */
export function ChangeProposals({
  proposals,
  heading = CHANGES_HEADING,
  fields,
  under,
  onOpen,
  keep,
}: {
  proposals: readonly ChangeProposal[];
  /** The answer they came with: where each card got to is kept under it, for the page reading itself again. */
  keep?: string;
  heading?: string;
  /** What of a card can still be changed, drawn in place of its lines until it's confirmed. */
  fields?: (p: ChangeProposal, i: number, disabled: boolean) => ReactNode;
  under?: (i: number) => ReactNode;
  /** A link to what was made opens beside the page: what's on it stays. */
  onOpen?: "new_tab";
}) {
  const [own, setOwn] = useState<ItemState[]>(() => proposals.map(() => ({ state: "open" })));
  const held = useSyncExternalStore(watch, () => (keep ? kept.get(keep)?.items : undefined), () => undefined);
  const items = held ?? own;
  const setItems = (next: (all: ItemState[]) => ItemState[]) => {
    if (!keep) return setOwn(next);
    kept.set(keep, { proposals, items: next(kept.get(keep)?.items ?? own) });
    for (const fn of watchers) fn();
  };
  const [announcement, setAnnouncement] = useState("");
  /** Set at once on the first click, before React has re-rendered the button off. */
  const inFlight = useRef(new Set<number>());
  const headingId = useId();

  const set = (i: number, next: ItemState) => setItems((all) => all.map((s, j) => (j === i ? next : s)));
  const doneCopy = (p: ChangeProposal) =>
    p.kind === "move_event" ? CHANGE_DONE_COPY : p.kind === "cancel_event" ? CANCELLED_COPY : isNew(p) ? MADE_COPY[p.kind].done : p.kind === "edit_document" ? SUGGESTED_COPY : p.kind === "set_field" ? FIELD_CHANGED_COPY : p.kind === "draft_message" ? DRAFT_SAVED_COPY : AGREEMENT_CHANGED_COPY;
  const undoneCopy = (p: ChangeProposal) => (isNew(p) ? MADE_COPY[p.kind].undone : p.kind === "set_field" ? FIELD_UNDONE_COPY : p.kind === "draft_message" ? DRAFT_REMOVED_COPY : p.kind === "change_agreement" ? FIELD_UNDONE_COPY : p.kind === "cancel_event" ? CANCEL_UNDONE_COPY : CHANGE_UNDONE_COPY);
  /** What Undo can take back: a move and a field, each through the same action with the old value. */
  const undoable = (p: ChangeProposal) =>
    isNew(p) ||
    p.kind === "move_event" ||
    p.kind === "cancel_event" ||
    p.kind === "set_field" ||
    p.kind === "draft_message" ||
    // An agreement: its title, a variable, or words replaced by other words. A passage added, or words taken out, isn't taken back from here.
    (p.kind === "change_agreement" && (p.change.action === "rename" || p.change.action === "set_variable" || (p.change.action === "replace_text" && p.change.replace.trim() !== "")));
  const openCopy = (p: ChangeProposal) =>
    isNew(p) ? MADE_COPY[p.kind].open : p.kind === "edit_document" ? OPEN_DOCUMENT_COPY : p.kind === "draft_message" ? OPEN_CHANNEL_COPY : p.kind === "set_field" ? (p.object === "client" ? OPEN_CLIENT_COPY : OPEN_MATTER_COPY) : OPEN_AGREEMENT_COPY;

  const cards = useRef(new Map<number, HTMLLIElement>());

  async function run(i: number, back: boolean) {
    const proposal = proposals[i];
    if (!proposal || inFlight.current.has(i)) return;
    // The button pressed goes, or is off, while it's made: the keyboard stays on its card.
    cards.current.get(i)?.focus({ preventScroll: true });
    const was = items[i];
    const { href, made, undo } = was?.state === "done" || was?.state === "failed" ? was : ({} as { href?: string; made?: Made; undo?: EventUndo });
    inFlight.current.add(i);
    set(i, { state: "working" });
    let result: Outcome;
    try {
      result = await apply(proposal, back, made, undo);
    } catch {
      result = { ok: false, message: isNew(proposal) ? MADE_FAILED_COPY : proposal.kind === "cancel_event" ? CANCEL_FAILED_COPY : CHANGE_FAILED_COPY };
    }
    inFlight.current.delete(i);
    if (result.ok) {
      set(i, back ? { state: "undone" } : { state: "done", href: result.href, made: result.made, undo: result.undo });
      setAnnouncement(back ? undoneCopy(proposal) : doneCopy(proposal));
    } else {
      set(i, { state: "failed", error: result.message, undoing: back, href, made, undo });
    }
  }

  /** The keyboard goes on to the next card, or back to the one before. */
  function dismiss(i: number) {
    const next = shown.find((x) => x.i > i) ?? shown.findLast((x) => x.i < i);
    if (next) cards.current.get(next.i)?.focus({ preventScroll: true });
    set(i, { state: "dismissed" });
  }

  const shown = proposals.map((p, i) => ({ p, i, s: items[i] ?? { state: "open" as const } })).filter((x) => x.s.state !== "dismissed");

  return (
    <>
      {shown.length > 0 ? (
        <section aria-labelledby={headingId} data-testid="change-proposals" className="flex max-w-prose flex-col gap-2 rounded-lg border border-line p-4">
          <h3 id={headingId} className="text-sm font-medium">
            {heading}
          </h3>
          <ul className="flex flex-col gap-4">
            {shown.map(({ p, i, s }) => {
              const busy = s.state === "working";
              const undoing = s.state === "failed" && s.undoing === true;
              const settled = s.state === "done" || s.state === "undone";
              const waits = changeWaits(p);
              /** What a line says no longer holds: what a change took the place of, or what was taken back. */
              const struck = (n: number) => (s.state === "undone" ? p.kind !== "cancel_event" && (n > 0 || isNew(p)) : s.state === "done" && n === 0 && (p.kind === "move_event" || p.kind === "cancel_event" || p.kind === "set_field"));
              return (
                <li
                  key={i}
                  ref={(li) => void (li ? cards.current.set(i, li) : cards.current.delete(i))}
                  tabIndex={-1}
                  data-kind={p.kind}
                  className="flex flex-col gap-2 rounded-md"
                >
                  <p className="text-sm font-medium break-words">{changeTitle(p)}</p>
                  {under?.(i)}
                  {(settled || undoing ? null : fields?.(p, i, busy)) ?? (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                      {changeLines(p).map((line, n) => (
                        <Fragment key={line.label}>
                          <dt className="text-muted">{line.label}</dt>
                          <dd className={`break-words ${n ? "whitespace-pre-wrap" : ""} ${struck(n) ? "line-through" : ""}`}>{line.text}</dd>
                        </Fragment>
                      ))}
                    </dl>
                  )}
                  {settled ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="inline-flex items-center gap-1.5 text-xs text-muted">
                        <Check aria-hidden className="size-3.5" />
                        {s.state === "done" ? doneCopy(p) : undoneCopy(p)}
                      </p>
                      {s.state === "done" && undoable(p) ? (
                        <Button variant="ghost" size="sm" aria-label={`${UNDO_CHANGE_COPY}: ${cardName(p)}`} onClick={() => void run(i, true)}>
                          {UNDO_CHANGE_COPY}
                        </Button>
                      ) : null}
                      {s.state === "done" && s.href ? (
                        <Link href={s.href} {...(onOpen === "new_tab" ? { target: "_blank", rel: "noopener" } : {})} className="text-sm underline decoration-current/40 underline-offset-4">
                          {openCopy(p)}
                          {onOpen === "new_tab" ? <span className="sr-only"> (opens in a new tab)</span> : null}
                        </Link>
                      ) : null}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {undoing ? (
                        <Button variant="secondary" size="sm" onClick={() => void run(i, true)}>
                          {UNDO_CHANGE_COPY}
                        </Button>
                      ) : (
                        <>
                          <Button variant="secondary" size="sm" disabled={busy || waits !== null} aria-label={`${CONFIRM_CHANGE_COPY}: ${cardName(p)}`} aria-describedby={`${headingId}-${i}`} onClick={() => void run(i, false)}>
                            {CONFIRM_CHANGE_COPY}
                          </Button>
                          <Button variant="ghost" size="sm" disabled={busy} aria-label={`${DISMISS_CHANGE_COPY}: ${cardName(p)}`} onClick={() => dismiss(i)}>
                            {DISMISS_CHANGE_COPY}
                          </Button>
                          <span id={`${headingId}-${i}`} className="text-xs text-muted">{waits ?? (p.kind === "edit_document" ? EDIT_NOTE : p.kind === "draft_message" ? DRAFT_NOTE : p.kind === "cancel_event" ? CANCEL_NOTE : CHANGE_NOTE)}</span>
                        </>
                      )}
                    </div>
                  )}
                  {s.state === "failed" ? (
                    <p role="alert" className="text-sm text-danger">
                      {s.error}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {/* Polite, and always present, so the change is announced when it fills. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
