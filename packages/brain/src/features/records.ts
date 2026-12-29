import type { AiRecord, RecordLink } from "@spector/core";
import type { DocPassage } from "@spector/core/docs";
import { escapeAttr, escapeText } from "../citecheck/prompts/escape";

/**
 * The firm's records in a feature's prompt (docs/phases/ai-slices.md): what `firmRecords` read on the server as the
 * person asking, numbered on from the passages of what they have open, so that a point rests on either and `reading()`
 * checks both the same way.
 */

export const RECORD_TAGS = ["records", "record"] as const;

/** What the model is told of them. `read` is what the person has open ("document"). */
export const theRecords = (read: string) => `- <records today="...">, where there is one, holds what the firm's own files say about the client and the matter this ${read} is filed to, and about clients and matters the question names. Each <record n="..." kind="..." title="..." of="..."> is one: n is its number, used like a passage's; title is what it is called; of is the client or matter it belongs to. today is today's date: a date before it is past.
- Records are not the ${read}. Never say the ${read} says what only a record says. Name the record a point rests on by its title or by what it is ("The engagement letter sets ...", "Invoice 0145 is due ...").
- A record of one matter or client says nothing about another.`;

/** The number the first record has: the one after the last passage's. */
export const firstRecord = (passages: readonly DocPassage[]) => (passages.at(-1)?.index ?? -1) + 1;

/** `tags` are all those the feature's prompt uses, these two included: none of them can be written inside a record. */
export function recordsBlock(records: readonly AiRecord[], first: number, today: string, tags: readonly string[]): string {
  const text = (s: string) => escapeText(s, tags);
  return [
    `<records today="${escapeAttr(today)}">`,
    ...records.map((r, i) => `<record n="${first + i}" kind="${r.kind}" title="${escapeAttr(r.title)}" of="${escapeAttr(r.of)}">${text(r.text)}</record>`),
    "</records>",
  ].join("\n");
}

/** The records as passages, for the checks: what they're called and whose they are is theirs to quote too. */
export const recordPassages = (records: readonly AiRecord[], first: number): DocPassage[] =>
  records.map((r, i) => ({ index: first + i, kind: "text", label: null, text: r.title, runs: [{ text: [r.title, r.of, r.text].join("\n") }], notes: [] }));

export const recordLink = ({ kind, title, of, href, mark }: AiRecord): RecordLink => ({ kind, title, of, href, ...(mark ? { mark } : {}) });
