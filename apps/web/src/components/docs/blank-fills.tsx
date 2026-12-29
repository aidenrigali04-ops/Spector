"use client";

import { blanksIn, BLANK_VALUES_MAX, valueEverywhere, type BlankSkipped, type BlankValue, type DocFill, type DocJSON, type FilledBlank } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { clsx } from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NotRead, RecordLinks } from "../ai/record-links";
import { Button } from "../ui";
import { fitsIn, followBlanks, putInBlanks, withValues, type BlankState, type FollowedBlanks, type PlacedBlank } from "./blank-spots";
import type { ProofHost } from "./proofread";

/*
 * Smart fill (Slice 8), in Spector's panel: each blank of the document with what the firm's records have for it, and
 * where that's kept, to fill or leave. "Fill all" puts in the ones with a single answer. Where the records don't agree
 * the person picks, and what nothing on file says is listed, to be filled by hand. The list follows the text.
 *
 * An agreement's is this list too (components/agreements/fill-draft.tsx). Its variables aren't words in the text: each
 * has one value wherever it's used, set by the page (`held`) and undone from its row.
 */

export const FILL_BLANKS = "Fill in the blanks";
export const FILL_REST = "Go through the rest of the blanks";
const SKIPPED: Record<BlankSkipped, string> = { suggested: "in words that are only suggested", footnotes: "in footnotes", quoted: "in block quotations" };
const listed = new Intl.ListFormat("en-US", { type: "conjunction" });
const count = (n: number, one: string, many: string) => (n === 1 ? `One ${one}` : `${n} ${many}`);

/** Whether the document has a blank to fill, as it's when this is shown. */
export function useHasBlanks(editor: Editor | null, asked: number): boolean {
  // `asked` counts the times the panel was opened: the text may have changed since the last.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => Boolean(editor && !editor.isDestroyed && blanksIn(editor.getJSON() as DocJSON).blanks.length), [editor, asked]);
}

/** Whether there's one answer to put in, that reads right where it goes, with nothing to know before it is. */
const plain = (blank: FilledBlank, fits: (text: string, blank: FilledBlank) => boolean) => blank.values.length === 1 && !blank.values[0]!.look && fits(blank.values[0]!.text, blank);
/** The most places of one blank that are shown. */
const PLACES_SHOWN = 6;
/** A blank at all of its places: open while one is. */
const overall = (placed: readonly PlacedBlank[], blank: number): BlankState => {
  const states = placed.filter((p) => p.blank === blank).map((p) => p.state);
  return states.includes("open") ? "open" : states.includes("filled") ? "filled" : "gone";
};
const allStates = (blanks: readonly FilledBlank[], placed: readonly PlacedBlank[]) => blanks.map((_, i) => overall(placed, i));

/** What each blank is called: what it asks for, its row in a table, or the words it's among. Two called the same say where they are. */
function namesOf(blanks: readonly FilledBlank[]): string[] {
  const names = blanks.map(({ asks, places: [at] }) => asks || at!.row || `${at!.before.slice(-24).trim()} ${at!.shows.slice(0, 6)} ${at!.after.slice(0, 16).trim()}`.trim());
  const seen = new Map<string, number>();
  const told = names.map((name, i) => {
    const { row, under } = blanks[i]!.places[0]!;
    const where = [row, under].find((w) => w && w !== name);
    return where && names.indexOf(name) !== names.lastIndexOf(name) ? `${name}, ${where}` : name;
  });
  return told.map((name) => {
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n > 1 ? `${name} (${n})` : name;
  });
}

/** Blanks that aren't words in the text, by their keys. */
export interface HeldBlanks {
  /** What one reads as now: empty while it's still to be filled, null once the text has no use of it. */
  valueOf: (key: string) => string | null;
  /** Sets these, all of them or none, each only while it still reads as `was`. False when they weren't: the page has said why. */
  set: (values: ReadonlyMap<string, { was: string; now: string }>) => Promise<boolean>;
}

/** What has the blanks, in the words around the list. */
export type FilledIn = "document" | "agreement";

export interface BlankFillsProps {
  fill: Extract<DocFill, { status: "filled" }>;
  host: ProofHost;
  /** What of the firm's records wasn't read. */
  notRead: readonly string[];
  /** Where the blanks are, from when they were asked for. */
  followed?: FollowedBlanks | null;
  /** Goes through those past the most it takes at once; null while something else is asked. */
  onRest?: ((from: number) => void) | null;
  /** Fills those with a key, where they aren't a document's merge fields. */
  held?: HeldBlanks | null;
  of?: FilledIn;
}

