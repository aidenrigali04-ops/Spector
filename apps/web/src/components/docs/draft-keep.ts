import type { RecordLink } from "@spector/core";
import type { DraftOutline, DraftSection } from "@spector/core/docs";
import type { Brought } from "../ai/bring-in";

/*
 * A draft on its way (Slice 8, Task 40), kept for this tab: what was asked for, the outline as the person has it, and
 * how far the writing got, so a reload or a closed panel loses none of it. It's let go of once the draft is finished,
 * and with everything else the tab keeps on signing out (lib/use-persistent-state.ts forgetTab).
 */

/** A section of the outline on screen: `key` tells it from the others as they move. */
export interface DraftRow extends DraftSection {
  key: number;
  /** They'd rather have Spector write it than use its clause. */
  written?: boolean;
}

export interface KeptDraft {
  stage: "ask" | "plan" | "write" | "done";
  /** Tells this draft's paragraphs in the document from another's. */
  id: string;
  request: string;
  picks: readonly Brought[];
  /** What they told Spector once it said what's missing. */
  known: string;
  plan: {
    title: string;
    numbered: boolean;
    rows: DraftRow[];
    missing: readonly string[];
    records: readonly RecordLink[];
    /** The template they could start from instead. */
    template?: { id: string; name: string };
    /** The changes asked for already, the latest last. */
    changes: readonly string[];
  } | null;
  /** The section to write next. */
  next: number;
  /** Sections they left out when one couldn't be written. */
  skipped: readonly number[];
  /** What it left blank. */
  needed: readonly string[];
  /** The template the document was started from, by name, when it was. */
  from: string | null;
  /** What of the firm's records it went without. */
  notRead: readonly string[];
}

export const NEW_DRAFT: KeptDraft = { stage: "ask", id: "", request: "", picks: [], known: "", plan: null, next: 0, skipped: [], needed: [], from: null, notRead: [] };

const keyOf = (docId: string) => `spector:docs:draft:${docId}`;

export function keepDraft(docId: string, draft: KeptDraft): void {
  try {
    window.sessionStorage.setItem(keyOf(docId), JSON.stringify(draft));
  } catch {
    // Not kept past a reload; the panel still has it.
  }
}

export function forgetDraft(docId: string): void {
  try {
    window.sessionStorage.removeItem(keyOf(docId));
  } catch {
    // Nothing was kept there.
  }
}

/** The draft kept for this document in this tab, or null. */
export function keptDraft(docId: string): KeptDraft | null {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(keyOf(docId)) ?? "null") as Partial<KeptDraft> | null;
    return kept && typeof kept === "object" ? { ...NEW_DRAFT, ...kept } : null;
  } catch {
    return null;
  }
}

/** The outline as it's sent and written: a section with neither a name nor a line on what it says isn't one. */
export function outlineOf(plan: NonNullable<KeptDraft["plan"]>): DraftOutline {
  return {
    title: plan.title.trim(),
    numbered: plan.numbered,
    sections: plan.rows.flatMap(({ name, covers, titled, clause, written }) => {
      const called = name.trim() || covers.trim().split(/\s+/).slice(0, 6).join(" ").slice(0, 60);
      return called ? [{ name: called, covers: covers.trim(), titled: titled && Boolean(name.trim()), ...(clause && !written ? { clause } : {}) }] : [];
    }),
  };
}
