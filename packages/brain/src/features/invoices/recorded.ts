import { TERM_KINDS } from "@spector/core";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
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

/** What answers in Invoicing on a local copy. Reads the recordings on first use. */
export function invoicesFixtureModel(): FixtureFeatureModel {
  let terms: RecordedReply | undefined;
  return new FixtureFeatureModel({
    invoices_prebill: (user) => (terms ??= recordedTerms(loadRecordedTerms()))(user),
  });
}
