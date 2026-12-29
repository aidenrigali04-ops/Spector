import type { AiRecord } from "@spector/core";
import { BLANK_VALUE_CHARS, BLANK_VALUES_MAX, RECORD_VALUES, type BlankValue, type RecordValue } from "@spector/core/docs";
import { z } from "zod";
import { escapeAttr, escapeText } from "../citecheck/prompts/escape";
import { sameValue, wholesIn } from "./docs/same-value";
import { recordLink } from "./records";
import { says } from "./words";

/**
 * Filling in the blanks of a document from the firm's records, for any product that has blanks (Docs, Agreements;
 * docs/phases/ai-slices.md): the blanks as a prompt lists them, how they're to be answered, the shape that comes back,
 * and what is kept of it. The model says which record answers which blank and copies the words there; the value is
 * those words as code finds them in the record. Records that don't agree are all given, for the person to pick. What's
 * for somebody to sign never gets here (@spector/core, `blanksIn`).
 */

export const BLANK_TAGS = ["blanks", "blank", "at", "here"] as const;

/** One blank as a prompt has it: what it asks for, if it says, with each place it's in and the words around it there. */
export interface AskedBlank {
  asks: string;
  /** `under` is the heading a place is under, and `row` what its row and column are in a table. */
  places: readonly { before: string; after: string; under?: string; row?: string }[];
}

/** The blanks, each by the number it's answered with, the first by `first`. */
export const blanksBlock = (blanks: readonly AskedBlank[], tags: readonly string[], first = 1): string =>
  [
    "<blanks>",
    ...blanks.map(({ asks, places }, i) => {
      const at = places.map(({ before, after, under, row }) => {
        const where = [under && ` under="${escapeAttr(under)}"`, row && ` row="${escapeAttr(row)}"`].filter(Boolean).join("");
        return `<at${where}>${escapeText(before, tags)}<here/>${escapeText(after, tags)}</at>`;
      });
      return `<blank n="${first + i}"${asks ? ` asks="${escapeAttr(asks)}"` : ""}>${at.join("\n")}</blank>`;
    }),
    "</blanks>",
  ].join("\n");

/** `read` is what has the blanks ("document"). */
export const howToFillBlanks = (read: string) => `- Each <blank> is a place in the ${read} still to be filled. asks says what it asks for, where the ${read} says. Each <at> inside it is a place it is in: the words around it, with <here/> where the value goes, under the heading it is under, and row for what its row and column are called in a table. A blank with no asks is only known by those.
- One value goes in every place of a blank. When its places are about different things, or different parties, leave the blank out.
- For each blank a record answers, give the blank's n in blank, the record's n in record, and in says the value copied exactly from that record: the value itself, whole and with nothing else ("$5,000.00", "June 5, 2027", "Bellhaven Marine Supply Inc.", "88 Harbor Street, Portland, ME 04101").
- kind is amount for money, a percentage, a quantity or a length of time; date for a calendar day; time for a time of day; name for a person, a company, a court or a matter's number; text for anything else (an address, a purpose, a description).
- The record must be about the very thing the blank asks for: the same payment, the same person in the same role, the same event. A retainer is not a deposit, an offer is not what was agreed, and what one agreement says of its own terms is not what another's are. When you are not sure, leave the blank out: an empty blank is seen, and a wrong one may not be.
- When two records give the blank two different values, give both, the one that settles it first. Do not choose for the reader. When two records give the same value, give both.
- Never work out, add up, shorten or reword a value, and never give one that no record has. Leave out a blank nothing answers.
- A signature, initials, or the day somebody signs is never yours to give.`;

