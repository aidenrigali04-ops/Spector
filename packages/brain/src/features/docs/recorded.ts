import { RECORD_VALUES, WRITTEN_KINDS } from "@spector/core/docs";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawFills } from "../blanks";
import type { RawChange } from "./change";
import type { RawOutline } from "./draft";
import type { RawChanges, RawDates, RawTerms } from "./findings";
import type { RawCommentReply } from "./comment-reply";
import type { RawHandOn } from "./hand-on";
import type { RawPairs } from "./record-check";
import type { RawProof } from "./proofread";
import type { RawDocAnswer } from "./read";
import type { RawRewrite } from "./rewrite";
import type { RawTranslation } from "./translate";
import type { RawWriting } from "./write";

/**
 * The Docs assistant's recorded answers (`packages/evals/fixtures/features/docs-read.json`). A recording is for a document
 * that has the words in `when`, and names passages, and the firm's records, by words they hold, not by place, so an
 * edit above them changes nothing. A document nobody recorded a summary of gets a stand-in made of its own first lines.
 */
const RecordedReading = z.object({
  /** The question; null for a summary. */
  question: z.string().nullable(),
  when: z.string(),
  found: z.boolean().default(false),
  points: z.array(z.object({ text: z.string(), from: z.array(z.string()) })).default([]),
  /** What it asks to be done, and words of the passages where. */
  todo: z.enum(["answer", "write", "change"]).default("answer"),
  at: z.array(z.string()).default([]),
  request: z.string().default(""),
});
export type RecordedReading = z.infer<typeof RecordedReading>;
type Recorded = z.input<typeof RecordedReading>;

const WRITTEN_DATE = /\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/g;
const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Words without the tags that mark what's only suggested. */
const untagged = (s: string) => s.replace(/<\/?(?:ins|del)>/g, "").trim();

/** The passages in a turn, as the prompt numbers them, without their tags. */
function passagesIn(user: string): { n: number; heading: boolean; text: string }[] {
  const document = user.slice(0, user.lastIndexOf("</document>"));
  return [...document.matchAll(/^<p n="(\d+)"([^>]*)>([\s\S]*?)<\/p>$/gm)].map((m) => ({
    n: Number(m[1]),
    heading: m[2]!.includes('heading="true"'),
    text: untagged(m[3]!.replace(/<note>[\s\S]*?<\/note>/g, "")),
  }));
}

/** The firm's records in a turn, by the numbers the prompt gave them. */
const recordsIn = (user: string, after = Math.max(0, user.lastIndexOf("</document>"))) =>
  [...user.slice(after).matchAll(/^<record n="(\d+)" kind="\w+" title="([^"]*)" of="[^"]*">([\s\S]*?)<\/record>$/gm)].map((m) => ({ n: Number(m[1]), text: `${m[2]} ${m[3]}` }));

export function recordedReadings(recordings: readonly Recorded[]): { docs_ask: RecordedReply; docs_summarize: RecordedReply } {
  const reply = (user: string, question: string | null): RawDocAnswer | null => {
    const passages = passagesIn(user);
    const has = (words: string) => passages.filter((p) => plain(p.text).includes(plain(words)));
    const recorded = recordings.find((r) => (r.question === null ? question === null : question !== null && plain(r.question) === plain(question)) && has(r.when).length > 0);
    if (!recorded) return null;
    const held = (words: string) => [...has(words), ...recordsIn(user).filter((r) => plain(r.text).includes(plain(words)))].slice(0, 1).map((h) => h.n);
    const { found = false, points = [], todo = "answer", at = [], request = "" } = recorded;
    return { found, points: points.map((p) => ({ text: p.text, passages: p.from.flatMap(held) })), todo, request, at: at.flatMap(held) };
  };
  return {
    docs_ask: (user) => {
      const question = user.slice(user.lastIndexOf("<question>") + "<question>".length, user.lastIndexOf("</question>"));
      return reply(user, question) ?? selectedStandIn(user);
    },
    docs_summarize: (user) => reply(user, null) ?? standIn(user),
  };
}

const ANSWERS = { found: true, todo: "answer", request: "", at: [] } satisfies Partial<RawDocAnswer>;

