"use client";

import { askedFor, planSection, textEnd, type VariableValues } from "@spector/core/agreements";
import { Check } from "lucide-react";
import { useRef } from "react";
import { focusNext } from "../docs/focus-next";
import { goToSpot } from "../docs/go-to-passage";
import type { WriteControl } from "../docs/help-me-write";
import { targetsAt, type Spot } from "../docs/rewrite-selection";
import { useShell } from "../shell/shell-context";
import { Button } from "../ui";
import type { DraftHost } from "./check-text";
import { stillIn, type PlanKept, type PlanRow } from "./plan-rows";
import { docOf, posOf } from "./rearrange";

/*
 * What a lawyer asked for that the template of their new agreement lacks (AI in Agreements, part 6), in Spector's panel.
 * Each is written or changed when they press it, in the card for that (parts 1 and 2), read there, and put in the text by
 * them. A row is done once its words are in the text, and says so when they're gone from it again.
 */

export interface PlanHost extends Omit<DraftHost, "onShow"> {
  /** Brings the text to the front, and then shows a place in it. */
  toText: (show: () => void) => void;
  /** Opens the card that writes a clause. Null where Spector doesn't write them. */
  onWrite: WriteControl["open"] | null;
  /** Opens the card that changes words, for these places. Null where Spector doesn't reword. */
  onReword: ((asked: { request: string; spots: readonly Spot[] }) => void) | null;
  values: VariableValues;
}

const quoted = (words: readonly string[]) => words.map((w) => `“${w}”`).join(" ");

export function PlanDraft({ kept: { plan, opened, set, forget }, host }: { kept: PlanKept; host: PlanHost }) {
  const { editor, why, toText, onWrite, onReword, values } = host;
  const { notify } = useShell();
  const list = useRef<HTMLUListElement>(null);
  if (!plan) return null;
  const { rows, signing, template } = plan;
  const doc = editor && !editor.isDestroyed ? docOf(editor) : null;
  const left = rows.filter((r) => r.state === "open").length;

  /** After its section, or after the agreement's own last words. */
  const placeFor = (row: PlanRow): number => {
    const text = docOf(editor!);
    const to = (row.section === null ? null : planSection(text, row.section, values))?.to ?? textEnd(text);
    return Math.max(posOf(editor!.state.doc, to) - 1, 0);
  };
  const write = (row: PlanRow, at: number) => {
    if (!editor || !onWrite) return;
    toText(() => {
      onWrite({ request: askedFor(row), picks: [], at: placeFor(row) });
      opened(at);
    });
  };
  /** The words of its section in the text now. Null when it isn't there under that name. */
  const wordsOf = (row: PlanRow): Spot[] | null => {
    if (!editor || row.section === null) return null;
    const place = planSection(docOf(editor), row.section, values);
    if (!place) return null;
    const { doc: text } = editor.state;
    // Its heading stays: what's under it is what says otherwise.
    const from = row.section === "" ? place.from : place.from + 1;
    const spot = { from: posOf(text, Math.min(from, place.to)), to: posOf(text, place.to) };
    const spots = targetsAt(text, [spot]).map((t) => t.spot);
    return spots.length ? spots : null;
  };
  const GONE = "That section isn't in the agreement under that name now.";
  const show = (row: PlanRow) =>
    toText(() => {
      const spots = wordsOf(row);
      if (!spots) return notify(GONE);
      goToSpot(editor!, { from: spots[0]!.from, to: spots.at(-1)!.to });
    });
  const change = (row: PlanRow, at: number) =>
    toText(() => {
      const spots = wordsOf(row);
      if (!spots) return notify(GONE);
      onReword?.({ request: askedFor(row), spots });
      opened(at);
    });
  /** Leaves a row out or brings it back, with the keyboard on what's next in it. */
  const setRow = (at: number, state: PlanRow["state"]) => {
    set(at, state);
    focusNext(() => list.current?.querySelectorAll<HTMLElement>("li")[at]?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true }));
  };

  return (
    <section aria-label="What you asked for" className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-medium">What you asked for</h3>
        <span aria-live="polite" className="text-xs text-muted">
          {left ? `${left} to add or change` : "Nothing left to add"}
        </span>
      </div>
      {rows.length ? <p className="text-xs text-muted">{template ? `What ${template} doesn’t say as you asked. ` : ""}You read each before it goes in.</p> : null}
      {why && left ? <p className="text-xs text-muted">{why}</p> : null}
      <ul ref={list} className="flex flex-col divide-y divide-line empty:hidden">
        {rows.map((row, at) => {
          const says = quoted(row.words) || row.covers;
          const gone = row.state === "in" && doc !== null && !stillIn(doc, row);
          const act =
            row.kind === "change" ? onReword && (
              <Button size="sm" disabled={why !== null || !editor} aria-label={`Change it: ${row.name}`} onClick={() => change(row, at)}>
                Change it
              </Button>
            ) : onWrite ? (
              <Button size="sm" disabled={why !== null || !editor} aria-label={`Write it: ${row.name}`} onClick={() => write(row, at)}>
                Write it
              </Button>
            ) : null;
          return (
            <li key={at} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
              <p className="font-medium [overflow-wrap:anywhere]">{row.name}</p>
              {says && row.words[0] !== row.name ? <p className="text-ink-2 [overflow-wrap:anywhere]">{says}</p> : null}
              {row.state === "open" && row.kind === "change" ? (
                <p className="text-xs text-muted">
                  The template says otherwise{row.section ? ` under “${row.section}”` : ""}.
                </p>
              ) : null}
              {row.state === "open" && !row.words.length ? <p className="text-xs text-muted">Spector suggests it.</p> : null}
              {row.state === "in" ? (
                <p className="flex items-center gap-1.5 text-xs text-ink-2">
                  {gone ? null : <Check aria-hidden className="size-3.5 text-ok-mark" />}
                  {gone ? "It went in, and its words aren't in the text any more." : `${row.kind === "change" ? "Changed" : "Added"}${row.by === "library" ? ", word for word from the clause library" : ", in Spector's words"}`}
                </p>
              ) : null}
              {row.state === "left" ? <p className="text-xs text-muted">Left out</p> : null}
              <div className="flex flex-wrap gap-2 empty:hidden">
                {row.state === "open" || gone ? act : null}
                {row.state === "open" && row.kind === "change" ? (
                  <Button size="sm" variant="ghost" aria-label={`Show it: ${row.name}`} onClick={() => show(row)}>
                    Show it
                  </Button>
                ) : null}
                {row.state === "open" || gone ? (
                  <Button size="sm" variant="ghost" aria-label={`Leave out: ${row.name}`} onClick={() => setRow(at, "left")}>
                    Leave out
                  </Button>
                ) : null}
                {row.state === "left" ? (
                  <Button size="sm" variant="ghost" aria-label={`Bring back: ${row.name}`} onClick={() => setRow(at, "open")}>
                    Bring back
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {signing.length ? <p className="text-ink-2 [overflow-wrap:anywhere]">{quoted(signing)}: set who signs in Recipients, and where in Fields.</p> : null}
      {left ? null : (
        <div>
          <Button size="sm" onClick={forget}>
            Put this list away
          </Button>
        </div>
      )}
    </section>
  );
}
