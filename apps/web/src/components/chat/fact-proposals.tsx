"use client";

import { approveFactAction } from "@/app/(paper)/(app)/matters/[id]/actions";
import { Button } from "@/components/ui";
import {
  ADD_PROPOSAL_COPY,
  DISMISS_PROPOSAL_COPY,
  FACT_FAILED_COPY,
  PROPOSAL_ADDED_COPY,
  PROPOSALS_HEADING,
  proposalLine,
  type FactProposal,
} from "@/lib/fact-sheet-copy";
import { Check, Plus } from "lucide-react";
import { useId, useRef, useState } from "react";

type ItemState =
  | { state: "open" }
  | { state: "adding" }
  | { state: "added" }
  | { state: "failed"; error: string }
  | { state: "dismissed" };

/**
 * Facts Spector proposes under a matter chat's answer (C5): "Add to the fact sheet?", each "<label>: <value>"
 * with Add and Dismiss. Nothing is stored until a person presses Add; Dismiss only hides it here, and the
 * proposals are gone after a reload.
 */
export function FactProposals({
  matterId,
  proposals,
}: {
  matterId: string;
  proposals: readonly FactProposal[];
}) {
  const [items, setItems] = useState<ItemState[]>(() => proposals.map(() => ({ state: "open" })));
  const [announcement, setAnnouncement] = useState("");
  /** Set at once on the first click, before React has re-rendered the button off. */
  const inFlight = useRef(new Set<number>());
  const headingId = useId();
  const list = useRef<HTMLUListElement>(null);

  /** Hides a proposal here; focus goes to the next proposal still asking, so it is never lost. */
  function dismiss(i: number) {
    set(i, { state: "dismissed" });
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus(),
    );
  }

  const set = (i: number, next: ItemState) =>
    setItems((all) => all.map((s, j) => (j === i ? next : s)));

  async function add(i: number) {
    const proposal = proposals[i];
    if (!proposal || inFlight.current.has(i)) return;
    inFlight.current.add(i);
    set(i, { state: "adding" });
    let result: Awaited<ReturnType<typeof approveFactAction>>;
    try {
      result = await approveFactAction(matterId, proposal);
    } catch {
      result = { ok: false, error: FACT_FAILED_COPY };
    }
    inFlight.current.delete(i);
    if (result.ok) {
      set(i, { state: "added" });
      setAnnouncement(PROPOSAL_ADDED_COPY);
    } else {
      set(i, { state: "failed", error: result.error });
    }
  }

  const shown = proposals
    .map((p, i) => ({ p, i, s: items[i] ?? { state: "open" as const } }))
    .filter((x) => x.s.state !== "dismissed");

  return (
    <>
      {shown.length > 0 ? (
        <section
          aria-labelledby={headingId}
          className="flex max-w-prose flex-col gap-2 rounded-[14px] border border-line p-4"
        >
          <h3 id={headingId} className="text-sm font-medium">
            {PROPOSALS_HEADING}
          </h3>
          <ul ref={list} className="flex flex-col gap-3">
            {shown.map(({ p, i, s }) => (
              <li key={i} className="flex flex-col gap-2">
                <p className="text-sm break-words">{proposalLine(p)}</p>
                {s.state === "added" ? (
                  <p className="inline-flex items-center gap-1.5 text-xs text-muted">
                    <Check aria-hidden className="size-3.5" />
                    {PROPOSAL_ADDED_COPY}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={s.state === "adding"}
                      aria-label={`${ADD_PROPOSAL_COPY} ${p.label}`}
                      onClick={() => void add(i)}
                    >
                      <Plus aria-hidden />
                      {ADD_PROPOSAL_COPY}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={s.state === "adding"}
                      aria-label={`${DISMISS_PROPOSAL_COPY} ${p.label}`}
                      onClick={() => dismiss(i)}
                    >
                      {DISMISS_PROPOSAL_COPY}
                    </Button>
                  </div>
                )}
                {s.state === "failed" ? (
                  <p role="alert" className="text-sm text-danger">
                    {s.error}
                  </p>
                ) : null}
              </li>
            ))}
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