/** A question about a selection nobody recorded: the first sentence selected, pointing to the passage it's in. Else none. */
function selectedStandIn(user: string): RawDocAnswer | null {
  const about = /<selected>([\s\S]*?)<\/selected>\n<question>/.exec(user.slice(user.lastIndexOf("</document>")))?.[1];
  const line = about && untagged(about.split("\n")[0]!);
  const from = line && passagesIn(user).find((p) => plain(p.text).includes(plain(line)));
  return from ? { ...ANSWERS, points: [{ text: (FIRST_SENTENCE.exec(line)?.[0] ?? line).slice(0, 300), passages: [from.n] }] } : null;
}

const STAND_IN_POINTS = 5;
const FIRST_SENTENCE = /^[\s\S]*?[.!?](?=\s|$)/;

/** The first sentence of the first few paragraphs, each pointing to its own: a shape to look at, not a summary. */
function standIn(user: string): RawDocAnswer {
  const points = passagesIn(user)
    .filter((p) => !p.heading && p.text.length > 40)
    .slice(0, STAND_IN_POINTS)
    .map((p) => ({ text: (FIRST_SENTENCE.exec(p.text)?.[0] ?? p.text).slice(0, 300), passages: [p.n] }));
  const first = passagesIn(user)[0];
  return { ...ANSWERS, points: points.length ? points : first ? [{ text: first.text, passages: [first.n] }] : [] };
}

/**
 * A recorded rewrite (`packages/evals/fixtures/features/docs-rewrite.json`), for a selection that has the words in
 * `when`: each passage's new words, in order, with `<keep/>` where a kept thing goes.
 */
const RecordedRewrite = z.object({
  how: z.string(),
  when: z.string(),
  can: z.boolean().default(true),
  why: z.string().default(""),
  passages: z.array(z.string()).default([]),
});
export type RecordedRewrite = z.infer<typeof RecordedRewrite>;

/** Plain swaps that stand in for a rewrite nobody recorded: a shape to look at, not an edit. */
const SWAPS: readonly [RegExp, string][] = [
  [/\bprior to\b/g, "before"],
  [/\bin the event that\b/g, "if"],
  [/\bIn the event that\b/g, "If"],
  [/\bpursuant to\b/g, "under"],
  [/\bin order to\b/g, "to"],
  [/\bshall not\b/g, "must not"],
  [/\bshall\b/g, "must"],
];

export function recordedRewrites(recordings: readonly RecordedRewrite[]): RecordedReply {
  return (user): RawRewrite | null => {
    const at = user.lastIndexOf("<rewrite how=");
    const how = /^<rewrite how="(\w+)">/.exec(user.slice(at))?.[1];
    const given = stretchesIn(user.slice(at));
    if (!how || !given.length) return null;
    const recorded = recordings.find((r) => r.how === how && given.some((g) => plain(g.text).includes(plain(r.when))));
    if (!recorded) return { can: true, why: "", passages: given.map((g) => ({ n: g.n, text: SWAPS.reduce((words, [from, to]) => words.replace(from, to), g.text) })) };
    if (!recorded.can) return { can: false, why: recorded.why, passages: [] };
    return { can: true, why: "", passages: withKeeps(given, recorded.passages) };
  };
}

/**
 * A recorded change to a selection, asked for in one's own words (`packages/evals/fixtures/features/docs-change.json`):
 * for a request that has the words in `when`, on a selection, or a draft of it, that has those in `on`.
 */
export const RecordedChange = RecordedRewrite.omit({ how: true }).extend({
  on: z.string(),
  newText: z.boolean().default(false),
  /** The passages and records its facts are from, by words they hold. */
  from: z.array(z.string()).default([]),
});
export type RecordedChange = z.infer<typeof RecordedChange>;

/** Each stretch's recorded words, with what the stretch keeps where `<keep/>` stands. */
const withKeeps = (given: readonly { n: number; text: string }[], passages: readonly string[]) =>
  given.map((g, i) => {
    const keeps = g.text.match(/<keep n="\d+"\/>/g) ?? [];
    let k = 0;
    return { n: g.n, text: (passages[i] ?? g.text).replace(/<keep\/>/g, () => keeps[k++] ?? "") };
  });

/** The stretches in `within`, each with its kept things as the reply writes them. */
const stretchesIn = (within: string) =>
  [...within.matchAll(/^<passage n="(\d+)">([\s\S]*?)<\/passage>$/gm)].map((m) => ({ n: Number(m[1]), text: m[2]!.replace(/<keep n="(\d+)">[^<]*<\/keep>/g, '<keep n="$1"/>') }));

