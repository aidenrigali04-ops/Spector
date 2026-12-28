"use client";

import { moveEvent } from "@/app/(paper)/(app)/calendar/actions";
import { Button } from "@/components/ui";
import {
  AGREEMENT_CHANGED_COPY,
  CHANGE_DONE_COPY,
  CHANGE_FAILED_COPY,
  CHANGE_NOTE,
  CHANGE_UNDONE_COPY,
  CHANGES_HEADING,
  changeLines,
  changeTitle,
  CONFIRM_CHANGE_COPY,
  DISMISS_CHANGE_COPY,
  DRAFT_NOTE,
  DRAFT_REMOVED_COPY,
  DRAFT_SAVED_COPY,
  EDIT_NOTE,
  OPEN_CHANNEL_COPY,
  FIELD_CHANGED_COPY,
  FIELD_UNDONE_COPY,
  OPEN_CLIENT_COPY,
  OPEN_MATTER_COPY,
  OPEN_AGREEMENT_COPY,
  OPEN_DOCUMENT_COPY,
  SUGGESTED_COPY,
  UNDO_CHANGE_COPY,
} from "@/lib/change-copy";
import { confirmAgreementChange, confirmDocumentEdit, confirmFieldChange, confirmMessageDraft } from "@/server/chat/change-actions";
import type { ChangeProposal } from "@spector/core";
import { Check } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";

type ItemState =
  | { state: "open" }
  | { state: "working" }
  | { state: "done"; href?: string }
  | { state: "undone" }
  | { state: "failed"; error: string; undoing?: boolean }
  | { state: "dismissed" };

type Outcome = { ok: true; href?: string } | { ok: false; message: string };

/** Makes the change (or, for a move, takes it back) through its section's own action. */
async function apply(p: ChangeProposal, back: boolean): Promise<Outcome> {
  if (p.kind === "move_event") {
    const r = await moveEvent(p.eventId, back ? p.from : p.to);
    return r.ok ? { ok: true } : { ok: false, message: r.message };
  }
  if (p.kind === "set_field") return confirmFieldChange(p, back);
  if (p.kind === "draft_message") return confirmMessageDraft(p, back);
  return p.kind === "edit_document" ? confirmDocumentEdit(p) : confirmAgreementChange(p);
}

/**
 * Changes Spector proposes under a chat answer (chat actions, slice 2): what it would change, as it is and as it
 * would be, with Confirm and Dismiss. Nothing changes until a person presses Confirm. A move goes through the
 * calendar's own action and can be undone here, as can a client's or matter's field; a document's edit goes into the document as a suggestion, to accept
 * or reject there; an agreement's change is made to the draft. The cards are gone after a reload.
 */
