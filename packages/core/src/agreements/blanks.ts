import { asksToFill, blanksIn, type BlankPlace, type DocBlanks } from "../docs/blanks";
import type { DocJSON } from "../docs/build";
import { textBlocks } from "../docs/lines";
import { NEEDED } from "../docs/write";
import { FEE_TABLE, feeRowsOf, feeWords } from "./fee-table";
import { walk, type PMDoc, type PMNode } from "./markup";
import { readableBody, variableReads } from "./readable";
import { missingVariables, VARIABLES, variableInfo, variablesIn, type VariableValues } from "./variables";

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

/* ───────────────────────────── the blanks to fill ───────────────────────────── */

/** Where a fee table uses a variable, among the words of its row. */
function inFeeTables(doc: PMDoc, key: string, values: VariableValues, block: number): BlankPlace[] {
  const reads = (k: string) => variableReads({ type: "agreementVariable", attrs: { key: k } }, values);
  return [...walk(doc)].flatMap((n) =>
    n.type !== FEE_TABLE
      ? []
      : feeRowsOf(n).flatMap((row) =>
          [row.service, row.detail ?? ""].flatMap((text) => {
            const words = feeWords(text).map((w) => ("key" in w ? { key: w.key, says: reads(w.key) } : { key: null, says: w.text }));
            const said = (part: typeof words) => part.map((w) => w.says).join("");
            return words.flatMap((w, i) => (w.key === key ? [{ block, start: 0, size: 0, shows: w.says, before: said(words.slice(0, i)), after: said(words.slice(i + 1)), under: "Fee table" }] : []));
          }),
        ),
  );
}

/**
 * The blanks a draft has left to fill, for Spector to look up (AI in Agreements, part 5): its variables with no value, and
 * the blanks typed in its text, as Docs finds a document's. A signer's field is never one: they're only counted. A
 * variable that's only in a fee table, or in a quotation, comes after those in the text, with no place of its own in it.
 */
export function draftBlanks(doc: PMDoc, values: VariableValues, roles: Readonly<Record<string, string>> = {}): DocBlanks {
  const content = readableBody(doc, values, roles) as DocJSON;
  const { blanks, ...rest } = blanksIn(content);
  const inText = new Set(blanks.map((b) => b.key));
  const block = textBlocks(content).length;
  const others = missingVariables(doc, values).filter((key) => !inText.has(key));
  return {
    ...rest,
    blanks: [
      // A value has to read right in a fee table's row too.
      ...blanks.map((b) => (b.key ? { ...b, places: [...b.places, ...inFeeTables(doc, b.key, values, block)] } : b)),
      ...others.map((key) => {
        const places = inFeeTables(doc, key, values, block);
        const shows = variableReads({ type: "agreementVariable", attrs: { key } }, values);
        return { asks: variableInfo(key).label, key, places: places.length ? places : [{ block, start: 0, size: 0, shows, before: "", after: "" }] };
      }),
    ],
  };
}

const FILLS_IT = /^(?:(?:can|could|would) you |please |spector,? )*(?:fill|complete) (?:(?:it|this|the (?:draft|agreement|contract|letter)) (?:in|out)|(?:in|out) (?:it|this|the (?:draft|agreement|contract|letter)|(?:the |its |any |all )*(?:empty |missing |open )*(?:variables?|values?|details?)|what(?:'|’)?s (?:missing|empty|left)))(?: (?:for me|from (?:the |our )?(?:records?|files?|matter|client)))?$/i;
/** Whether what's asked is to fill the draft in, and nothing more. */
export const asksToFillIn = (request: string): boolean => asksToFill(request) || FILLS_IT.test(request.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, ""));