export function recordedChanges(recordings: readonly RecordedChange[]): RecordedReply {
  return (user): RawChange | null => {
    const last = (tag: string) => user.slice(user.lastIndexOf(`<${tag}>`) + tag.length + 2, user.lastIndexOf(`</${tag}>`));
    const ask = plain(last("ask"));
    const given = stretchesIn(user.includes("\n<draft>\n") ? last("draft") : last("selection"));
    const recorded = recordings.find((r) => ask.includes(plain(r.when)) && given.some((g) => plain(g.text).includes(plain(r.on))));
    if (!recorded) return null;
    const all = [...passagesIn(user), ...recordsIn(user)];
    const from = recorded.from.flatMap((words) => all.filter((x) => plain(x.text).includes(plain(words))).slice(0, 1).map((x) => x.n));
    return { can: recorded.can, why: recorded.why, newText: recorded.newText, passages: recorded.can ? withKeeps(given, recorded.passages) : [], from };
  };
}

/**
 * Recorded new text (`packages/evals/fixtures/features/docs-write.json`), for a request that has the words in `when`,
 * and for the change asked for after it. Each block names passages and records by words they hold.
 */
export const RecordedWriting = z.object({
  when: z.string(),
  /** Words of the change; left out for the first draft. */
  change: z.string().optional(),
  can: z.boolean().default(true),
  why: z.string().default(""),
  blocks: z.array(z.object({ kind: z.enum(WRITTEN_KINDS), text: z.string(), from: z.array(z.string()).default([]) })).default([]),
});
export type RecordedWriting = z.infer<typeof RecordedWriting>;

export function recordedWritings(recordings: readonly RecordedWriting[]): RecordedReply {
  return (user): RawWriting | null => {
    const between = (tag: string) => (user.includes(`<${tag}>`) ? plain(user.slice(user.lastIndexOf(`<${tag}>`) + tag.length + 2, user.lastIndexOf(`</${tag}>`))) : null);
    const [request, change] = [between("request"), between("change")];
    const recorded = recordings.find((r) => request?.includes(plain(r.when)) && (r.change ? change?.includes(plain(r.change)) : change === null));
    if (!recorded) return null;
    const given = [...passagesIn(user), ...recordsIn(user)];
    const held = (words: string) => given.filter((g) => plain(g.text).includes(plain(words))).slice(0, 1).map((g) => g.n);
    return { can: recorded.can, why: recorded.why, blocks: recorded.blocks.map((b) => ({ kind: b.kind, text: b.text, from: b.from.flatMap(held) })) };
  };
}

/**
 * Recorded drafts (`packages/evals/fixtures/features/docs-draft.json`), for a request that has the words in `when`: the
 * outline, or the outline once `change` was asked for, and its sections by name. A section nobody recorded, one the
 * person added or renamed, is a blank that says what goes there.
 */
const RecordedDraft = z.object({
  when: z.string(),
  change: z.string().optional(),
  can: z.boolean().default(true),
  why: z.string().default(""),
  outline: z
    .object({
      title: z.string(),
      called: z.string(),
      numbered: z.boolean(),
      /** A clause and the template are by name, where the library they're asked with has them. */
      sections: z.array(z.object({ name: z.string(), covers: z.string(), titled: z.boolean(), clause: z.string().optional() })),
      template: z.string().optional(),
      missing: z.array(z.string()).default([]),
      from: z.array(z.string()).default([]),
    })
    .default({ title: "", called: "", numbered: false, sections: [], missing: [], from: [] }),
  sections: z.record(z.string(), RecordedWriting.shape.blocks).default({}),
});
export type RecordedDraft = z.infer<typeof RecordedDraft>;

