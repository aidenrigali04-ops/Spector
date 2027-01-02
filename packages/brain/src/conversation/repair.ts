import type { CitationView, QuotedPassage } from "@spector/core";
import type { CheckEvent } from "./check-answer";
import type { FoundCases } from "./contracts";

/**
 * The challenge a finished legal answer meets before the member is given it as final: what a partner would send back.
 * Found in code, from the citation checks and from what the search read, never from a model's opinion of its own work.
 */
export interface Problem {
  /** What is wrong and what to do, for the rewrite. Our words, with names from the record. */
  say: string;
  /** How much it matters: a rewrite is kept only when its total is lower. */
  weight: number;
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const SAYS_OVERRULED = /\b(?:overrul|abrogat|supersed|no longer good law|no longer stands)/i;

/** Every place the text cites the case, by any of its citations however spaced; "5 U.S. 137" is not in "505 U.S. 1379". */
function citedAt(text: string, c: FoundCases["cases"][number]): number[] {
  return [c.citation, ...(c.citations ?? [])].filter((x) => key(x)).flatMap((x) => {
    const spaced = x.match(/\d+|[a-z]/gi)!.join("[^a-z0-9]*");
    return [...text.matchAll(new RegExp(`(?<!\\d)${spaced}(?!\\d)`, "gi"))].map((m) => m.index);
  });
}
const cites = (text: string, c: FoundCases["cases"][number]): boolean => citedAt(text, c).length > 0;

/** Each checked citation with the words that name it: one in the text, or a source of an answer in the fixed order. */
const citationsIn = (checks: readonly CheckEvent[]): { text: string; citation: CitationView }[] =>
  checks.flatMap((e) => (e.type === "mention" ? [{ text: e.text, citation: e.citation }] : e.type === "source" && e.citation ? [{ text: e.citation.rawText, citation: e.citation }] : []));

const failed = (v: CitationView, kind: "existence" | "metadata" | "quote_fidelity" | "proposition_support") => v.checks[kind]?.outcome === "fail";

export function problemsIn(text: string, quotes: readonly QuotedPassage[], checks: readonly CheckEvent[], found: FoundCases): Problem[] {
  const out: Problem[] = [];
  const seen = new Set<string>();
  const add = (id: string, say: string, weight: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ say, weight });
  };
  for (const e of citationsIn(checks)) {
    const v = e.citation;
    if (failed(v, "existence")) add(`x:${key(e.text)}`, `The case "${e.text}" could not be found at that citation. Take it out, and rest the point on a found case or say the authority still has to be found.`, 10);
    else if (failed(v, "metadata")) add(`m:${key(e.text)}`, `The citation "${e.text}" does not match the case's record (${v.checks.metadata?.reason ?? "its name, court or year differs"}). Correct it from <found_cases>, or take it out.`, 6);
    if (failed(v, "proposition_support")) add(`s:${key(e.text)}`, `"${e.text}" was read and does not support what the answer cites it for${v.proposition ? ` ("${v.proposition}")` : ""}. Say what it does hold, or take it off that point.`, 8);
    if (failed(v, "quote_fidelity")) add(`q:${key(e.text)}`, `The words quoted from "${e.text}" are not in the opinion. Quote it exactly as given in <found_cases>, or say it without quotation marks.`, 6);
  }
  // A quote from the member's records that doesn't carry its point.
  for (const e of checks) if (e.type === "source" && !e.citation && e.support?.outcome === "fail") add(`r:${e.item}:${e.index}`, `The record quoted for ${e.item === "why" ? "reason" : "missing item"} ${e.index + 1} does not support what it is given for. Say what the record does show, or quote the words that carry the point.`, 8);
  for (const q of quotes) if (!q.found) add(`u:${key(q.text)}`, `The quotation "${q.text}" was not found in anything read for this answer. Say it without quotation marks, or quote a passage exactly.`, 4);
  for (const c of found.cases) {
    if (!c.overruled || !cites(text, c)) continue;
    // Said beside the case, not anywhere in the answer.
    if (!citedAt(text, c).some((at) => SAYS_OVERRULED.test(text.slice(Math.max(0, at - 250), at + 400)))) add(`o:${key(c.citation)}`, `${c.name}, ${c.citation} was ${c.standing}. Never rest a point on it: say it was overruled, or leave it out.`, 10);
  }
  // Contrary authority the search read and the answer leaves out: a lawyer has to meet it, and may have to disclose it.
  const against = found.cases.filter((c) => c.bearing === "cuts_against" && !c.overruled);
  if (against.length > 0 && !against.some((c) => cites(text, c))) {
    const c = against[0]!;
    add("against", `The answer leaves out authority that cuts the other way: ${c.name}, ${c.citation} (${c.holding}). Give it, say how much weight it carries, and how it is met or distinguished.`, 5);
  }
  return out;
}

export const totalOf = (problems: readonly Problem[]): number => problems.reduce((n, p) => n + p.weight, 0);

/** An answer as the challenge sees it. */
export interface Checked {
  text: string;
  quotes: readonly QuotedPassage[];
  checks: readonly CheckEvent[];
}

/** Citations nobody could look up: every one of them, when the text's citations could not even be found. */
const unlooked = (checks: readonly CheckEvent[]): number =>
  checks.some((e) => e.type === "text_unchecked") ? Infinity : citationsIn(checks).filter((e) => !["pass", "fail"].includes(e.citation.checks.existence?.outcome ?? "")).length;

/** The least of the draft's words a rewrite may keep: it puts problems right, it doesn't cut them out with the rest. */
const KEPT_WORDS = 0.6;
/** A draft this short has no paragraph to lose. */
const SHORT_WORDS = 80;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/**
 * Whether a rewrite takes the draft's place: less wrong, looked up at least as far (a check that did not run finds
 * nothing wrong), and still holding what the draft had right, its sound found cases and most of its words.
 */
export function isBetter(rewrite: Checked, draft: Checked, found: FoundCases): boolean {
  if (totalOf(problemsIn(rewrite.text, rewrite.quotes, rewrite.checks, found)) >= totalOf(problemsIn(draft.text, draft.quotes, draft.checks, found))) return false;
  if (unlooked(rewrite.checks) === Infinity || unlooked(rewrite.checks) > unlooked(draft.checks)) return false;
  if (words(draft.text) > SHORT_WORDS && words(rewrite.text) < KEPT_WORDS * words(draft.text)) return false;
  const faulted = citationsIn(draft.checks).flatMap((e) => (Object.values(e.citation.checks).some((c) => c?.outcome === "fail") ? [e.text] : []));
  return found.cases.filter((c) => !c.overruled && c.bearing !== "off_point" && cites(draft.text, c) && !faulted.some((t) => cites(t, c))).every((c) => cites(rewrite.text, c));
}
