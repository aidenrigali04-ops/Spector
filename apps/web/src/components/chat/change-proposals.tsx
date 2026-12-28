"use client";

import { moveEvent } from "@/app/(paper)/(app)/calendar/actions";
import { Button } from "@/components/ui";
import {
  CHANGE_DONE_COPY,
  CHANGE_FAILED_COPY,
  CHANGE_NOTE,
  CHANGE_UNDONE_COPY,
  CHANGES_HEADING,
  changeTitle,
  CONFIRM_CHANGE_COPY,
  DISMISS_CHANGE_COPY,
  spanLine,
  UNDO_CHANGE_COPY,
} from "@/lib/change-copy";
import type { ChangeProposal } from "@spector/core";
import { Check } from "lucide-react";
import { useId, useRef, useState } from "react";

type ItemState =
  | { state: "open" }
  | { state: "working" }
  | { state: "done" }
  | { state: "undone" }
  | { state: "failed"; error: string; undoing?: boolean }
  | { state: "dismissed" };

/**
 * Changes Spector proposes under a chat answer (chat actions, slice 2): what it would move, from when, to when, with
 * Confirm and Dismiss. Nothing changes until a person presses Confirm, which moves the event through the calendar's
 * own action (its permissions and checks). A confirmed move can be undone here. The cards are gone after a reload.
 */
export function ChangeProposals({ proposals }: { proposals: readonly ChangeProposal[] }) {
  const [items, setItems] = useState<ItemState[]>(() => proposals.map(() => ({ state: "open" })));
  const [announcement, setAnnouncement] = useState("");
  /** Set at once on the first click, before React has re-rendered the button off. */
  const inFlight = useRef(new Set<number>());
  const headingId = useId();

  const set = (i: number, next: ItemState) => setItems((all) => all.map((s, j) => (j === i ? next : s)));

  async function move(i: number, back: boolean) {
    const proposal = proposals[i];
    if (!proposal || inFlight.current.has(i)) return;
    inFlight.current.add(i);
    set(i, { state: "working" });
    let result: Awaited<ReturnType<typeof moveEvent>>;
    try {
      result = await moveEvent(proposal.eventId, back ? proposal.from : proposal.to);
    } catch {
      result = { ok: false, message: CHANGE_FAILED_COPY };
    }
    inFlight.current.delete(i);
    if (result.ok) {
      set(i, { state: back ? "undone" : "done" });
      setAnnouncement(back ? CHANGE_UNDONE_COPY : CHANGE_DONE_COPY);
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
          <ul className="flex flex-col gap-3">
            {shown.map(({ p, i, s }) => {
              const busy = s.state === "working";
              const undoing = s.state === "failed" && s.undoing === true;
              return (
                <li key={i} className="flex flex-col gap-2">
                  <p className="text-sm font-medium break-words">{changeTitle(p)}</p>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted">From</dt>
                    <dd className={s.state === "done" ? "line-through" : undefined}>{spanLine(p.from)}</dd>
                    <dt className="text-muted">To</dt>
                    <dd className={s.state === "undone" ? "line-through" : undefined}>{spanLine(p.to)}</dd>
                  </dl>
                  {s.state === "done" || s.state === "undone" ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="inline-flex items-center gap-1.5 text-xs text-muted">
                        <Check aria-hidden className="size-3.5" />
                        {s.state === "done" ? CHANGE_DONE_COPY : CHANGE_UNDONE_COPY}
                      </p>
                      {s.state === "done" ? (
                        <Button variant="ghost" size="sm" aria-label={`${UNDO_CHANGE_COPY}: ${changeTitle(p)}`} onClick={() => void move(i, true)}>
                          {UNDO_CHANGE_COPY}
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {undoing ? (
                        <Button variant="secondary" size="sm" onClick={() => void move(i, true)}>
                          {UNDO_CHANGE_COPY}
                        </Button>
                      ) : (
                        <>
                          <Button variant="secondary" size="sm" disabled={busy} aria-label={`${CONFIRM_CHANGE_COPY}: ${changeTitle(p)}`} onClick={() => void move(i, false)}>
                            {CONFIRM_CHANGE_COPY}
                          </Button>
                          <Button variant="ghost" size="sm" disabled={busy} aria-label={`${DISMISS_CHANGE_COPY}: ${changeTitle(p)}`} onClick={() => set(i, { state: "dismissed" })}>
                            {DISMISS_CHANGE_COPY}
                          </Button>
                          <span className="text-xs text-muted">{CHANGE_NOTE}</span>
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