export function recordedDrafts(recordings: readonly RecordedDraft[]): { docs_outline: RecordedReply; docs_section: RecordedReply } {
  const within = (user: string, tag: string) => (user.includes(`<${tag}>`) ? plain(user.slice(user.lastIndexOf(`<${tag}>`) + tag.length + 2, user.lastIndexOf(`</${tag}>`))) : null);
  const wanted = (user: string) => recordings.filter((r) => within(user, "request")?.includes(plain(r.when)));
  // Its records come before the document, and carry none of our tags.
  const held = (user: string) => (words: string) => [...passagesIn(user), ...recordsIn(user, 0)].filter((g) => plain(g.text).includes(plain(words))).slice(0, 1).map((g) => g.n);
  return {
    docs_outline: (user): RawOutline | null => {
      const change = within(user, "change");
      const recorded = wanted(user).find((r) => (r.change ? change?.includes(plain(r.change)) : change === null));
      if (!recorded) return null;
      const { sections, template, from, ...plan } = recorded.outline;
      const kept = (tag: "clause" | "template", name: string | undefined) =>
        Number([...user.matchAll(new RegExp(`^<${tag} n="(\\d+)" (?:title|name)="([^"]*)"`, "gm"))].find((m) => name && plain(m[2]!) === plain(name))?.[1] ?? 0);
      return { can: recorded.can, why: recorded.why, ...plan, sections: sections.map((s) => ({ ...s, clause: kept("clause", s.clause) })), template: kept("template", template), from: from.flatMap(held(user)) };
    },
    docs_section: (user): RawWriting | null => {
      const n = /<write n="(\d+)"\/>/.exec(user)?.[1];
      const [, name = "", covers = ""] = new RegExp(`^<section n="${n}" name="([^"]*)"[^>]*>([\\s\\S]*?)</section>$`, "m").exec(user) ?? [];
      const all = wanted(user);
      if (!all.length || !name) return null;
      const blocks = all.flatMap((r) => (r.sections[name] ? [r.sections[name]] : []))[0];
      return { can: true, why: "", blocks: blocks?.map((b) => ({ ...b, from: b.from.flatMap(held(user)) })) ?? [{ kind: "paragraph", text: `[NEEDED: ${(covers || name).replace(/[[\]]/g, "")}]`, from: [] }] };
    },
  };
}

/** The slips a document with the words in `when` has. Each is found by its words, in the first passage that has them. */
export const RecordedProof = z.object({ when: z.string(), fixes: z.array(z.object({ was: z.string(), now: z.string() })).default([]) });
export type RecordedProof = z.infer<typeof RecordedProof>;

export const recordedProofs =
  (recordings: readonly RecordedProof[]): RecordedReply =>
  (user): RawProof | null => {
    const document = user.slice(0, user.lastIndexOf("</document>"));
    const passages = [...document.matchAll(/^<passage n="(\d+)">([\s\S]*?)<\/passage>$/gm)].map((m) => ({ n: Number(m[1]), text: m[2]! }));
    const wanted = recordings.filter((r) => passages.some((p) => plain(p.text).includes(plain(r.when))));
    if (!wanted.length) return null;
    return { fixes: wanted.flatMap((r) => r.fixes).flatMap((f) => passages.filter((p) => p.text.includes(f.was)).slice(0, 1).map((p) => ({ n: p.n, ...f }))) };
  };

/**
 * Recorded findings (`packages/evals/fixtures/features/docs-findings.json`), for a document, or a comparison, that has
 * the words in `when`. Others get stand-ins made of the document's own words: a shape to look at, not findings.
 */
const RecordedFindings = z.object({
  kind: z.enum(["terms", "dates", "changes"]),
  when: z.string(),
  terms: z.array(z.object({ term: z.string(), meaning: z.string() })).default([]),
  loose: z.array(z.object({ term: z.string(), meant: z.string() })).default([]),
  /** Each in the first passage that has its words. */
  dates: z.array(z.object({ words: z.string(), what: z.string() })).default([]),
  /** Each about the changes that have the words in `from`. */
  points: z.array(z.object({ text: z.string(), from: z.array(z.string()) })).default([]),
});
export type RecordedFindings = z.infer<typeof RecordedFindings>;

