"use client";

import { FILTER_WORDS_MAX, leavesOutNeverActive, saysWhatToShow, type Condition, type FilterWords, type PlacedFilters } from "@spector/core";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RecordObject } from "@/server/crm/filters";
import { useAsking } from "../ai/asking";
import { Button, Spinner } from "../ui";
import type { SearchOffer } from "./quick-filters";

/*
 * Filters in words (M1, Slice 6): what a list should show, typed in its search box, as the list's own filters. They go
 * where a person would put them (`placeClientFilters` and its like), so each is on screen and can be changed, and under
 * them a line says whose words they're from, what of it wasn't used, and what they leave out. Undo brings back the list
 * and the words.
 */

/** What the search box says it takes, by list, when it takes words. */
export const WORDS_PLACEHOLDER: Record<RecordObject, string> = {
  client: "Name, email, or say what to show",
  person: "Name, email, or say what to show",
  matter: "Name, number, or say what to show",
};

const NOUN: Record<RecordObject, string> = { client: "Clients", person: "People", matter: "Matters" };
const SAYS: Record<"none" | "refused" | "full", string> = {
  none: "Spector found nothing in that to filter this list by.",
  refused: "Spector can't make filters from that. Say it another way.",
  full: "There's no room for these filters beside the ones that are on. Remove some, then try again.",
};

const quoted = (words: readonly string[]) => words.map((w) => `“${w}”`).join(", ");

/** Whether something the list was filtered by still filters it. */
function kept(was: unknown, is: unknown): boolean {
  if (!Array.isArray(was)) return was !== null && was === is;
  const still = new Set((is as unknown[]).map((v) => JSON.stringify(v)));
  return was.some((v) => still.has(JSON.stringify(v)));
}

/** What an answer that changed the list says under it. */
interface Made<Q> {
  words: string;
  notes: string[];
  /** The list as it was, with the words back in its search box. */
  before: Q;
  /** What the list filters by since: another filter, and this is about a list that's gone. */
  key: string;
}

export function useFilterWords<Q extends { q: string }>({
  object,
  on,
  query,
  filters,
  view,
  place,
  show,
}: {
  object: RecordObject;
  /** Whether words can be turned into filters here (`clients-filters`). */
  on: boolean;
  query: Q;
  /** The parts of the query that narrow the list. */
  filters: readonly (keyof Q)[];
  /** The built-in view on screen that narrows the list too, by name; null when it doesn't. */
  view: string | null;
  place: (query: Q, groups: readonly Condition[][]) => PlacedFilters<Q> | null;
  show: (query: Q) => void;
}): { offer: SearchOffer | undefined; note: React.ReactNode } {
  const { asked, now, send, stop, dismiss } = useAsking<{ words: string }, { answer: FilterWords }>(`filters:${object}`, (body) => (typeof body.status === "string" ? { answer: body as unknown as FilterWords } : null));
  const [made, setMade] = useState<Made<Q> | null>(null);
  const [full, setFull] = useState(false);
  const [taken, setTaken] = useState(0);
  const keyOf = (q: Q) => JSON.stringify(filters.map((f) => q[f]));
  // The list may change while the words are read.
  const latest = useRef({ query, view });
  useEffect(() => {
    latest.current = { query, view };
  });
  const leave = useRef(dismiss);
  useEffect(() => {
    leave.current = dismiss;
  });
  // What was asked is of this visit to the list.
  useEffect(() => () => leave.current(), []);

  const run = async (words: string) => {
    setMade(null);
    setFull(false);
    await send({ words: words.trim() }, "/api/crm/filters", { object, words: words.trim() });
    const reply = now()?.reply;
    if (reply?.status !== "read" || reply.answer.status !== "filters") return;
    const { groups, notUsed } = reply.answer;
    const was = latest.current;
    const next = place(was.query, groups);
    if (!next) {
      setFull(true);
      return;
    }
    dismiss();
    setMade({
      words: words.trim(),
      before: { ...was.query, q: words.trim() },
      key: keyOf(next.query),
      notes: [
        ...(notUsed.length ? [`Not used: ${quoted(notUsed)}.`] : []),
        ...(groups.length > 1 ? [`They're in Advanced filters${next.replaced ? ", in place of the ones that were there" : ""}.`] : []),
        ...(leavesOutNeverActive(groups) ? [`${NOUN[object]} with no activity at all aren't in the list.`] : []),
        ...(filters.some((f) => f !== "q" && kept(was.query[f], next.query[f])) ? ["Filters that were on still are."] : []),
        ...(was.view ? [`Only the ${was.view} view is searched.`] : []),
      ],
    });
    setTaken((n) => n + 1);
    show(next.query);
  };

  if (!on) return { offer: undefined, note: null };

  const reply = asked?.reply;
  const line = "order-last flex w-full min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1 text-sm";
  const problem = full ? SAYS.full : reply?.status === "read" && reply.answer.status !== "filters" ? SAYS[reply.answer.status] : reply?.status === "failed" ? reply.message : null;
  const again = reply?.status === "failed" && !reply.final;
  const close = () => {
    setMade(null);
    setFull(false);
    dismiss();
  };
  const hide = (
    <button type="button" aria-label="Hide" onClick={close} className="inline-flex size-6 items-center justify-center rounded-sm text-icon hover:bg-surface hover:text-ink">
      <X aria-hidden className="size-3.5" />
    </button>
  );

  return {
    offer: {
      label: "Make filters from this",
      fits: (text) => reply?.status !== "asking" && text.trim().length <= FILTER_WORDS_MAX && saysWhatToShow(text),
      run: (text) => {
        if (reply?.status !== "asking") void run(text.slice(0, FILTER_WORDS_MAX));
      },
      onType: () => {
        if (reply) dismiss();
        setFull(false);
      },
      taken,
    },
    note: (
      <>
        {/* Always here, so a screen reader hears what becomes of the words. */}
        <p role="status" aria-label="Filters from words" className="sr-only">
          {reply?.status === "asking" ? "Making filters" : (problem ?? (made && made.key === keyOf(query) ? `Filters made from ${quoted([made.words])}. ${made.notes.join(" ")}` : ""))}
        </p>
        {reply?.status === "asking" ? (
          <div className={line}>
            <Spinner className="size-3.5 text-muted" />
            <span className="min-w-0 text-muted">Making filters from your words…</span>
            <Button size="sm" variant="ghost" onClick={stop}>
              Stop
            </Button>
          </div>
        ) : problem ? (
          <div className={line}>
            <span className="min-w-0 text-ink-2">{problem}</span>
            {again ? (
              <Button size="sm" variant="ghost" onClick={() => void run(asked!.words)}>
                Try again
              </Button>
            ) : null}
            {hide}
          </div>
        ) : made && made.key === keyOf(query) ? (
          <div className={line}>
            <span className="min-w-0 text-muted">
              Filters made from <span className="text-ink-2">{quoted([made.words])}</span>. {made.notes.join(" ")}
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setMade(null);
                show(made.before);
              }}
            >
              Undo
            </Button>
            {hide}
          </div>
        ) : null}
      </>
    ),
  };
}
