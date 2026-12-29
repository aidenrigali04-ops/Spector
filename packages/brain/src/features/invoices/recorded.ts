import { TERM_KINDS } from "@spector/core";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawDayWords } from "./day-words";
import type { RawNarratives } from "./narratives";
import type { RawReminder } from "./reminder";
import type { RawInvoiceTerms } from "./terms";

/** Terms recorded for an agreement that has the words `when`; a line of the invoice is found by who did it, its kind and its words. */
const RecordedTerms = z.object({
  when: z.string(),
  terms: z.array(
    z.object({
      kind: z.enum(TERM_KINDS),
      words: z.string(),
      value: z.string().default(""),
      who: z.string().default(""),
      whole: z.boolean().default(true),
      lines: z.object({ kind: z.string().optional(), who: z.string().optional(), says: z.string().optional() }).nullable().default(null),
    }),
  ),
});
export type RecordedTerms = z.infer<typeof RecordedTerms>;

const plain = (s: string) => s.replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().toLowerCase();

export function recordedTerms(recordings: readonly RecordedTerms[]): RecordedReply {
  return (user): RawInvoiceTerms | null => {
    const passages = [...user.matchAll(/^<p n="(\d+)"[^>]*>([\s\S]*?)<\/p>$/gm)].map((m) => ({ n: Number(m[1]), text: plain(m[2]!) }));
    const lines = [...user.matchAll(/^<line n="(\d+)" ([^>]*)>([\s\S]*?)<\/line>$/gm)].map((m) => ({
      n: Number(m[1]),
      kind: /kind="([^"]*)"/.exec(m[2]!)?.[1] ?? "",
      who: plain(/who="([^"]*)"/.exec(m[2]!)?.[1] ?? ""),
      text: plain(m[3]!),
    }));
    const has = (words: string) => passages.find((p) => p.text.includes(plain(words)));
    const r = recordings.find((x) => has(x.when));
    if (!r) return null;
    return {
      terms: r.terms.flatMap(({ lines: on, ...t }) => {
        const p = has(t.words);
        const its = on ? lines.filter((l) => (!on.kind || l.kind === on.kind) && (!on.who || l.who === plain(on.who)) && (!on.says || l.text.includes(plain(on.says)))) : [];
        return p ? [{ ...t, passage: p.n, lines: its.map((l) => l.n) }] : [];
      }),
    };
  };
}

export const loadRecordedTerms = (): RecordedTerms[] => z.array(RecordedTerms).parse(readRecording("invoices-prebill"));

/** A description recorded for a thing whose name or words have `when`. One nobody recorded comes back without words, as when there's too little to go on. */
const RecordedDayWords = z.object({ when: z.string(), words: z.string() });
export type RecordedDayWords = z.infer<typeof RecordedDayWords>;

export function recordedDayWords(recordings: readonly RecordedDayWords[]): RecordedReply {
  return (user): RawDayWords => ({
    items: [...user.matchAll(/^<work n="(\d+)"([^>]*)>([\s\S]*?)<\/work>$/gm)].map((m) => ({ n: Number(m[1]), words: recordings.find((r) => plain(`${m[2]} ${m[3]}`).includes(plain(r.when)))?.words ?? "" })),
  });
}

export const loadRecordedDayWords = (): RecordedDayWords[] => z.array(RecordedDayWords).parse(readRecording("invoices-time"));

/** What was recorded for a line that has the words `when`. Of any other there's nothing to say. */
const RecordedNarrative = z.object({ when: z.string(), words: z.string().default(""), block: z.boolean().default(false), vague: z.boolean().default(false), strategy: z.string().default("") });
export type RecordedNarrative = z.infer<typeof RecordedNarrative>;

export function recordedNarratives(recordings: readonly RecordedNarrative[]): RecordedReply {
  return (user): RawNarratives => ({
    lines: [...user.matchAll(/^<line n="(\d+)">([\s\S]*?)<\/line>$/gm)].flatMap((m) => {
      const r = recordings.find((x) => plain(m[2]!).includes(plain(x.when)));
      return r ? [{ n: Number(m[1]), words: r.words, block: r.block, vague: r.vague, strategy: r.strategy }] : [];
    }),
  });
}

export const loadRecordedNarratives = (): RecordedNarrative[] => z.array(RecordedNarrative).parse(readRecording("invoices-narratives"));

/** Recorded for an invoice whose number, client or matter is `when`, or that has a fact with those words. Each paragraph names what it rests on by words in it. */
const RecordedReminder = z.object({ when: z.string(), points: z.array(z.object({ text: z.string(), from: z.array(z.string()) })), leftOut: z.array(z.string()).default([]) });
export type RecordedReminder = z.infer<typeof RecordedReminder>;

export function recordedReminders(recordings: readonly RecordedReminder[]): RecordedReply {
  return (user): RawReminder | null => {
    const facts = [...user.matchAll(/^<fact n="(\d+)"([^>]*)>([\s\S]*?)<\/fact>$/gm)].map((m) => ({ n: Number(m[1]), text: plain(`${m[2]} ${m[3]}`) }));
    const all = plain(user);
    const r = recordings.find((x) => all.includes(plain(x.when)));
    if (!r) return null;
    const on = (words: readonly string[]) => facts.filter((f) => words.some((w) => f.text.includes(plain(w)))).map((f) => f.n);
    return { found: r.points.length > 0, points: r.points.map((p) => ({ text: p.text, passages: on(p.from) })), leftOut: on(r.leftOut) };
  };
}

export const loadRecordedReminders = (): RecordedReminder[] => z.array(RecordedReminder).parse(readRecording("invoices-collections"));

/** What answers in Invoicing on a local copy. Reads the recordings on first use. */
export function invoicesFixtureModel(): FixtureFeatureModel {
  let terms: RecordedReply | undefined;
  let words: RecordedReply | undefined;
  let narratives: RecordedReply | undefined;
  let reminders: RecordedReply | undefined;
  return new FixtureFeatureModel({
    invoices_prebill: (user) => (terms ??= recordedTerms(loadRecordedTerms()))(user),
    invoices_collections: (user) => (reminders ??= recordedReminders(loadRecordedReminders()))(user),
    invoices_narratives: (user) => (narratives ??= recordedNarratives(loadRecordedNarratives()))(user),
    invoices_time: (user) => (words ??= recordedDayWords(loadRecordedDayWords()))(user),
  });
}
