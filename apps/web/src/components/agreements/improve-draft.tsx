"use client";

import type { DraftGaps, Gap, GapWay, VariableValues } from "@spector/core/agreements";
import type { PassageLink } from "@spector/core/docs";
import type { Node as PMModelNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { clsx } from "clsx";
import { ListChecks } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { carryFixes, makeFixes, placeAgain, placeFixes, unmakeFixes, type PlacedFix } from "../docs/proof-fixes";
import { goToSpot } from "../docs/go-to-passage";
import type { WriteControl } from "../docs/help-me-write";
import { putInAnew } from "../docs/put-in-anew";
import { carried } from "../docs/write-at";
import { useShell } from "../shell/shell-context";
import { Button } from "../ui";
import { GONE, IMPROVE_IT } from "./card-words";
import { CheckSection, useReadsAs, type CheckWords, type DraftHost } from "./check-text";
import { useDraftCheck, type DraftCheck } from "./draft-check";
import { addSection } from "./improve-at";
import { anyLeft, checkText, standsAt, takeBack } from "./rearrange";
import { goToRead, startsOfRead, stillThere, type Reads } from "./reword-at";

/*
 * A draft's loose ends (AI in Agreements, part 4), in Spector's panel: terms nobody defined, amounts and dates that
 * disagree, references that lead nowhere, and sections of its template it doesn't have. Each says what's wrong and
 * where, with the change that would put it right, to make and to undo. A change is the lawyer's edit of the open text,
 * saved as any other. Nothing is changed in bulk, and nothing here says that the agreement is sound.
 */

/** `reads`: what the variables and fields read as when it was read, as for a proofread. */
export interface GapsRead {
  found: DraftGaps;
  reads: Reads;
}
export type LooseEnds = DraftCheck<GapsRead>;
export const useLooseEnds = (agreementId: string, asks: number, settle: () => Promise<boolean>): LooseEnds => useDraftCheck<GapsRead>(`/api/agreements/${agreementId}/improve`, "found", asks, settle);

/** What the list needs of the page: how a fix is made, and how the rest is gone to and put in. */
export interface ImproveHost extends DraftHost {
  /** Brings the text to the front, and then shows a place in it. */
  toText: (show: () => void) => void;
  /** Opens the card that writes a clause. Null where Spector doesn't write them. */
  onWrite: WriteControl["open"] | null;
  /** What the variables are now: one may have changed since it was read. */
  values: VariableValues;
}

const WORDS: CheckWords = {
  label: "Improve it",
  ask: IMPROVE_IT,
  again: "Check it again",
  hint: "Undefined terms, values that disagree, broken references, and what its template has that it doesn't.",
  asking: "Reading it for loose ends…",
};
const SAYS: Record<Exclude<DraftGaps["status"], "checked">, string> = {
  empty: "There's no text in it to check yet.",
  too_long: "This agreement is too long for Spector to check at once.",
  refused: "Spector couldn't check this agreement.",
};

export function ImproveDraft({ checking, host }: { checking: LooseEnds; host: ImproveHost }) {
  return (
    <CheckSection checking={checking} words={WORDS} icon={ListChecks}>
      {({ found, reads }) => (found.status === "checked" ? <Found found={found} asRead={reads} host={host} /> : <p className="text-ink-2">{SAYS[found.status]}</p>)}
    </CheckSection>
  );
}

/** Which way of which finding a fix belongs to. */
interface Owner {
  gap: number;
  way: number;
}
const LISTED = new Intl.ListFormat("en-US", { type: "conjunction" });
/** The most places one way shows before "and 3 more". */
const SHOWN = 2;

function Found({ found: { gaps, template, skipped = [] }, asRead, host }: { found: Extract<DraftGaps, { status: "checked" }>; asRead: Reads; host: ImproveHost }) {
  const { editor, why, onShow, toText, onWrite, values } = host;
  const reads = useReadsAs(asRead);
  const { notify } = useShell();
  const [owners] = useState<Owner[]>(() => gaps.flatMap((g, gap) => g.ways.flatMap((w, way) => w.fixes.map(() => ({ gap, way })))));
  const [first] = useState<readonly PlacedFix[]>(() => {
    const fixes = gaps.flatMap((g) => g.ways.flatMap((w) => w.fixes));
    return editor && !editor.isDestroyed ? placeFixes(editor.state.doc, fixes, reads) : fixes.map((fix) => ({ fix, from: 0, to: 0, state: "gone" as const, beside: "" }));
  });
  /** Where each change is now. Drawn from `states`, which changes only when one is made, undone or gone. */
  const placed = useRef(first);
  const [states, setStates] = useState(() => first.map((p) => p.state));
  /** Where the paragraph of each finding starts now: a change made to its words, one from this list too, doesn't lose it. */
  const [begin] = useState(() => (editor && !editor.isDestroyed ? startsOfRead(editor, gaps.flatMap((g) => g.places), asRead) : new Map<PassageLink, number>()));
  const starts = useRef(begin);
  /** The changes whose own words are still there, and what they were copied from isn't: making one would put in what nothing says any more. */
  const [lost, setLost] = useState<ReadonlySet<GapWay>>(new Set());
  /** The sections put in from here, by finding, and whether each still stands as it went in. One that's gone again, by whatever way, isn't among those. */
  const added = useRef(new Map<number, { blocks: PMModelNode[]; check: string[] }>());
  const [standing, setStanding] = useState<ReadonlyMap<number, { whole: boolean; check: string[] }>>(new Map());
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);

  const follow = useCallback((now: readonly PlacedFix[], doc: PMModelNode) => {
    placed.current = now;
    setStates((was) => (now.every((p, i) => p.state === was[i]) ? was : now.map((p) => p.state)));
    if (added.current.size)
      setStanding((was) => {
        const is = new Map<number, { whole: boolean; check: string[] }>();
        for (const [gap, { blocks, check }] of added.current) {
          const whole = standsAt(doc, blocks) !== null;
          if (whole || anyLeft(doc, blocks)) is.set(gap, { whole, check });
        }
        return is.size === was.size && [...is].every(([gap, { whole }]) => was.get(gap)?.whole === whole) ? was : is;
      });
  }, []);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const weigh = () => {
      const now = gaps.flatMap((g) =>
        g.ways.filter(({ rests }) => {
          if (!rests) return false;
          const place = "place" in rests ? g.places[rests.place] : undefined;
          return !stillThere(editor, rests, place, place && starts.current.get(place), { values, roles: asRead.roles });
        }),
      );
      setLost((was) => (now.length === was.size && now.every((way) => was.has(way)) ? was : new Set(now)));
    };
    const changed = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      const anew = putInAnew(transaction);
      starts.current = new Map(
        [...starts.current].flatMap(([link, pos]) => {
          const now = !anew && transaction.mapping.mapResult(pos, -1).deletedAcross ? null : carried(transaction, pos);
          return now === null ? [] : [[link, now] as const];
        }),
      );
      follow(carryFixes(transaction, placed.current), transaction.doc);
      weigh();
    };
    editor.on("transaction", changed);
    // It may have been edited since this was drawn, or while the page was put away.
    follow(placeAgain(editor.state.doc, placed.current, reads), editor.state.doc);
    weigh();
    return () => void editor.off("transaction", changed);
  }, [editor, follow, reads, gaps, asRead, values]);

  // The button pressed goes: the keyboard goes to the next one in its row, or in the row after.
  const pressed = useRef<number | null>(null);
  useEffect(() => {
    if (pressed.current === null) return;
    const row = pressed.current;
    pressed.current = null;
    const rows = [...(root.current?.querySelectorAll<HTMLElement>("li[data-gap]") ?? [])].filter((li) => Number(li.dataset.gap) >= row);
    const onward = rows.flatMap((li) => [...li.querySelectorAll<HTMLButtonElement>("button[data-act]:not(:disabled)")])[0];
    (onward ?? status.current)?.focus({ preventScroll: !onward });
  }, [states, standing, left, lost]);

  const of = (gap: number, way: number) => placed.current.filter((_, i) => owners[i]!.gap === gap && owners[i]!.way === way);
  const stateOf = (gap: number, way: number) => {
    const all = states.filter((_, i) => owners[i]!.gap === gap && owners[i]!.way === way);
    return all.includes("fixed") && !all.includes("open") ? "made" : all.includes("open") ? "open" : "gone";
  };
  const act = (gap: number, change: () => unknown) => {
    pressed.current = gap;
    if (!change()) pressed.current = null;
  };
  const add = (gap: number, section: NonNullable<Gap["section"]>) =>
    act(gap, () => {
      const put = editor && addSection(editor, section, asRead);
      if (!put) return false;
      added.current.set(gap, put);
      setStanding((was) => new Map([...was, [gap, { whole: true, check: put.check }]]));
      return true;
    });
  const takeOut = (gap: number) =>
    act(gap, () => {
      const put = added.current.get(gap);
      const done = editor && put && takeBack(editor, put.blocks);
      if (!done) return false;
      const check = checkText(done);
      if (check) notify(done.mentions.length ? `Renumbered. ${check}` : check, { tone: "info" });
      return true;
    });

  /** To a passage as Spector read it: its words, or the fee table that says it. */
  const goTo = (place: PassageLink): boolean => {
    if (!editor || editor.isDestroyed) return false;
    const at = starts.current.get(place);
    const $at = at === undefined ? null : editor.state.doc.resolve(at);
    if (!$at?.parent.isTextblock || !$at.parent.content.size) return goToRead(editor, place, asRead);
    goToSpot(editor, { from: $at.start(), to: $at.end() });
    return true;
  };
  const show = (place: PassageLink) => toText(() => !goTo(place) && notify(GONE));
  /** A definition is a clause like any other: asked for after the paragraph that uses the term, and read before it goes in. */
  const define = (term: string, place: PassageLink) => {
    if (!editor || !onWrite) return;
    toText(() => {
      if (!goTo(place)) return notify(GONE);
      onWrite({ request: `Define “${term}”, as this agreement uses it.`, picks: [], at: editor.state.selection.to });
    });
  };

  const doneIn = (g: Gap, gap: number) => (standing.has(gap) ? "added" : g.ways.some((_, way) => stateOf(gap, way) === "made") ? "made" : null);
  const done = gaps.filter((g, gap) => doneIn(g, gap)).length;

  const row = (g: Gap, gap: number) => {
    const made = g.ways.findIndex((_, way) => stateOf(gap, way) === "made");
    const isAdded = standing.has(gap);
    const toCheck = standing.get(gap)?.check ?? [];
    const settled = made >= 0 || isAdded;
    const open = settled ? [] : g.ways.flatMap((way, i) => (stateOf(gap, i) === "open" && !lost.has(way) ? [{ way, i }] : []));
    const changed = !settled && g.ways.length > 0 && !open.length;
    const quiet = settled || left.has(gap);
    return (
      <li key={gap} data-gap={gap} className="flex flex-col gap-1.5">
        <p className={clsx("[overflow-wrap:anywhere]", quiet ? "text-muted" : "text-ink")}>{g.says}</p>
        {left.has(gap) || settled
          ? null
          : open.map(({ way, i }) => (
              <div key={i} className="flex flex-col items-start gap-1.5">
                <ul className="flex flex-col gap-0.5 text-[13px] text-ink-2">
                  {way.fixes.slice(0, SHOWN).map((f, k) => (
                    <li key={k} className="[overflow-wrap:anywhere]">
                      {f.before.length > 24 ? "…" : ""}
                      {f.before.slice(-24)}
                      <del className="bg-danger-soft text-danger line-through">{f.was}</del> <ins className="bg-ok-soft text-ok underline decoration-ok-mark">{f.now}</ins>
                      {f.after.slice(0, 24)}
                      {f.after.length > 24 ? "…" : ""}
                    </li>
                  ))}
                  {way.fixes.length > SHOWN ? <li className="text-muted">and {way.fixes.length - SHOWN} more</li> : null}
                </ul>
                <Button size="sm" data-act className="h-auto min-h-8 max-w-full py-1 text-left whitespace-normal" disabled={why !== null} onClick={() => act(gap, () => editor && makeFixes(editor, of(gap, i)))}>
                  {way.label}
                </Button>
              </div>
            ))}
        {toCheck.length ? (
          <p className="text-xs text-chip-warn-ink [overflow-wrap:anywhere]">
            It points to {LISTED.format(toCheck)}. Check that {toCheck.length === 1 ? "it means" : "they mean"} the right section here.
          </p>
        ) : null}
        {g.section && !left.has(gap) && !settled ? (
          <details className="rounded-md bg-surface px-3 py-2 text-[13px] text-ink-2">
            <summary className="cursor-pointer font-medium text-ink">Read it</summary>
            <div className="mt-1.5 flex flex-col gap-1.5">
              {g.section.lines.map((line, i) => (
                <p key={i} className={clsx("[overflow-wrap:anywhere]", line.kind === "heading" && "font-medium text-ink", (line.kind === "bullet" || line.kind === "numbered") && "pl-3")}>
                  {line.text}
                </p>
              ))}
            </div>
          </details>
        ) : null}
        <div className="flex min-h-7 flex-wrap items-center gap-1.5">
          {settled ? (
            <>
              <span className="text-xs text-muted">{isAdded ? (standing.get(gap)!.whole ? "Added" : "Added, and changed since") : "Changed"}</span>
              {isAdded && !standing.get(gap)!.whole ? null : (
                <Button size="sm" variant="ghost" data-act disabled={why !== null} aria-label={`Undo: ${g.says}`} onClick={() => (isAdded ? takeOut(gap) : act(gap, () => editor && unmakeFixes(editor, of(gap, made))))}>
                  Undo
                </Button>
              )}
            </>
          ) : left.has(gap) ? (
            <span className="text-xs text-muted">Left as it is</span>
          ) : (
            <>
              {changed ? <span className="text-xs text-muted">These words have changed.</span> : null}
              {g.section ? (
                <Button size="sm" data-act disabled={why !== null} aria-label={`Add it: “${g.section.title}”`} onClick={() => add(gap, g.section!)}>
                  Add it
                </Button>
              ) : null}
              {g.define && onWrite && g.places[0] ? (
                <Button size="sm" data-act disabled={why !== null} aria-label={`Write a definition of “${g.define}”`} onClick={() => define(g.define!, g.places[0]!)}>
                  Write a definition
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                data-act
                aria-label={`Leave: ${g.says}`}
                onClick={() => {
                  pressed.current = gap + 1;
                  setLeft((was) => new Set([...was, gap]));
                }}
              >
                Leave
              </Button>
            </>
          )}
          {made >= 0 ? (
            <Button size="sm" variant="ghost" aria-label={`Show the change: ${g.ways[made]!.label}`} onClick={() => onShow(of(gap, made)[0]!)}>
              Show
            </Button>
          ) : isAdded || changed ? null : (
            g.places.map((place, i) => (
              <Button key={i} size="sm" variant="ghost" aria-label={`Show ${g.places.length > 1 ? i + 1 : "it"} in the text: ${g.says}`} onClick={() => show(place)}>
                {g.places.length > 1 ? `Show ${i + 1}` : "Show"}
              </Button>
            ))
          )}
        </div>
      </li>
    );
  };

  return (
    <div ref={root} className="flex flex-col gap-4">
      <p ref={status} tabIndex={-1} className="text-ink-2 outline-none">
        {gaps.length ? `${gaps.length === 1 ? "One thing" : `${gaps.length} things`} to look at.${done ? ` ${done} done.` : ""}` : "Spector found no loose ends."}
      </p>
      {why && gaps.length ? <p className="text-xs text-chip-warn-ink">{why}</p> : null}
      {/* The line above says how many: a screen reader isn't read them all as they come. */}
      {gaps.length ? (
        <ul aria-live="off" aria-label="Loose ends" className="flex flex-col gap-4">
          {gaps.map(row)}
        </ul>
      ) : null}
      <p className="text-xs text-muted">
        Checked: terms, amounts and dates that should match, and references{template ? `, and its sections against “${template}”` : ""}.{template ? "" : " It has no template to compare it with."}
        {skipped.length ? ` Spector didn’t compare ${skipped.map((title) => `“${title}”`).join(", ")} from the template: look at ${skipped.length === 1 ? "that one" : "those"} yourself.` : ""} It isn&apos;t a legal review: read it through before you send it.
      </p>
    </div>
  );
}
