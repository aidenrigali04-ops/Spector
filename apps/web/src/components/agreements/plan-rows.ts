"use client";

import { walk, type AgreementPlan, type PlanPart, type PMDoc } from "@spector/core/agreements";
import type { DocWriting, RewrittenPiece } from "@spector/core/docs";
import { useCallback, useMemo, useRef } from "react";
import { usePersistentState } from "@/lib/use-persistent-state";

/*
 * What a lawyer asked for that the template of a new agreement lacks (AI in Agreements, part 6), kept beside the draft
 * until it's in or left out, so a reload or a closed panel loses none of it. It's kept for this tab, with everything else
 * the tab lets go of on signing out (lib/use-persistent-state.ts forgetTab). What was asked for is the lawyer's words; the
 * agreement itself has only what they put in it.
 */

export interface PlanRow extends Omit<PlanPart, "kind"> {
  kind: "add" | "change";
  state: "open" | "in" | "left";
  /** Words of what went in for it, to tell whether they're still in the text. */
  put: string;
  /** Whose words went in: the clause library's, word for word, or Spector's, which the lawyer read first. */
  by: "library" | "spector" | null;
}

export interface KeptPlan {
  /** The template the draft was made from, by name. */
  template: string | null;
  rows: PlanRow[];
  /** What they said of who signs. */
  signing: string[];
}

const NAME = 60;
const short = (words: string) => (words.length > NAME ? `${words.slice(0, NAME).trimEnd()}…` : words);

/** What's still to do once the template is in; null when it says all that was asked for. */
export function planToKeep({ template, parts, unplaced, signing }: AgreementPlan): KeptPlan | null {
  const rows: PlanRow[] = [
    ...parts.flatMap(({ kind, ...part }): PlanRow[] => (kind === "there" ? [] : [{ ...part, kind, state: "open", put: "", by: null }])),
    ...unplaced.map((words): PlanRow => ({ kind: "add", name: short(words), words: [words], covers: "", section: null, state: "open", put: "", by: null })),
  ];
  return rows.length || signing.length ? { template: template?.name ?? null, rows, signing } : null;
}

const keyOf = (agreementId: string) => `spector:agreements:plan:${agreementId}`;

export function keepPlan(agreementId: string, plan: KeptPlan): void {
  try {
    window.sessionStorage.setItem(keyOf(agreementId), JSON.stringify(plan));
  } catch {
    // Storage is blocked: the draft opens without its list, and says nothing that isn't so.
  }
}

function planFrom(kept: string): KeptPlan | null {
  try {
    const plan = JSON.parse(kept || "null") as KeptPlan | null;
    return plan && Array.isArray(plan.rows) && Array.isArray(plan.signing) ? plan : null;
  } catch {
    return null;
  }
}

/** The plan kept for a draft, and what's done to its rows. */
export interface PlanKept {
  plan: KeptPlan | null;
  /** A card was opened for this row, or, with null, for something else. What goes in from it is the row's. */
  opened: (row: number | null) => void;
  /** What a card put in the text, by its words: a reworded place is only a changed row's. */
  wentIn: (how: "library" | "written" | "reworded", words: string) => void;
  set: (row: number, state: PlanRow["state"]) => void;
  forget: () => void;
}

export function useKeptPlan(agreementId: string): PlanKept {
  const [kept, setKept] = usePersistentState(keyOf(agreementId), "", { session: true });
  const plan = useMemo(() => planFrom(kept), [kept]);
  const open = useRef<number | null>(null);
  const change = useCallback((at: number, to: Partial<PlanRow>) => plan && setKept(JSON.stringify({ ...plan, rows: plan.rows.map((r, i) => (i === at ? { ...r, ...to } : r)) })), [plan, setKept]);
  return {
    plan,
    opened: (row) => {
      open.current = row;
    },
    wentIn: (how, put) => {
      const row = open.current;
      if (row === null || (how === "reworded" && plan?.rows[row]?.kind !== "change")) return;
      open.current = null;
      change(row, { state: "in", put, by: how === "library" ? how : "spector" });
    },
    set: (row, state) => change(row, { state, put: "", by: null }),
    forget: () => setKept(""),
  };
}

/* ───────────────────────────── whether it's still in the text ───────────────────────────── */

const PUT = 60;
/** The longest stretch that reads the same in the text: not a value's name in brackets, nor a mark for something kept. */
const stretch = (text: string): string =>
  text
    .split(/\[[^\]]*\]|[^\p{L}\p{N}\p{P}\p{S}\s]/u)
    .map((s) => s.trim())
    .reduce((best, s) => (s.length > best.length ? s : best), "")
    .slice(0, PUT)
    .trim();

/** Words of a clause that went in: its heading's, or how it starts. */
export function wordsOfWriting({ kept, blocks }: Extract<DocWriting, { status: "written" }>): string {
  const lines = kept ? linesOf(kept.content as PMDoc) : blocks.map((b) => b.text);
  return lines.map(stretch).find(Boolean) ?? "";
}

/** Words a reword put in that weren't there; none when it only took some out. */
export const wordsOfReword = (pieces: readonly RewrittenPiece[]): string =>
  pieces
    .filter((p) => p.after !== p.before)
    .flatMap((p) => p.after.split(/(?<=[.;:!?])\s+/).filter((s) => !p.before.includes(s)))
    .map(stretch)
    .find(Boolean) ?? "";

const linesOf = (doc: PMDoc): string[] => [...walk(doc)].flatMap((n) => (n.type === "paragraph" || n.type === "heading" ? [(n.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : "[]")).join("")] : []));

/** Whether what went in for a row is still in the draft. */
export const stillIn = (doc: PMDoc, { put }: Pick<PlanRow, "put">): boolean => put === "" || linesOf(doc).some((line) => line.includes(put));