const DEFINITION = /\([^()]*?["“]([^"”,]{2,60}),?["”][^()]*\)|["“]([^"”,]{2,60}),?["”]\s+(?:shall\s+)?means?\b/gu;
const STAND_IN_CHANGES = 5;

export function recordedFindings(recordings: readonly RecordedFindings[]): Record<"docs_terms" | "docs_dates" | "docs_changes", RecordedReply> {
  const recorded = (kind: RecordedFindings["kind"], user: string) => recordings.find((r) => r.kind === kind && plain(user).includes(plain(r.when)));
  return {
    docs_terms: (user): RawTerms => {
      const r = recorded("terms", user);
      if (r) return { terms: r.terms.map((t) => ({ ...t, passages: [] })), loose: r.loose.map((t) => ({ ...t, passages: [] })) };
      return { terms: passagesIn(user).flatMap((p) => [...p.text.matchAll(DEFINITION)].map((m) => ({ term: (m[1] ?? m[2])!, meaning: "What the document says it is", passages: [p.n] }))), loose: [] };
    },
    docs_dates: (user): RawDates => {
      const passages = passagesIn(user);
      const r = recorded("dates", user);
      if (r) return { dates: r.dates.flatMap((d) => passages.filter((p) => plain(p.text).includes(plain(d.words))).slice(0, 1).map((p) => ({ ...d, passage: p.n }))) };
      return { dates: passages.flatMap((p) => (p.text.match(WRITTEN_DATE) ?? []).map((words) => ({ words, what: (FIRST_SENTENCE.exec(p.text)?.[0] ?? p.text).slice(0, 200), passage: p.n }))) };
    },
    docs_changes: (user): RawChanges => {
      const changes = [...user.matchAll(/^<change n="(\d+)"([^>]*)>(.*)<\/change>$/gm)].map((m) => ({ n: Number(m[1]), moved: m[2]!.includes("moved="), text: untagged(m[3]!) }));
      const r = recorded("changes", user);
      if (r) return { found: true, points: r.points.map((p) => ({ text: p.text, passages: p.from.flatMap((words) => changes.filter((c) => plain(c.text).includes(plain(words))).map((c) => c.n)) })) };
      const how = ({ text, moved }: (typeof changes)[number]) => (moved ? "A paragraph was moved." : !text.startsWith("<before>") ? "A paragraph was added." : text.includes("<after>") ? "A paragraph was reworded." : "A paragraph was taken out.");
      return { found: true, points: changes.slice(0, STAND_IN_CHANGES).map((c) => ({ text: how(c), passages: [c.n] })) };
    },
  };
}

/**
 * Recorded checks against the records (`packages/evals/fixtures/features/docs-records.json`), for a document that has
 * the words in `when`: each pair by the words of both, in the first passage and the first record that have them. Another
 * document gets the dollar amounts that stand in one of its records too.
 */
const RecordedCheck = z.object({
  when: z.string(),
  pairs: z.array(z.object({ kind: z.enum(RECORD_VALUES), about: z.string(), words: z.string(), says: z.string() })),
});
export type RecordedCheck = z.infer<typeof RecordedCheck>;

export function recordedChecks(recordings: readonly RecordedCheck[]): RecordedReply {
  return (user): RawPairs => {
    const [passages, records] = [passagesIn(user), recordsIn(user)];
    const holds = <T extends { text: string }>(all: readonly T[], words: string) => all.filter((x) => plain(x.text).includes(plain(words))).slice(0, 1);
    const r = recordings.find((x) => holds(passages, x.when).length);
    if (r) return { pairs: r.pairs.flatMap((pair) => holds(passages, pair.words).flatMap((p) => holds(records, pair.says).map((on) => ({ ...pair, passage: p.n, record: on.n })))) };
    return {
      pairs: passages.flatMap((p) =>
        (p.text.match(/\$\d[\d,]*(?:\.\d{2})?/g) ?? []).flatMap((words) => holds(records, words).map((on) => ({ kind: "amount" as const, about: "An amount", passage: p.n, words, record: on.n, says: words }))),
      ),
    };
  };
}

/**
 * Recorded fills (`packages/evals/fixtures/features/docs-fill.json`), for blanks that read as `asks` or have `beside`
 * around them: each value by its words, in the records that have them.
 */
export const RecordedFill = z.object({
  asks: z.string().optional(),
  beside: z.string().optional(),
  says: z.array(z.object({ words: z.string(), kind: z.enum([...RECORD_VALUES, "text"]) })),
});
export type RecordedFill = z.infer<typeof RecordedFill>;

export function recordedFills(recordings: readonly RecordedFill[]): RecordedReply {
  return (user): RawFills => {
    const records = recordsIn(user, 0);
    const blanks = [...user.matchAll(/^<blank n="(\d+)"(?: asks="([^"]*)")?[^>]*>([\s\S]*?)<\/blank>$/gm)].map((m) => ({ n: Number(m[1]), asks: m[2] ?? "", around: m[3]! }));
    return {
      fills: blanks.flatMap(({ n, asks, around }) => {
        const r = recordings.find((x) => (x.asks === undefined ? x.beside !== undefined && plain(around).includes(plain(x.beside)) : plain(asks) === plain(x.asks)));
        return (r?.says ?? []).flatMap(({ words, kind }) => records.filter((x) => plain(x.text).includes(plain(words))).map((x) => ({ blank: n, record: x.n, says: words, kind })));
      }),
    };
  };
}

/**
 * Recorded translations (`packages/evals/fixtures/features/docs-translate.json`), a line at a time: `was` is a whole
 * passage without its tags, and `now` its new words with them. A line nobody recorded comes back with the language in
 * front of it: a shape to look at, not a translation.
 */
const RecordedTranslation = z.object({
  to: z.string(),
  lines: z.array(z.object({ was: z.string(), now: z.string() })),
  terms: z.array(z.object({ term: z.string(), as: z.string() })).default([]),
});
export type RecordedTranslation = z.infer<typeof RecordedTranslation>;

export function recordedTranslations(recordings: readonly RecordedTranslation[]): RecordedReply {
  return (user): RawTranslation => {
    const to = /<translate to="([^"]*)"/.exec(user)?.[1] ?? "";
    const own = recordings.filter((r) => r.to === to);
    const lines = new Map(own.flatMap((r) => r.lines).map((l) => [plain(l.was), l.now]));
    // A kept thing is among the words by what it reads as.
    const passages = [...user.matchAll(/^<passage n="(\d+)" kind="\w+">([\s\S]*?)<\/passage>$/gm)].map((m) => ({ n: Number(m[1]), text: m[2]!, words: plain(m[2]!.replace(/<[^>]*>/g, "")) }));
    return {
      passages: passages.map((p) => ({ n: p.n, text: lines.get(p.words) ?? `[${to}] ${p.text}` })),
      terms: own.flatMap((r) => r.terms).filter((t) => passages.some((p) => p.words.includes(plain(t.term)))),
    };
  };
}

