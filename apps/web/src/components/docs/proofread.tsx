"use client";

import { PROOF_FIXES_MAX, type DocProof, type ProofLook, type ProofSkipped } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { clsx } from "clsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../ui";
import { blockAt, blockFrom, carryFixes, carryPlace, makeFixes, placeAgain, placeFixes, type PlacedFix, type ReadsAs } from "./proof-fixes";
import type { Spot } from "./rewrite-selection";

/*
 * What a proofread found (Slice 8, Task 43), in Spector's panel: each slip with the words around it, to fix or leave.
 * "Fix all" makes the plain ones together. One that could change the meaning, or is on what may be a name, is listed
 * apart and only made by itself. The list follows the text: undo a fix and it's there to make again.
 */

export const PROOFREAD = "Proofread this document";
export const PROOFREAD_REST = "Proofread the rest";
const LOOK: Record<ProofLook, string> = { meaning: "This could change what it says.", name: "This may be a name or a defined term." };
const SKIPPED: Record<ProofSkipped, string> = { quoted: "quoted passages", suggested: "words that are only suggested", footnotes: "footnotes", fees: "the fee table" };
const listed = new Intl.ListFormat("en-US", { type: "conjunction" });

/** What a proofread needs of the document it's of. */
export interface ProofHost {
  editor: Editor | null;
  /** Why nothing can be changed in it now; null when it can. */
  why: string | null;
  /** How what isn't text in it reads, when the page's own nodes don't say. */
  reads?: ReadsAs;
  /** Shows a place in the text. */
  onShow: (spot: Spot) => void;
}

export interface ProofedProps {
  proof: Extract<DocProof, { status: "checked" }>;
  host: ProofHost;
  /** Goes on from there. Null while something else is on its way. */
  onRest: ((from: number) => void) | null;
}