export function ChangeProposals({ proposals }: { proposals: readonly ChangeProposal[] }) {
  const [items, setItems] = useState<ItemState[]>(() => proposals.map(() => ({ state: "open" })));
  const [announcement, setAnnouncement] = useState("");
  /** Set at once on the first click, before React has re-rendered the button off. */
  const inFlight = useRef(new Set<number>());
  const headingId = useId();

  const set = (i: number, next: ItemState) => setItems((all) => all.map((s, j) => (j === i ? next : s)));
  const doneCopy = (p: ChangeProposal) =>
    p.kind === "move_event" ? CHANGE_DONE_COPY : p.kind === "edit_document" ? SUGGESTED_COPY : p.kind === "set_field" ? FIELD_CHANGED_COPY : p.kind === "draft_message" ? DRAFT_SAVED_COPY : AGREEMENT_CHANGED_COPY;
  const undoneCopy = (p: ChangeProposal) => (p.kind === "set_field" ? FIELD_UNDONE_COPY : p.kind === "draft_message" ? DRAFT_REMOVED_COPY : CHANGE_UNDONE_COPY);
  /** What Undo can take back: a move and a field, each through the same action with the old value. */
  const undoable = (p: ChangeProposal) => p.kind === "move_event" || p.kind === "set_field" || p.kind === "draft_message";
  const openCopy = (p: ChangeProposal) =>
    p.kind === "edit_document" ? OPEN_DOCUMENT_COPY : p.kind === "draft_message" ? OPEN_CHANNEL_COPY : p.kind === "set_field" ? (p.object === "client" ? OPEN_CLIENT_COPY : OPEN_MATTER_COPY) : OPEN_AGREEMENT_COPY;

  async function run(i: number, back: boolean) {
    const proposal = proposals[i];
    if (!proposal || inFlight.current.has(i)) return;
    inFlight.current.add(i);
    set(i, { state: "working" });
    let result: Outcome;
    try {
      result = await apply(proposal, back);
    } catch {
      result = { ok: false, message: CHANGE_FAILED_COPY };
    }
    inFlight.current.delete(i);
    if (result.ok) {
      set(i, back ? { state: "undone" } : { state: "done", ...(result.href ? { href: result.href } : {}) });
      setAnnouncement(back ? undoneCopy(proposal) : doneCopy(proposal));
    } else {
      set(i, { state: "failed", error: result.message, undoing: back });
    }
  }

  const shown = proposals.map((p, i) => ({ p, i, s: items[i] ?? { state: "open" as const } })).filter((x) => x.s.state !== "dismissed");

  return (
    <>
      {shown.length > 0 ? (
        <section aria-labelledby={headingId} data-testid="change-proposals" className="flex max-w-prose flex-col gap-2 rounded-lg border border-line p-4">
          <h3 id={headingId} className="text-sm font-medium">
            {CHANGES_HEADING}
          </h3>
          <ul className="flex flex-col gap-4">
            {shown.map(({ p, i, s }) => {
              const busy = s.state === "working";
              const undoing = s.state === "failed" && s.undoing === true;
              const [was, will] = changeLines(p);
              return (
                <li key={i} data-kind={p.kind} className="flex flex-col gap-2">
                  <p className="text-sm font-medium break-words">{changeTitle(p)}</p>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted">{was!.label}</dt>
                    <dd className={`break-words ${s.state === "done" && (p.kind === "move_event" || p.kind === "set_field") ? "line-through" : ""}`}>{was!.text}</dd>
                    <dt className="text-muted">{will!.label}</dt>
                    <dd className={`break-words whitespace-pre-wrap ${s.state === "undone" ? "line-through" : ""}`}>{will!.text}</dd>
                  </dl>
                  {s.state === "done" || s.state === "undone" ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="inline-flex items-center gap-1.5 text-xs text-muted">
                        <Check aria-hidden className="size-3.5" />
                        {s.state === "done" ? doneCopy(p) : undoneCopy(p)}
                      </p>
                      {s.state === "done" && undoable(p) ? (
                        <Button variant="ghost" size="sm" aria-label={`${UNDO_CHANGE_COPY}: ${changeTitle(p)}`} onClick={() => void run(i, true)}>
                          {UNDO_CHANGE_COPY}
                        </Button>
                      ) : null}
                      {s.state === "done" && s.href ? (
                        <Link href={s.href} className="text-sm underline decoration-current/40 underline-offset-4">
                          {openCopy(p)}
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
                          <Button variant="secondary" size="sm" disabled={busy} aria-label={`${CONFIRM_CHANGE_COPY}: ${changeTitle(p)}`} onClick={() => void run(i, false)}>
                            {CONFIRM_CHANGE_COPY}
                          </Button>
                          <Button variant="ghost" size="sm" disabled={busy} aria-label={`${DISMISS_CHANGE_COPY}: ${changeTitle(p)}`} onClick={() => set(i, { state: "dismissed" })}>
                            {DISMISS_CHANGE_COPY}
                          </Button>
                          <span className="text-xs text-muted">{p.kind === "edit_document" ? EDIT_NOTE : p.kind === "draft_message" ? DRAFT_NOTE : CHANGE_NOTE}</span>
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