/**
 * Recorded work handed on (`packages/evals/fixtures/features/docs-hand-on.json`), by what was asked, for a document that
 * has the words in `when`. Each item rests on the first passage with each of the words in `from`, and names its template.
 * Anything else that's asked comes back as none of these.
 */
const RecordedHandOn = z.object({
  ask: z.string(),
  when: z.string().default(""),
  items: z.array(
    z.object({
      kind: z.enum(["task", "event", "time", "message", "agreement"]),
      text: z.string(),
      from: z.array(z.string()).default([]),
      who: z.string().nullable().default(null),
      when: z.string().nullable().default(null),
      hours: z.string().nullable().default(null),
      event: z.enum(["deadline", "hearing", "deposition", "meeting", "consultation"]).nullable().default(null),
      template: z.string().nullable().default(null),
    }),
  ),
});
export type RecordedHandOn = z.infer<typeof RecordedHandOn>;

export function recordedHandOns(recordings: readonly RecordedHandOn[]): RecordedReply {
  return (user): RawHandOn => {
    const passages = passagesIn(user);
    const ask = plain(/^<ask>([\s\S]*)<\/ask>$/m.exec(user)?.[1] ?? "");
    const templates = [...user.matchAll(/^<template n="(\d+)" name="([^"]*)"\/>$/gm)].map((m) => ({ n: Number(m[1]), name: plain(m[2]!) }));
    const at = (words: string) => passages.filter((p) => plain(p.text).includes(plain(words))).slice(0, 1);
    const r = recordings.find((x) => plain(x.ask) === ask && (!x.when || at(x.when).length));
    return {
      items: (r?.items ?? []).map(({ from, template, ...item }) => ({
        ...item,
        passages: from.flatMap((words) => at(words).map((p) => p.n)),
        template: template === null ? null : (templates.find((t) => t.name === plain(template))?.n ?? null),
      })),
    };
  };
}

export const loadRecordedHandOns = (): RecordedHandOn[] => z.array(RecordedHandOn).parse(readRecording("docs-hand-on"));

/**
 * Recorded replies (`packages/evals/fixtures/features/docs-comments.json`), for a thread that has the words in `when` and,
 * where there's `words`, for what the person typed. Each rests on the first passage with each of the words in `from`.
 */
const RecordedCommentReply = z.object({ when: z.string(), words: z.string().default(""), reply: z.string().default(""), from: z.array(z.string()).default([]), why: z.string().default("") });
export type RecordedCommentReply = z.infer<typeof RecordedCommentReply>;

