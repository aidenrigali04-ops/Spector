import type { DocPassage, DocPassageRun } from "@spector/core/docs";
import { quoteAppearsIn } from "../../guards";
import { writtenNumbers, type WrittenNumber } from "./numbers";

/** What's between quotation marks, defined terms and short phrases too, without the comma or period set inside them. */
export const quotesIn = (text: string): string[] =>
  [...text.matchAll(/["“]([^"”]+)["”]/g)].map((m) => m[1]!.trim().replace(/[\s,.;:]+$/, "")).filter(Boolean);

/** Before a unit, a number in words is the document's term. Elsewhere a small one is as often the answer's own count ("three ways to end it"). */
const MEASURED = /^[-‐‑\s]*(?:\(\d+\)\s*)?(?:(?:business|calendar|consecutive|successive|full|additional|further|more|contract|lease)[-\s]+)*(?:hours?|days?|weeks?|months?|years?|percent|per\s?cent|dollars?|cents?|%)(?!\p{L})/iu;
const measured = (n: WrittenNumber, text: string) => MEASURED.test(text.slice(n.end));
const isTerm = (n: WrittenNumber, text: string) => !n.words || n.value > 10 || measured(n, text);

/** "Section 4.2", "Sections 3 and 5", "§ 12(a)": the document's own numbering, not an amount. */
const REF = "\\d+(?:\\.\\d+)*(?:\\([a-z0-9]+\\))*";
const REFERENCE = new RegExp(`(?:\\b(?:sub)?(?:sections?|clauses?|paragraphs?|articles?|items?|parts?|exhibits?|schedules?|notes?|footnotes?)|§+|¶+)\\s*${REF}(?:(?:\\s*,\\s*(?:and\\s+|or\\s+)?|\\s+(?:and|or|to|through)\\s+|\\s*[-–]\\s*)${REF})*`, "gi");
const PLACE = /\d+(?:\.\d+)*/g;

const says = /\b(?:suggest|propos|redlin|tracked|would (?:be|become|change|add|raise|lower|replace))/i;
const flat = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** A passage's words and footnotes as they stand, or as they'd be with every suggestion in. */
const reads = (p: DocPassage, without: DocPassageRun["change"]) => [p.runs, ...p.notes].map((runs) => runs.filter((r) => r.change !== without).map((r) => r.text).join(""));

/**
 * What a point says that the passages it names don't, as it's written: numbers in figures or in words, places in the
 * document ("Section 9"), and quoted words. Words only suggested count when the point says they're suggested. `all`
 * is the whole document, for its numbering and its headings.
 */
export function notInPassages(point: string, passages: readonly DocPassage[], all: readonly DocPassage[] = passages): string[] {
  const readings = passages.flatMap((p) => [...reads(p, "added"), ...(says.test(point) ? reads(p, "removed") : [])]);
  const numbers = new Set(readings.flatMap((r) => writtenNumbers(r).map((n) => n.value)));
  const places = new Set([...all.flatMap((p) => (p.label ? [p.label] : [])), ...readings].flatMap((s) => s.match(PLACE) ?? []));
  const headings = new Set(all.filter((p) => p.kind === "heading").map((p) => flat(p.text)));

  const missing: string[] = [];
  // Its places first, blanked where they stood so that what follows still reads the same.
  const rest = point.replace(REFERENCE, (reference) => {
    missing.push(...(reference.match(new RegExp(REF, "g")) ?? []).filter((ref) => !places.has(ref.match(PLACE)![0])));
    return " ".repeat(reference.length);
  });
  missing.push(...writtenNumbers(rest).filter((n) => isTerm(n, rest) && !numbers.has(n.value)).map((n) => n.written));
  for (const quote of quotesIn(point)) {
    const parts = quote.split(/\s*(?:\.\.\.|…)\s*/).filter(Boolean);
    if (headings.has(flat(quote)) || parts.every((part) => readings.some((r) => quoteAppearsIn(r, part)))) continue;
    missing.push(`“${quote}”`);
  }
  return [...new Set(missing)];
}

/** The numbers and quoted words of `a` that `b` doesn't have, as they're written: what a rewrite lost, or the other way round added. */
export function notIn(a: string, b: string): string[] {
  const numbers = new Set(writtenNumbers(b).map((n) => n.value));
  const quoted = new Set(quotesIn(b));
  return [
    ...new Set([
      // "One" is as often a pronoun.
      ...writtenNumbers(a).filter((n) => (!n.words || n.value !== 1 || measured(n, a)) && !numbers.has(n.value)).map((n) => n.written),
      ...quotesIn(a).filter((q) => !quoted.has(q)).map((q) => `“${q}”`),
    ]),
  ];
}
