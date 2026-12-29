"use client";

import { blanksIn, BLANK_VALUES_MAX, type BlankSkipped, type BlankValue, type DocFill, type DocJSON, type FilledBlank } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { clsx } from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NotRead, RecordLinks } from "../ai/record-links";
import { Button } from "../ui";
import { carryBlanks, placeBlanks, placeBlanksAgain, putInBlanks, withValues, type BlankState, type PlacedBlank } from "./blank-spots";
import type { ProofHost } from "./proofread";

/*
 * Smart fill (Slice 8), in Spector's panel: each blank of the document with what the firm's records have for it, and
 * where that's kept, to fill or leave. "Fill all" puts in the ones with a single answer. Where the records don't agree
 * the person picks, and what nothing on file says is listed, to be filled by hand. The list follows the text.
 */

export const FILL_BLANKS = "Fill in the blanks";
const SKIPPED: Record<BlankSkipped, string> = { suggested: "in words that are only suggested", footnotes: "in footnotes" };
const listed = new Intl.ListFormat("en-US", { type: "conjunction" });
const count = (n: number, one: string, many: string) => (n === 1 ? `One ${one}` : `${n} ${many}`);

/** Whether the document has a blank to fill, as it's when this is shown. */
export function useHasBlanks(editor: Editor | null, asked: number): boolean {
  // `asked` counts the times the panel was opened: the text may have changed since the last.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => Boolean(editor && !editor.isDestroyed && blanksIn(editor.getJSON() as DocJSON).blanks.length), [editor, asked]);
}

/** Whether there's one answer to put in, with nothing to know before it is. */
const plain = ({ values }: FilledBlank) => values.length === 1 && !values[0]!.look;
/** A blank at all of its places: open while one is. */
const overall = (placed: readonly PlacedBlank[], blank: number): BlankState => {
  const states = placed.filter((p) => p.blank === blank).map((p) => p.state);
  return states.includes("open") ? "open" : states.includes("filled") ? "filled" : "gone";
};
const allStates = (blanks: readonly FilledBlank[], placed: readonly PlacedBlank[]) => blanks.map((_, i) => overall(placed, i));

export interface BlankFillsProps {
  fill: Extract<DocFill, { status: "filled" }>;
  host: ProofHost;
  /** What of the firm's records wasn't read. */
  notRead: readonly string[];
}