export const RawFills = z.object({ fills: z.array(z.object({ blank: z.number(), record: z.number(), says: z.string(), kind: z.enum([...RECORD_VALUES, "text"]) })) });
export type RawFills = z.infer<typeof RawFills>;

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** A day as a document writes it: the calendar's "Fri, Jan 8, 2027" is January 8, 2027. Any other date is left as it is. */
const written = (date: string) => {
  const m = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,? )?([a-z]{3,9})\.? (\d{1,2}), (\d{4})$/i.exec(date);
  const month = m && MONTHS.find((name) => name.toLowerCase().startsWith(m[1]!.toLowerCase().replace(/^sept$/, "sep")));
  return month ? `${month} ${m[2]}, ${m[3]}` : date;
};
/** Nothing but a figure. */
const FIGURE = /^[$€£]?\s?\d[\d,.]*\s?[%KMB]?$/i;

/** What goes on after words that stop short of a company's name: "Marine Supply Inc." after "Bellhaven". */
const NAME_GOES_ON = /^(?:\s+\p{Lu}[\p{L}&.'’-]*){0,4},?\s+(?:Inc|Incorporated|Corp|Corporation|Co|Company|Ltd|Limited|L\.?L\.?C|L\.?L\.?P|L\.?P|P\.?C|PLLC)(?!\p{L})/u;

/** The words as the record has them, their capitals and quotation marks too, and not a part of a figure, a day or a name. */
function asWritten(text: string, words: string): string | null {
  if (!text.includes(words) || !says(text, words)) return null;
  const goesOn = (["amount", "date"] as const).some((kind) => /\d/.test(words) && !wholesIn(text, words, kind).includes(words));
  const at = text.indexOf(words);
  return goesOn || (text.indexOf(words, at + 1) < 0 && NAME_GOES_ON.test(text.slice(at + words.length))) ? null : words;
}

/**
 * The value the words copied are, whole. Where the record has them in two values ("$5,000.00 per month" and a deposit of
 * "$5,000.00"), it's the one that is those words and no more; when neither is, code can't tell which was meant.
 */
function valueIn(text: string, words: string, kind: RecordValue): string | null {
  const wholes = [...new Set(wholesIn(text, words, kind).map((w) => w.trim()))];
  return wholes.length === 1 ? wholes[0]! : (wholes.find((w) => w === words) ?? null);
}

/**
 * What holds up of what came back, for each blank in turn: words that are in the record named, and one value for those
 * that say the same. `first` is the first blank's number, `records` are numbered from `from`.
 */
export function valuesFor(raw: RawFills, count: number, records: readonly AiRecord[], { first = 1, from }: { first?: number; from: number }): BlankValue[][] {
  const out = Array.from({ length: count }, (): (BlankValue & { kind: RawFills["fills"][number]["kind"] })[] => []);
  for (const { blank, record: n, says: given, kind: called } of raw.fills) {
    const [values, record] = [out[blank - first], records[n - from]];
    const words = flat(given);
    // A figure is one whatever it was called: "$5,000" isn't all of "$5,000.00".
    const kind = called !== "text" ? called : FIGURE.test(words) ? "amount" : written(words) !== words ? "date" : "text";
    if (!values || !record || !words) continue;
    // The title and whose it is are the record's own words too: a client's name, a matter's.
    const found = [record.text, record.title, record.of].map(flat).map((t) => (kind === "text" ? asWritten(t, words) : valueIn(t, words, kind))).find((t) => t !== null);
    if (!found || found.length > BLANK_VALUE_CHARS) continue;
    const text = kind === "date" ? written(found) : found;
    const link = recordLink(record);
    const same = values.find((v) => v.text === text || (kind !== "text" && v.kind === kind && sameValue(kind, v.text, text) === true));
    if (same) {
      // One that's settled is the one to go by.
      if (same.look && !record.mark) [same.text, same.from, same.also, same.look] = [text, link, [...(same.from ? [same.from] : []), ...same.also], undefined];
      else if (![same.from, ...same.also].some((l) => l?.href === link.href && l.title === link.title)) same.also.push(link);
    } else if (values.length < BLANK_VALUES_MAX) values.push({ text, from: link, also: [], ...(record.mark ? { look: record.mark } : {}), kind });
  }
  return out.map((values) => values.map(({ kind: _, look, ...v }) => ({ ...v, ...(look ? { look } : {}) })));
}
