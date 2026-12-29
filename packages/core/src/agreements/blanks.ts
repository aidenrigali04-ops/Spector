import { NEEDED } from "../docs/write";
import type { PMDoc, PMNode } from "./markup";
import { VARIABLES, variableInfo, variablesIn } from "./variables";

/*
 * Blanks left as words in an agreement's text: nobody is sent one to sign. There are Spector's own ("[NEEDED: the
 * closing date]"), and what it reads in place of something with no words of its own (readable.ts), typed out where the
 * thing itself should be: an empty variable's name ("[Client name]") and a signer's field ("[Initials, for Jordan Pike
 * to fill in]"). Only just as they read there: any other brackets are the agreement's, "[sic]" or "[Exhibit A]", or a
 * form's, "On [date], ...".
 */

export interface Blank {
  /** What it asks for, to say what's missing. */
  asks: string;
  from: number;
  to: number;
}

const FIELD = /\[([^[\]]+), for ([^[\]]+) to fill in\]/gu;
const KNOWN = VARIABLES.map((v) => v.label);
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What the variables of this agreement are called, and every other Spector knows. */
export const variableNames = (doc: PMDoc): string[] => [...new Set([...KNOWN, ...variablesIn(doc).map((key) => variableInfo(key).label)])];

/** The blanks in a line of text, in order. `names` is what an empty variable can read as. */
export function blanksInLine(line: string, names: readonly string[] = KNOWN): Blank[] {
  const variable = new RegExp(`\\[(${names.map(escaped).join("|")})\\]`, "gu");
  const found = (all: Iterable<RegExpMatchArray>, asks: (m: RegExpMatchArray) => string): Blank[] => [...all].map((m) => ({ asks: asks(m), from: m.index!, to: m.index! + m[0].length }));
  return [
    ...found(line.matchAll(NEEDED), (m) => m[1]!.trim()),
    ...found(line.matchAll(variable), (m) => m[1]!),
    ...found(line.matchAll(FIELD), (m) => `${m[1]!.trim()} from ${m[2]!.trim()}`),
  ]
    .filter((b) => b.asks)
    .toSorted((a, b) => a.from - b.from);
}

/** What each blank left in the text still asks for, once each, in order. */
export function blanksLeft(doc: PMDoc): string[] {
  const names = variableNames(doc);
  const lines = (n: PMNode): string[] => ((n.content ?? []).some((c) => c.type === "text") ? [n.content!.map((c) => c.text ?? " ").join("")] : (n.content ?? []).flatMap(lines));
  return [...new Set(doc.content.flatMap(lines).flatMap((line) => blanksInLine(line, names).map((b) => b.asks)))];
}
