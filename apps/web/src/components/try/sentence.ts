import type { CheckInput } from "@/lib/check-session";
import type { ChatAsk } from "@/lib/composer-state";
import { chipOf, EMPTY_SENTENCE, flatText, OBJ, type Sentence } from "@/lib/smart/chips";
import type { Now } from "@/lib/smart/dates";
import type { Example } from "@/lib/smart/examples";
import { readFunction } from "@/lib/smart/functions";
import { buildNames, type Names } from "@/lib/smart/names";
import { readsDocuments, saying, writesText } from "@/lib/smart/plan";
import { recognize } from "@/lib/smart/recognize";
import { readsOf, sentChips, type NamedRead, type SentChip } from "@/lib/smart/sent";
import { citesCases } from "./answers";
import { CASE_FILE } from "./data/case-file";
import { dayName, workday } from "./dates";
import { namesOf, ORDINARY_HERE } from "./office";
import type { Asked, Demo } from "./types";

/*
 * A sentence the sample itself sends (a next question, "Ask Spector" on a page) read the way the question box reads
 * one that's typed: its names become chips, its documents are read with it, and what it asks for decides the answer.
 */

export const namesHere = (d: Demo): Names => buildNames(namesOf(d), new Set(ORDINARY_HERE));

/** The visitor's own clock, as the box reads "Friday at 10" against it. */
export const nowHere = (d: Demo): Now => ({ date: d.today, time: "09:00" });

/** The words with every name in them made a chip, as if they had just been typed. */
export function sentenceFrom(text: string, names: Names, now: Now): Sentence {
  const fn = readFunction({ ...EMPTY_SENTENCE, scan: text });
  const found = recognize({ scan: text, chips: [] }, { names, now, fn, connected: null, shelves: null, caret: -1, settled: true, about: { clientId: null, matterId: null }, dismissed: new Set() });
  let scan = "";
  let from = 0;
  const chips: Sentence["chips"][number][] = [];
  for (const f of found) {
    scan += text.slice(from, f.from);
    chips.push({ at: scan.length, chip: chipOf(f.chip) });
    scan += OBJ;
    from = f.to;
  }
  return { scan: scan + text.slice(from), chips };
}

/** Of several documents, the one that cites anything. */
const toCheck = (d: Demo, ids: readonly string[]): string | undefined => ids.find((id) => citesCases(d, id)) ?? ids[0];

/** What the box would send for these words: `kept` are the documents the chat read last, and `file` the case PDF. */
export function asTyped(text: string, d: Demo, kept: readonly NamedRead[] = [], file = false): Asked {
  const names = namesHere(d);
  const s = sentenceFrom(text, names, nowHere(d));
  const fn = readFunction(s);
  const words = saying(s, fn);
  const chips = sentChips(words, names);
  const reads = readsDocuments(fn) ? readsOf(words, kept) : [];
  const named = s.chips.flatMap(({ chip }) => (chip.kind === "document" && chip.id ? [chip.id] : []));
  return {
    question: flatText(words),
    ...(file ? { file: true as const } : {}),
    ...(chips.length > 0 ? { chips } : {}),
    ...(reads.length > 0 && fn !== "citations" ? { reads } : {}),
    ...(writesText(fn) ? { writes: true as const } : {}),
    ...(fn === "research" || fn === "strategy" ? { focus: fn } : {}),
    ...(fn === "citations" ? { check: toCheck(d, named) ?? (file ? CASE_FILE.doc : (kept[0]?.id ?? null)) } : {}),
  };
}

/** What the box sent as a question. The case PDF is the only file it can hold here. */
export const askedOf = ({ text, document, chips, reads, writes, focus }: ChatAsk): Asked => ({
  question: text,
  ...(document ? { file: true as const } : {}),
  ...(chips ? { chips } : {}),
  ...(reads ? { reads } : {}),
  ...(writes ? { writes } : {}),
  ...(focus ? { focus: focus.kind } : {}),
});

/** A citation check, told by the name of what the box hands over: the case PDF, the firm's own documents, or citations that were typed. */
export function checkAsked(input: CheckInput, d: Demo): Asked {
  const [name, typed] = "file" in input ? [input.file.name, ""] : [input.name ?? "", input.text];
  if (!name) return { question: typed.trim(), check: null };
  const question = `Check the citations in ${name}`;
  if (name === CASE_FILE.name) return { question, file: true, check: CASE_FILE.doc };
  const chips: SentChip[] = [];
  for (const { id, title } of d.docs) {
    const at = title ? question.indexOf(title) : -1;
    const taken = chips.some((c) => at < c.at + c.label.length && c.at < at + title.length);
    if (at >= 0 && !taken) chips.push({ kind: "document", id, label: title, date: null, time: null, part: null, at });
  }
  return { question, chips: chips.sort((a, b) => a.at - b.at), check: toCheck(d, chips.map((c) => c.id!)) ?? null };
}

/** What the next question goes on reading: what this one read. A check leaves nothing behind it. */
export const keptOf = (a: Asked): { reads: readonly NamedRead[]; file: boolean } => (a.check === undefined ? { reads: a.reads ?? [], file: a.file === true } : { reads: [], file: false });

/** Sentences to try, one for each kind of thing the box does. One about a document the visitor has deleted is left out. */
export function examplesOf(d: Demo): Example[] {
  const has = (id: string) => d.docs.some((x) => x.id === id);
  return [
    ...(has("opposition") ? [{ fn: "citations" as const, text: "Check the citations in our opposition brief" }] : []),
    ...(has("pier4lease") ? [{ fn: "review" as const, text: "Review the Pier 4 lease for risks" }] : []),
    ...(has("separation") ? [{ fn: "message" as const, text: "Email Elena Vasquez about the separation agreement" }] : []),
    { fn: "agreement", text: "Prepare an engagement letter for Marisol Dean" },
    { fn: "conflicts", text: "Check for conflicts with Harbor Point Properties" },
    { fn: "event", text: `Schedule a call with Priya Natarajan ${dayName(workday(d.today, 1))} at 4:30` },
  ];
}
