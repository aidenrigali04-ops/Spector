import { feeRowsOf, FEE_TABLE } from "./fee-table";
import { fieldReads, variableReads } from "./readable";
import { walk, type PMDoc } from "./markup";
import type { VariableValues } from "./variables";

/*
 * What Spector is shown in place of something that has no words of its own (readable.ts): an empty variable's name in
 * brackets, and what a signer's field is. Where it writes new text from those words, they come back as words. Here is
 * what each stood for, so a variable goes in as itself, or as a blank, and a field never goes in at all.
 */

export interface StandIns {
  /** Each variable once, by what it reads as: its value, or its name in brackets while it's empty. */
  variables: { key: string; reads: string; empty: boolean }[];
  /** Each signer's field, by what it reads as, and what to call it ("Initials for Jordan Pike"). */
  fields: { reads: string; name: string }[];
  /** It has a fee table. */
  fees: boolean;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function standInsOf(doc: PMDoc, values: VariableValues, roles: Readonly<Record<string, string>> = {}): StandIns {
  const variables = new Map<string, StandIns["variables"][number]>();
  const fields: StandIns["fields"] = [];
  let fees = false;
  for (const n of walk(doc)) {
    if (n.type === "agreementVariable") {
      const key = String(n.attrs?.key ?? "");
      variables.set(key, { key, reads: oneLine(variableReads(n, values)), empty: !values[key]?.trim() });
    } else if (n.type === "agreementField") {
      const reads = oneLine(fieldReads(n, roles));
      fields.push({ reads, name: reads.slice(1).replace(/, for (.*) to fill in\]$/, " for $1") });
    } else if (n.type === FEE_TABLE) fees ||= feeRowsOf(n).length > 0;
  }
  return { variables: [...variables.values()], fields, fees };
}

const quoted = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s+");
/** These words as they stand by themselves: not "$450" in "$450,000" or "$450.50", nor "Ann" in "Annual". */
const alone = (s: string) => `${/^[\p{L}\p{N}]/u.test(s) ? "(?<![\\p{L}\\p{N}])" : ""}${quoted(s)}${/[\p{L}\p{N}]$/u.test(s) ? "(?![\\p{L}\\p{N}]|[.,]\\d)" : ""}`;
/** Any of these, the longest first; null when there are none. */
const anyOf = (all: readonly string[], as: (s: string) => string, flags: string) =>
  all.length ? new RegExp([...new Set(all)].toSorted((a, b) => b.length - a.length).map(as).join("|"), flags) : null;

/** An empty variable as a marked blank, which stops a send as the variable does. */
export const asBlank = (reads: string): string => `[NEEDED: ${reads.slice(1, -1)}]`;

/**
 * New words without any field's stand-in, and with each empty variable's as `empty` has it: as it was shown, unless
 * said otherwise. Only the exact words Spector was shown count, whatever their capitals: other brackets are the text's own.
 */
export function withoutStandIns(words: string, stands: readonly StandIns[], empty: (reads: string) => string = (reads) => reads): string {
  const fields = anyOf(stands.flatMap((s) => s.fields.map((f) => f.reads)), (s) => `\\s*${quoted(s)}`, "giu");
  const names = stands.flatMap((s) => s.variables.filter((v) => v.empty).map((v) => v.reads));
  const shown = new Map(names.map((reads) => [reads.toLowerCase(), reads]));
  const variables = anyOf(names, quoted, "giu");
  const text = fields ? words.replace(fields, "") : words;
  return variables ? text.replace(variables, (found) => empty(shown.get(oneLine(found).toLowerCase()) ?? found)) : text;
}

/** Words in an agreement's new text that are one of its variables, and go in as that. */
export interface LiveWords {
  reads: string;
  key: string;
}

const timesIn = (text: string, reads: string) => text.match(new RegExp(alone(reads), "gu"))?.length ?? 0;

/**
 * Which words of new text are variables: every empty one's name, and of the clause it was written from, a value that's
 * there as it is in the clause. A bare number tells nothing, nor does a value two variables have, nor one that's there
 * more often than the clause has it: those stay words.
 */
export function liveIn(text: string, agreement: StandIns, from?: { stands: StandIns; text: string }): (LiveWords & { empty: boolean })[] {
  const empties = [agreement, ...(from ? [from.stands] : [])].flatMap((s) => s.variables.filter((v) => v.empty && timesIn(text, v.reads) > 0));
  const filled = (from?.stands.variables ?? []).filter(({ empty, reads }, _, all) => {
    if (empty || !/[^\d\s]/.test(reads) || all.filter((v) => v.reads === reads).length > 1) return false;
    const times = timesIn(text, reads);
    return times > 0 && times <= timesIn(from!.text, reads);
  });
  return [...new Map([...filled, ...empties].map((v) => [v.reads, v])).values()].map(({ reads, key, empty }) => ({ reads, key, empty }));
}

/** A line of text in parts: its own words, and the variables in it. */
export function liveParts(text: string, live: readonly LiveWords[]): (string | LiveWords)[] {
  const any = anyOf(live.map((v) => v.reads), alone, "gu");
  if (!any) return [text];
  const out: (string | LiveWords)[] = [];
  let at = 0;
  for (const m of text.matchAll(any)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    // Found with any space between its words: a non-breaking one, or two.
    out.push(live.find((v) => v.reads === oneLine(m[0])) ?? m[0]);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** What a clause has that text written from it doesn't: only a person places a field or a fee table. */
export const leftBehind = ({ fields, fees }: StandIns): string[] => [...new Set(fields.map((f) => f.name)), ...(fees ? ["its fee table"] : [])];