export function Proofed({ proof: { fixes, next, skipped }, host: { editor, why, reads, onShow }, onRest }: ProofedProps) {
  const [first] = useState<readonly PlacedFix[]>(() => (editor && !editor.isDestroyed ? placeFixes(editor.state.doc, fixes, reads) : fixes.map((fix) => ({ fix, from: 0, to: 0, state: "gone" as const, beside: "" }))));
  /** Where each is now. Drawn from `states`, which changes only when one is fixed, undone or gone: not on every key. */
  const placed = useRef(first);
  /** Where the rest of a long document starts, as it's edited. */
  const rest = useRef(next !== null && editor && !editor.isDestroyed ? blockAt(editor.state.doc, next) : null);
  const [states, setStates] = useState(() => first.map((p) => p.state));
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);

  const follow = useCallback((now: readonly PlacedFix[]) => {
    placed.current = now;
    setStates((was) => (now.every((p, i) => p.state === was[i]) ? was : now.map((p) => p.state)));
  }, []);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const changed = ({ transaction }: { transaction: Transaction }) => {
      // Lost (0), it stays the place it was read as.
      rest.current = rest.current && carryPlace(transaction, rest.current);
      follow(carryFixes(transaction, placed.current));
    };
    editor.on("transaction", changed);
    // It may have been edited since this was drawn, or while the page was put away.
    follow(placeAgain(editor.state.doc, placed.current, reads));
    return () => void editor.off("transaction", changed);
  }, [editor, follow, reads]);

  // The button pressed goes: the keyboard goes on to the next one, or to how many are done.
  const pressed = useRef<number | null>(null);
  useEffect(() => {
    if (pressed.current === null) return;
    const from = pressed.current;
    pressed.current = null;
    const buttons = [...(root.current?.querySelectorAll<HTMLButtonElement>("button[data-fix]:not(:disabled)") ?? [])];
    const onward = buttons.find((b) => Number(b.dataset.fix) > from) ?? buttons[0];
    (onward ?? status.current)?.focus({ preventScroll: !onward });
  }, [states, left]);

  const fix = (which: readonly number[], after = which.at(-1)!) => {
    if (!editor) return;
    pressed.current = after;
    if (!makeFixes(editor, which.map((i) => placed.current[i]!))) pressed.current = null;
  };
  const leave = (i: number) => {
    pressed.current = i;
    setLeft((was) => new Set([...was, i]));
  };

  const all = fixes.map((f, i) => ({ f, i, state: states[i]! }));
  const plain = all.filter(({ f }) => !f.look);
  const apart = all.filter(({ f }) => f.look);
  const waiting = plain.filter(({ i, state }) => state === "open" && !left.has(i)).map(({ i }) => i);
  const done = states.filter((s) => s === "fixed").length;
  const row = ({ f, i, state }: (typeof all)[number]) => {
    const open = state === "open";
    return (
      <li key={i} className="flex flex-col gap-1.5">
        <p className={clsx("[overflow-wrap:anywhere]", !open || left.has(i) ? "text-muted" : "text-ink")}>
          {f.before.length > 24 ? "…" : ""}
          {f.before.slice(-24)}
          <del className="bg-danger-soft text-danger line-through">{f.was}</del> <ins className="bg-ok-soft text-ok underline decoration-ok-mark">{f.now}</ins>
          {f.after.slice(0, 24)}
          {f.after.length > 24 ? "…" : ""}
        </p>
        {f.look && open ? <p className="text-xs text-chip-warn-ink">{LOOK[f.look]}</p> : null}
        <div className="flex min-h-7 flex-wrap items-center gap-1.5">
          {open ? (
            <Button size="sm" data-fix={i} disabled={why !== null} aria-label={`Fix “${f.was}”`} onClick={() => fix([i])}>
              Fix
            </Button>
          ) : null}
          {open && !left.has(i) ? (
            <Button size="sm" variant="ghost" aria-label={`Leave “${f.was}”`} onClick={() => leave(i)}>
              Leave
            </Button>
          ) : (
            <span className="text-xs text-muted">{open ? "Left as it is" : state === "fixed" ? "Fixed" : "These words have changed."}</span>
          )}
          {state === "gone" ? null : (
            <Button size="sm" variant="ghost" aria-label={`Show “${state === "fixed" ? f.now : f.was}” in the text`} onClick={() => onShow(placed.current[i]!)}>
              Show
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div ref={root} className="flex flex-col gap-4">
      <p ref={status} tabIndex={-1} className="text-ink-2 outline-none">
        {fixes.length ? `${fixes.length === 1 ? "One slip" : `${fixes.length} slips`} found.${done ? ` ${done} fixed.` : ""}` : "Spector found nothing to fix."}
        {next !== null ? " This is one part of a long document." : ""}
      </p>
      {why && fixes.length ? <p className="text-xs text-chip-warn-ink">{why}</p> : null}
      {waiting.length > 1 ? (
        <Button size="sm" variant="primary" className="self-start" disabled={why !== null} onClick={() => fix(waiting)}>
          Fix all {waiting.length}
        </Button>
      ) : null}
      {/* The line above says how many: a screen reader isn't read them all as they come. */}
      <div aria-live="off" className="flex flex-col gap-4 empty:hidden">
        {plain.length ? (
          <ul aria-label="Slips" className="flex flex-col gap-4">
            {plain.map(row)}
          </ul>
        ) : null}
        {apart.length ? (
          <section aria-label="Look at these first" className="flex flex-col gap-3 border-t border-line pt-3">
            <h3 className="text-xs font-semibold text-ink">Look at these first</h3>
            <ul className="flex flex-col gap-4">{apart.map(row)}</ul>
          </section>
        ) : null}
      </div>
      {fixes.length === PROOF_FIXES_MAX ? <p className="text-ink-2">There may be more. Proofread it again once these are done.</p> : null}
      {next !== null ? (
        <Button size="sm" className="self-start" disabled={!onRest} onClick={() => onRest?.(editor && !editor.isDestroyed && rest.current ? blockFrom(editor.state.doc, rest.current) : next)}>
          {PROOFREAD_REST}
        </Button>
      ) : null}
      <p className="text-xs text-muted">
        Figures, dates, citations, quoted words and the names on file are left as they are.
        {skipped.length ? ` Not checked: ${listed.format(skipped.map((s) => SKIPPED[s]))}.` : ""}
      </p>
    </div>
  );
}