export function BlankFills({ fill: { blanks, signing, skipped, more, next, unread }, host: { editor, why, onShow, reads }, notRead, followed = null, onRest = null, held = null, of = "document" }: BlankFillsProps) {
  const [first] = useState(() => followed ?? (editor && !editor.isDestroyed ? followBlanks(editor, blanks, reads) : null));
  /** Where each is now. Drawn from `states`, which changes only when one is filled, undone or gone: not on every key. */
  const track = useRef(first);
  const [states, setStates] = useState(() => allStates(blanks, first?.placed ?? []));
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  /** What was picked, where there was more than one. */
  const [used, setUsed] = useState<ReadonlyMap<number, string>>(new Map());
  /** What the page was given for those it holds. */
  const [given, setGiven] = useState<ReadonlyMap<number, string>>(new Map());
  /** Those being set now: pressed again, one isn't set twice. */
  const setting = useRef(new Set<number>());
  const root = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);

  const follow = useCallback(() => {
    const now = allStates(blanks, track.current?.placed ?? []);
    setStates((was) => (now.every((s, i) => s === was[i]) ? was : now));
  }, [blanks]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    // Another editor of the same document: they're found in it by how they read.
    if (track.current?.editor !== editor) track.current = followBlanks(editor, blanks, reads);
    // It may have been edited since this was drawn, or while the page was put away.
    follow();
    return track.current.onChange(follow);
  }, [editor, blanks, follow, reads]);

  const isHeld = (i: number) => held !== null && blanks[i]!.key !== undefined;
  const now = blanks.map((b, i): BlankState => {
    if (!isHeld(i)) return states[i]!;
    const value = held!.valueOf(b.key!);
    return value === "" ? "open" : value !== null && value === given.get(i) ? "filled" : "gone";
  });
  const heldNow = held ? now.join() : "";

  // The button pressed goes: the keyboard goes on to the next one, or to how many are done.
  const pressed = useRef<number | null>(null);
  /** The one just undone: its own button is back. */
  const undone = useRef<number | null>(null);
  useEffect(() => {
    if (pressed.current === null) return;
    const [from, back] = [pressed.current, undone.current];
    pressed.current = undone.current = null;
    const buttons = [...(root.current?.querySelectorAll<HTMLButtonElement>("button[data-fill]:not(:disabled)") ?? [])];
    const onward = buttons.find((b) => (back === null ? Number(b.dataset.fill) > from : Number(b.dataset.fill) === back)) ?? buttons[0];
    (onward ?? status.current)?.focus({ preventScroll: !onward });
  }, [states, heldNow, left]);

  const fitsThere = (text: string, blank: FilledBlank) => (held && blank.key ? valueEverywhere(text, blank.places) !== null : fitsIn(text, blank));
  const putInText = (values: ReadonlyMap<number, string>) => {
    const now = track.current;
    if (!editor || now?.editor !== editor) return;
    pressed.current = Math.max(...values.keys());
    const before = now.placed;
    now.placed = withValues(before, values);
    if (putInBlanks(editor, now.placed, values)) return setUsed((was) => new Map([...was, ...values]));
    [now.placed, pressed.current] = [before, null];
  };
  /** Gives the page these values for the blanks it holds, or takes back what it was given. Another may be on its way. */
  const setHeld = async (changes: ReadonlyMap<number, { was: string; now: string }>, back = false) => {
    const values = new Map([...changes].filter(([i]) => !setting.current.has(i)));
    if (!held || !values.size) return false;
    for (const i of values.keys()) setting.current.add(i);
    [pressed.current, undone.current] = [Math.max(...values.keys()), back ? [...values.keys()][0]! : null];
    const give = (which: "was" | "now") => setGiven((all) => new Map([...all, ...[...values].map(([i, value]) => [i, value[which]] as const)]));
    // One taken back reads as filled until it's empty again, not as changed by somebody else.
    if (!back) give("now");
    const done = await held.set(new Map([...values].map(([i, value]) => [blanks[i]!.key!, value]))).catch(() => false);
    for (const i of values.keys()) setting.current.delete(i);
    // One that couldn't be set was never given, and one taken back isn't any more.
    if (done === back) give(done ? "now" : "was");
    if (!done) pressed.current = undone.current = null;
    return done;
  };
  /** It was empty when it was filled, or it wouldn't have been. */
  const takeBack = (i: number) => void setHeld(new Map([[i, { was: given.get(i)!, now: "" }]]), true);
  const put = (values: ReadonlyMap<number, string>) => {
    const inText = new Map([...values].filter(([i]) => !isHeld(i)));
    const others = new Map([...values].filter(([i]) => isHeld(i)));
    if (inText.size) putInText(inText);
    if (others.size)
      void setHeld(new Map([...others].map(([i, text]) => [i, { was: "", now: valueEverywhere(text, blanks[i]!.places)! }]))).then((done) => {
        if (done) setUsed((was) => new Map([...was, ...others]));
      });
  };
  const leave = (i: number) => {
    pressed.current = i;
    setLeft((was) => new Set([...was, i]));
  };
  const show = (i: number) => {
    const places = (track.current?.placed ?? []).filter((p) => p.blank === i);
    const at = places.find((p) => p.state === "open") ?? places.find((p) => p.state === "filled");
    if (at) onShow(at);
  };

  const all = blanks.map((b, i) => ({ b, i, state: now[i]! }));
  const ready = all.filter(({ b }) => plain(b, fitsThere));
  const pick = all.filter(({ b }) => b.values.length > 0 && !plain(b, fitsThere));
  const none = all.filter(({ b }) => !b.values.length && !b.byHand);
  const byHand = all.filter(({ b }) => b.byHand);
  const waiting = ready.filter(({ i, state }) => state === "open" && !left.has(i));
  const done = now.filter((s) => s === "filled").length;

  const names = namesOf(blanks);
  const source = (value: BlankValue) => (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {value.from ? <RecordLinks records={[value.from, ...value.also]} /> : value.look ? null : <span className="text-xs text-muted">From your firm&apos;s details</span>}
      {value.look && value.look !== value.from?.mark ? <span className="text-xs text-chip-warn-ink">{value.look}</span> : null}
    </span>
  );
  const row = ({ b, i, state }: (typeof all)[number]) => {
    const [open, name] = [state === "open", names[i]!];
    const fits = b.values.map((v) => fitsThere(v.text, b));
    // A variable's place in the text, if it has one there, is found whatever its value is.
    const inText = isHeld(i) ? states[i] !== "gone" : state !== "gone";
    const one = b.values.length === 1;
    return (
      <li key={i} className="flex flex-col gap-1.5">
        <p className={clsx("font-medium [overflow-wrap:anywhere]", open && !left.has(i) ? "text-ink" : "text-muted")}>{name}</p>
        {b.places.length > 1 ? <p className="text-xs text-muted">In {b.places.length} places:</p> : null}
        {b.asks || b.places.length > 1
          ? b.places.slice(0, PLACES_SHOWN).map((at, n) => (
              <p key={n} className="text-xs text-muted [overflow-wrap:anywhere]">
                {at.before.length > 32 ? "…" : ""}
                {at.before.slice(-32)}
                <span className="text-ink-2">{at.shows}</span>
                {at.after.slice(0, 24)}
                {at.after.length > 24 ? "…" : ""}
              </p>
            ))
          : null}
        {b.places.length > PLACES_SHOWN ? <p className="text-xs text-muted">and {b.places.length - PLACES_SHOWN} more</p> : null}
        {b.values.length > 1 && open ? <p className="text-xs text-chip-warn-ink">{b.values.length === BLANK_VALUES_MAX ? "There's more than one answer on file. Pick one, or check the records for others." : "There's more than one answer on file. Pick one."}</p> : null}
        {b.values.length ? (
          <ul aria-label={`For ${name}`} className="flex flex-col gap-2.5">
            {b.values.map((value, v) => (
              <li key={value.text} className="flex flex-col gap-1">
                <p className={clsx("[overflow-wrap:anywhere]", used.get(i) === value.text && state === "filled" ? "text-ok" : "text-ink")}>{value.text}</p>
                {source(value)}
                {!fits[v] && open ? <p className="text-xs text-chip-warn-ink">This doesn&apos;t fit the words around the blank. Write it in by hand.</p> : null}
                {!one && open && fits[v] ? (
                  <Button size="sm" className="self-start" data-fill={i} disabled={why !== null} aria-label={`Use this: ${value.text}, for ${name}`} onClick={() => put(new Map([[i, value.text]]))}>
                    Use this
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex min-h-7 flex-wrap items-center gap-1.5">
          {one && open && fits[0] ? (
            <Button size="sm" data-fill={i} disabled={why !== null} aria-label={`Fill: ${name}`} onClick={() => put(new Map([[i, b.values[0]!.text]]))}>
              Fill
            </Button>
          ) : null}
          {open && b.values.length && !left.has(i) ? (
            <Button size="sm" variant="ghost" aria-label={`Leave: ${name}`} onClick={() => leave(i)}>
              Leave
            </Button>
          ) : open && !b.values.length ? null : (
            <span className="text-xs text-muted">{open ? "Left blank" : state === "filled" ? "Filled" : "This has been filled in or changed."}</span>
          )}
          {isHeld(i) && state === "filled" ? (
            <Button size="sm" variant="ghost" disabled={why !== null} aria-label={`Undo: ${name}`} onClick={() => takeBack(i)}>
              Undo
            </Button>
          ) : null}
          {!inText ? null : (
            <Button size="sm" variant="ghost" aria-label={`Show in the text: ${name}`} onClick={() => show(i)}>
              Show
            </Button>
          )}
        </div>
      </li>
    );
  };
  const section = (title: string, rows: typeof all) =>
    rows.length ? (
      <section aria-label={title} className="flex flex-col gap-3 border-t border-line pt-3">
        <h3 className="text-xs font-semibold text-ink">{title}</h3>
        <ul className="flex flex-col gap-4">{rows.map(row)}</ul>
      </section>
    ) : null;

  return (
    <div ref={root} className="flex flex-col gap-4">
      <p ref={status} tabIndex={-1} className="text-ink-2 outline-none">
        {count(blanks.length + more, "blank", "blanks")} found{ready.length + pick.length ? `, and the records have something for ${ready.length + pick.length === blanks.length + more ? (blanks.length + more === 1 ? "it" : "all of them") : ready.length + pick.length}` : ""}.
        {done ? ` ${done} filled.` : ""}
      </p>
      {why ? <p className="text-xs text-chip-warn-ink">{why}</p> : null}
      {unread ? <p className="text-xs text-chip-warn-ink">{unread}</p> : null}
      {waiting.length > 1 ? (
        <Button size="sm" variant="primary" className="self-start" disabled={why !== null} onClick={() => put(new Map(waiting.map(({ b, i }) => [i, b.values[0]!.text])))}>
          Fill all {waiting.length}
        </Button>
      ) : null}
      {/* The line above says how many: a screen reader isn't read them all as they come. */}
      <div aria-live="off" className="flex flex-col gap-4 empty:hidden">
        {ready.length ? (
          <ul aria-label="Ready to fill" className="flex flex-col gap-4">
            {ready.map(row)}
          </ul>
        ) : null}
        {section("Look at these first", pick)}
        {section(unread ? "Not looked for" : "No clear answer on file", none)}
        {section("For you to fill in", byHand)}
      </div>
      {more ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-ink-2">{more === 1 ? "One more blank hasn't" : `${more} more blanks haven't`} been gone through.</p>
          {onRest && next !== undefined ? (
            <Button size="sm" onClick={() => onRest(next)}>
              {FILL_REST}
            </Button>
          ) : null}
        </div>
      ) : null}
      <NotRead notRead={notRead} />
      <SignersNote signing={signing} skipped={skipped} of={of} />
    </div>
  );
}

/** What Smart fill leaves alone, and says it does. */
function SignersNote({ signing, skipped, of }: Pick<BlankFillsProps["fill"], "signing" | "skipped"> & { of: FilledIn }) {
  const what = of === "agreement" ? "field" : "blank";
  return signing || skipped.length ? (
    <p className="text-xs text-muted">
      {signing ? `${signing === 1 ? `One ${what} is` : `${signing} ${what}s are`} left for whoever signs.` : ""}
      {skipped.length ? `${signing ? " " : ""}Blanks ${listed.format(skipped.map((s) => SKIPPED[s]))} aren't filled here.` : ""}
    </p>
  ) : null;
}

/** When there was nothing to fill. */
export function NoBlanks({ fill: { signing, skipped }, of = "document" }: { fill: Extract<DocFill, { status: "no_blanks" }>; of?: FilledIn }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-ink-2">There&apos;s no blank to fill in this {of}. Spector looks for {of === "agreement" ? "variables with no value" : "merge fields"}, words in brackets like [Hourly rate], and lines to write on.</p>
      <SignersNote signing={signing} skipped={skipped} of={of} />
    </div>
  );
}