export function BlankFills({ fill: { blanks, signing, skipped, more, unread }, host: { editor, why, onShow }, notRead }: BlankFillsProps) {
  const [first] = useState<readonly PlacedBlank[]>(() => (editor && !editor.isDestroyed ? placeBlanks(editor.state.doc, blanks) : []));
  /** Where each is now. Drawn from `states`, which changes only when one is filled, undone or gone: not on every key. */
  const placed = useRef(first);
  const [states, setStates] = useState(() => allStates(blanks, first));
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  /** What was picked, where there was more than one. */
  const [used, setUsed] = useState<ReadonlyMap<number, string>>(new Map());
  const root = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);

  const follow = useCallback(
    (now: readonly PlacedBlank[]) => {
      placed.current = now;
      const next = allStates(blanks, now);
      setStates((was) => (next.every((s, i) => s === was[i]) ? was : next));
    },
    [blanks],
  );
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const changed = ({ transaction }: { transaction: Transaction }) => follow(carryBlanks(transaction, placed.current));
    editor.on("transaction", changed);
    // It may have been edited since this was drawn, or while the page was put away.
    follow(placeBlanksAgain(editor.state.doc, blanks, placed.current));
    return () => void editor.off("transaction", changed);
  }, [editor, blanks, follow]);

  // The button pressed goes: the keyboard goes on to the next one, or to how many are done.
  const pressed = useRef<number | null>(null);
  useEffect(() => {
    if (pressed.current === null) return;
    const from = pressed.current;
    pressed.current = null;
    const buttons = [...(root.current?.querySelectorAll<HTMLButtonElement>("button[data-fill]:not(:disabled)") ?? [])];
    const onward = buttons.find((b) => Number(b.dataset.fill) > from) ?? buttons[0];
    (onward ?? status.current)?.focus({ preventScroll: !onward });
  }, [states, left]);

  const put = (values: ReadonlyMap<number, string>) => {
    if (!editor) return;
    pressed.current = Math.max(...values.keys());
    const before = placed.current;
    placed.current = withValues(before, values);
    if (putInBlanks(editor, placed.current, values)) return setUsed((was) => new Map([...was, ...values]));
    [placed.current, pressed.current] = [before, null];
  };
  const leave = (i: number) => {
    pressed.current = i;
    setLeft((was) => new Set([...was, i]));
  };
  const show = (i: number) => {
    const places = placed.current.filter((p) => p.blank === i);
    const at = places.find((p) => p.state === "open") ?? places.find((p) => p.state === "filled");
    if (at) onShow(at);
  };

  const all = blanks.map((b, i) => ({ b, i, state: states[i]! }));
  const ready = all.filter(({ b }) => plain(b));
  const pick = all.filter(({ b }) => b.values.length > 0 && !plain(b));
  const none = all.filter(({ b }) => !b.values.length);
  const waiting = ready.filter(({ i, state }) => state === "open" && !left.has(i));
  const done = states.filter((s) => s === "filled").length;

  /** What a blank is called: what it asks for, or the words it's among. */
  const called = ({ asks, places }: FilledBlank) => asks || `${places[0]!.before.slice(-24).trim()} ${places[0]!.shows.slice(0, 6)} ${places[0]!.after.slice(0, 16).trim()}`.trim();
  const source = (value: BlankValue) => (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {value.from ? <RecordLinks records={[value.from, ...value.also]} /> : <span className="text-xs text-muted">From your firm&apos;s details</span>}
      {value.look ? <span className="text-xs text-chip-warn-ink">{value.look}</span> : null}
    </span>
  );
  const row = ({ b, i, state }: (typeof all)[number]) => {
    const [open, name] = [state === "open", called(b)];
    const one = b.values.length === 1;
    const at = b.places[0]!;
    return (
      <li key={i} className="flex flex-col gap-1.5">
        <p className={clsx("font-medium [overflow-wrap:anywhere]", open && !left.has(i) ? "text-ink" : "text-muted")}>{name}</p>
        {b.asks ? (
          <p className="text-xs text-muted [overflow-wrap:anywhere]">
            {at.before.length > 32 ? "…" : ""}
            {at.before.slice(-32)}
            <span className="text-ink-2">{at.shows}</span>
            {at.after.slice(0, 24)}
            {at.after.length > 24 ? "…" : ""}
          </p>
        ) : null}
        {b.places.length > 1 ? <p className="text-xs text-muted">In {b.places.length} places.</p> : null}
        {b.values.length > 1 && open ? <p className="text-xs text-chip-warn-ink">{b.values.length === BLANK_VALUES_MAX ? "The records don't agree. Pick one, or check them for others." : "The records don't agree. Pick one."}</p> : null}
        {b.values.length ? (
          <ul aria-label={`For ${name}`} className="flex flex-col gap-2.5">
            {b.values.map((value) => (
              <li key={value.text} className="flex flex-col gap-1">
                <p className={clsx("[overflow-wrap:anywhere]", used.get(i) === value.text && state === "filled" ? "text-ok" : "text-ink")}>{value.text}</p>
                {source(value)}
                {!one && open ? (
                  <Button size="sm" className="self-start" data-fill={i} disabled={why !== null} aria-label={`Use this: ${value.text}, for ${name}`} onClick={() => put(new Map([[i, value.text]]))}>
                    Use this
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex min-h-7 flex-wrap items-center gap-1.5">
          {one && open ? (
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
          {state === "gone" ? null : (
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
        {section(unread ? "Not looked for" : "Nothing on file", none)}
      </div>
      {more ? <p className="text-ink-2">{more === 1 ? "One more blank wasn't" : `${more} more blanks weren't`} gone through. Fill these first, then ask again.</p> : null}
      <NotRead notRead={notRead} />
      <SignersNote signing={signing} skipped={skipped} />
    </div>
  );
}

/** What Smart fill leaves alone, and says it does. */
function SignersNote({ signing, skipped }: Pick<BlankFillsProps["fill"], "signing" | "skipped">) {
  return signing || skipped.length ? (
    <p className="text-xs text-muted">
      {signing ? `${signing === 1 ? "One blank is" : `${signing} blanks are`} left for whoever signs.` : ""}
      {skipped.length ? `${signing ? " " : ""}Blanks ${listed.format(skipped.map((s) => SKIPPED[s]))} aren't filled here.` : ""}
    </p>
  ) : null;
}

/** When there was nothing to fill. */
export function NoBlanks({ fill: { signing, skipped } }: { fill: Extract<DocFill, { status: "no_blanks" }> }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-ink-2">There&apos;s no blank to fill in this document. Spector looks for merge fields, words in brackets like [Hourly rate], and lines to write on.</p>
      <SignersNote signing={signing} skipped={skipped} />
    </div>
  );
}