export function recordedCommentReplies(recordings: readonly RecordedCommentReply[]): RecordedReply {
  return (user): RawCommentReply => {
    const passages = passagesIn(user);
    const thread = plain(/^<thread>([\s\S]*)^<\/thread>$/m.exec(user)?.[1] ?? "");
    const words = plain(/^<words>([\s\S]*)<\/words>$/m.exec(user)?.[1] ?? "");
    const r = recordings.find((x) => thread.includes(plain(x.when)) && plain(x.words) === words);
    return {
      can: Boolean(r?.reply),
      reply: r?.reply ?? "",
      passages: (r?.from ?? []).flatMap((at) => passages.filter((p) => plain(p.text).includes(plain(at))).slice(0, 1).map((p) => p.n)),
      why: r?.why ?? "",
    };
  };
}

export const loadRecordedCommentReplies = (): RecordedCommentReply[] => z.array(RecordedCommentReply).parse(readRecording("docs-comments"));
export const loadRecordedTranslations = (): RecordedTranslation[] => z.array(RecordedTranslation).parse(readRecording("docs-translate"));
export const loadRecordedFills = (): RecordedFill[] => z.array(RecordedFill).parse(readRecording("docs-fill"));
export const loadRecordedChecks = (): RecordedCheck[] => z.array(RecordedCheck).parse(readRecording("docs-records"));
export const loadRecordedFindings = (): RecordedFindings[] => z.array(RecordedFindings).parse(readRecording("docs-findings"));
export const loadRecordedReadings = (): RecordedReading[] => z.array(RecordedReading).parse(readRecording("docs-read"));
export const loadRecordedRewrites = (): RecordedRewrite[] => z.array(RecordedRewrite).parse(readRecording("docs-rewrite"));
export const loadRecordedChanges = (): RecordedChange[] => z.array(RecordedChange).parse(readRecording("docs-change"));
export const loadRecordedWritings = (): RecordedWriting[] => z.array(RecordedWriting).parse(readRecording("docs-write"));
export const loadRecordedDrafts = (): RecordedDraft[] => z.array(RecordedDraft).parse(readRecording("docs-draft"));
export const loadRecordedProofs = (): RecordedProof[] => z.array(RecordedProof).parse(readRecording("docs-proofread"));

/** What answers the Docs features on a local copy. Reads the recordings on first use. */
export function docsFixtureModel(): FixtureFeatureModel {
  let readings: ReturnType<typeof recordedReadings> | undefined;
  let rewrites: RecordedReply | undefined;
  let changes: RecordedReply | undefined;
  let writings: RecordedReply | undefined;
  let drafts: ReturnType<typeof recordedDrafts> | undefined;
  let proofs: RecordedReply | undefined;
  let findings: ReturnType<typeof recordedFindings> | undefined;
  let checks: RecordedReply | undefined;
  let fills: RecordedReply | undefined;
  let translations: RecordedReply | undefined;
  let handOns: RecordedReply | undefined;
  let replies: RecordedReply | undefined;
  const find = () => (findings ??= recordedFindings(loadRecordedFindings()));
  const draft = () => (drafts ??= recordedDrafts(loadRecordedDrafts()));
  const read = () => (readings ??= recordedReadings(loadRecordedReadings()));
  return new FixtureFeatureModel({
    docs_ask: (user) => read().docs_ask(user),
    docs_summarize: (user) => read().docs_summarize(user),
    // One of the menu's ways, or their own words.
    docs_rewrite: (user) => (user.includes("\n<ask>") ? (changes ??= recordedChanges(loadRecordedChanges())) : (rewrites ??= recordedRewrites(loadRecordedRewrites())))(user),
    docs_write: (user) => (writings ??= recordedWritings(loadRecordedWritings()))(user),
    docs_outline: (user) => draft().docs_outline(user),
    docs_section: (user) => draft().docs_section(user),
    docs_terms: (user) => find().docs_terms(user),
    docs_dates: (user) => find().docs_dates(user),
    docs_changes: (user) => find().docs_changes(user),
    docs_records: (user) => (checks ??= recordedChecks(loadRecordedChecks()))(user),
    docs_fill: (user) => (fills ??= recordedFills(loadRecordedFills()))(user),
    docs_translate: (user) => (translations ??= recordedTranslations(loadRecordedTranslations()))(user),
    docs_hand_on: (user) => (handOns ??= recordedHandOns(loadRecordedHandOns()))(user),
    docs_comment_reply: (user) => (replies ??= recordedCommentReplies(loadRecordedCommentReplies()))(user),
    docs_proofread: (user) => (proofs ??= recordedProofs(loadRecordedProofs()))(user),
  });
}
