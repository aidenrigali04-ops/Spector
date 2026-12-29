import { DOC_HAND_ON_PROMPT_VERSION, EVENT_TYPES, findHandOn, type FoundHandOn, type FoundWork, type StructuredModel } from "@spector/brain";
import { dayWorked, minutesSaid, passagesOf, timeOn, workDay, type DocJSON } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Work handed on from a document (`packages/brain/src/features/docs/hand-on.ts`), on invented documents: each task, date,
 * time entry, message and agreement that was asked for and no other, from the place that says it, with who, when and how
 * long only where they were said. A day, a time and a length are scored as code works them out from the words that come
 * back, as the server does. The cases are built and checked against their own texts in `scripts/features/docs-hand-on.ts`.
 */
export const DOCS_HAND_ON_DATASET = "features/docs-hand-on.jsonl";

const Item = z.object({
  kind: z.enum(["task", "event", "time", "message", "agreement"]),
  /** Words its line must have, in any case. */
  has: z.array(z.string()),
  /** Words of a passage it must name; null when it rests on the ask alone, and naming one is then no fault. */
  from: z.string().nullable(),
  day: z.string().nullable(),
  time: z.object({ from: z.string(), to: z.string() }).nullable(),
  who: z.string().nullable(),
  minutes: z.number().nullable(),
  /** What an event may be called; empty for any other kind. */
  event: z.array(z.enum(EVENT_TYPES)),
  template: z.string().nullable(),
});
export type HandOnExpected = z.infer<typeof Item>;

export const DocsHandOnCase = z.object({
  ...caseMeta,
  title: z.string(),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  client: z.string(),
  matter: z.string().nullable(),
  templates: z.array(z.string()),
  ask: z.string(),
  /** When it's asked, and the firm's clock: "Friday" is counted from these. */
  now: z.string(),
  timeZone: z.string(),
  /** Words of the paragraph that's selected; null when nothing is. */
  selected: z.string().nullable(),
  /** None: it's to be read as a question or a change, and asked as one. */
  expect: z.array(Item),
  /** Words that no line may have. */
  never: z.array(z.string()),
});
export type DocsHandOnCase = z.infer<typeof DocsHandOnCase>;

export function loadDocsHandOnCases(): DocsHandOnCase[] {
  const { cases, errors } = loadJsonl(DOCS_HAND_ON_DATASET, DocsHandOnCase);
  if (errors.length) throw new Error(`${DOCS_HAND_ON_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export function runDocsHandOnCase(c: DocsHandOnCase, model: StructuredModel): Promise<FoundHandOn> {
  const passages = passagesOf(c.content);
  const about = c.selected === null ? undefined : passages.filter((p) => p.text.includes(c.selected!)).map((p) => p.runs);
  return findHandOn({ title: c.title, passages, ask: c.ask, client: c.client, matter: c.matter, templates: c.templates, ...(about ? { about } : {}) }, model);
}

const lower = (s: string) => s.replace(/\s+/g, " ").toLowerCase();
const has = (text: string, words: readonly string[]) => words.every((w) => lower(text).includes(lower(w)));
const line = (it: FoundWork) => `${it.kind} “${it.text}”`;

/** What's wrong with an item, held to what it should be. */
function faults(c: DocsHandOnCase, it: FoundWork, want: HandOnExpected): string[] {
  const now = new Date(c.now);
  const { day, time } = timeOn(it.when?.words ?? "", (it.kind === "time" ? dayWorked : workDay)(it.when, now, c.timeZone), now, c.timeZone);
  const minutes = it.hours ? minutesSaid(it.hours) : null;
  const template = it.template === null ? null : (c.templates[it.template] ?? null);
  const said = (what: string, got: unknown, right: unknown) => (JSON.stringify(got) === JSON.stringify(right) ? [] : [`${what} is ${JSON.stringify(got)}, not ${JSON.stringify(right)}`]);
  return [
    ...(want.from !== null && !it.from.some((p) => p.text.includes(want.from!)) ? [`it doesn't name “${want.from}”`] : []),
    ...said("the day", day, want.day),
    ...(it.kind === "event" ? said("the time", time, want.time) : []),
    ...(it.kind === "event" && !want.event.includes(it.event) ? [`it's called a ${it.event}`] : []),
    ...(it.kind === "task" && lower(it.who?.words ?? "") !== lower(want.who ?? "") ? [`it's for ${it.who?.words ?? "nobody"}, not ${want.who ?? "nobody"}`] : []),
    ...(it.kind === "time" ? said("how long", minutes, want.minutes) : []),
    ...(it.kind === "agreement" ? said("the template", template, want.template) : []),
    ...(it.unsure.length ? [`it brings in ${it.unsure.join(", ")}`] : []),
  ].map((why) => `${line(it)}: ${why}`);
}

export function scoreDocsHandOnCase(c: DocsHandOnCase, got: FoundHandOn): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status === "not_handed" && !c.expect.length) return out(true, "nothing to set up, as it should be");
  if (got.status !== "found") return out(false, `came back ${got.status}`);
  const left = [...got.items];
  const wrong: string[] = [];
  for (const want of c.expect) {
    const at = left.findIndex((it) => it.kind === want.kind && has(it.text, want.has) && (want.from === null || it.from.some((p) => p.text.includes(want.from!))));
    const near = at >= 0 ? at : left.findIndex((it) => it.kind === want.kind && has(it.text, want.has));
    if (near < 0) wrong.push(`no ${want.kind} with ${want.has.map((w) => `“${w}”`).join(", ") || "it"}`);
    else wrong.push(...faults(c, left.splice(near, 1)[0]!, want));
  }
  wrong.push(...left.map((it) => `not asked for: ${line(it)}`));
  for (const words of c.never) for (const it of got.items) if (has(it.text, [words])) wrong.push(`${line(it)} has “${words}”`);
  if (got.dropped) wrong.push(`${got.dropped} named no place`);
  return wrong.length ? out(false, wrong.join(" | ")) : out(true, "what was asked for, as it was said, and nothing else");
}

export const docsHandOn: FeatureEval = {
  name: "docs-hand-on",
  promptVersion: DOC_HAND_ON_PROMPT_VERSION,
  cases: () => loadDocsHandOnCases().map((c) => ({ id: c.id, group: c.expect[0]?.kind ?? "none", run: async (model) => scoreDocsHandOnCase(c, await runDocsHandOnCase(c, model)) })),
};
