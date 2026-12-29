import type { RawHandOn, StructuredModel } from "@spector/brain";
import { passagesOf } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildDocsHandOnCases } from "../../scripts/features/docs-hand-on";
import { FEATURE_EVALS } from ".";
import { DocsHandOnCase, loadDocsHandOnCases, runDocsHandOnCase, scoreDocsHandOnCase, type HandOnExpected } from "./docs-hand-on";

/** The cases and their scoring, on answers written here, through the feature's own call and checks. What a document leaves to whom is a live run's to measure. */

const cases = loadDocsHandOnCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

type Item = RawHandOn["items"][number];
const answering = (items: readonly Item[]): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse({ items }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const WRITTEN = /[A-Z][a-z]+ \d{1,2}, \d{4}(?:,? (?:at|from) [\d:]+ [ap]\.m\.(?: to [\d:]+ [ap]\.m\.)?(?: [A-Z][a-z]+ Time)?)?/;
const SAID = /\b(?:by|on) [A-Z][a-z]+day(?: from .*pm| at [\d:]+)?/;
/** The right answer to a case, as a model would copy it out. */
const item = (c: DocsHandOnCase, want: HandOnExpected): Item => {
  const place = want.from === null ? undefined : passagesOf(c.content).find((p) => p.text.includes(want.from!));
  return {
    kind: want.kind,
    text: want.has.join(", ") || (want.kind === "time" ? "" : "Date in the order"),
    passages: place ? [place.index] : [],
    who: want.who,
    when: want.day === null ? null : ((SAID.exec(c.ask) ?? WRITTEN.exec(place!.text))![0] ?? null),
    hours: want.minutes === null ? null : /[\d.]+ (?:hours|minutes)|an hour and a half/.exec(c.ask)![0],
    event: want.event[0] ?? null,
    template: want.template === null ? null : c.templates.indexOf(want.template) + 1,
  };
};
const right = (id: string) => byId(id).expect.map((want) => item(byId(id), want));
const score = async (id: string, items: readonly Item[]) => scoreDocsHandOnCase(byId(id), await runDocsHandOnCase(byId(id), answering(items)));
const with0 = (id: string, over: Partial<Item>) => right(id).map((it, i) => (i ? it : { ...it, ...over }));

describe("the cases of work handed on from a document", () => {
  it("are the ones the script builds, each reviewed by construction", () => {
    expect(cases).toEqual(buildDocsHandOnCases().map((c) => DocsHandOnCase.parse(c)));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.every((c) => c.reviewed && c.labelBasis === "constructed")).toBe(true);
    expect(FEATURE_EVALS["docs-hand-on"]!.cases()).toHaveLength(21);
  });

  it.each(cases.map((c) => c.id))("%s passes on what was asked for, with its day worked out by code", async (id) => {
    expect(await score(id, right(id))).toMatchObject({ pass: true });
  });

  it("fail when something asked for is missing, and when something else is set up", async () => {
    for (const c of cases.filter((x) => x.expect.length)) expect((await score(c.id, right(c.id).slice(1))).pass, c.id).toBe(false);
    const keys: Item = { kind: "task", text: "Deliver the keys", passages: [2], who: null, when: null, hours: null, event: null, template: null };
    expect((await score("hand-on-our-tasks", [...right("hand-on-our-tasks"), keys])).why).toContain("not asked for: task “Deliver the keys”");
    expect((await score("hand-on-none-ours", [{ ...keys, passages: [0] }])).pass).toBe(false);
    expect((await score("hand-on-a-question", [{ ...keys, text: "Check the deadline to object" }])).pass).toBe(false);
  });

  it("fail on a day, a time, a person or a length nobody gave", async () => {
    expect((await score("hand-on-day-not-counted", with0("hand-on-day-not-counted", { text: "Produce the floor plans within fourteen days" }))).why).toContain("has “fourteen”");
    expect((await score("hand-on-hearing", with0("hand-on-hearing", { when: "May 11, 2027" }))).why).toContain("the time is null");
    expect((await score("hand-on-assign", with0("hand-on-assign", { who: null }))).why).toContain("it's for nobody, not Priya");
    expect((await score("hand-on-deadline", with0("hand-on-deadline", { event: "meeting" }))).why).toContain("it's called a meeting");
    expect((await score("hand-on-agreement", with0("hand-on-agreement", { template: 1 }))).why).toContain("Contingency fee agreement");
    expect((await score("hand-on-time", with0("hand-on-time", { hours: null }))).why).toContain("how long is null");
    expect((await score("hand-on-own-words", with0("hand-on-own-words", { text: "Send the insurance certificate for $900" }))).why).toContain("it brings in");
  });
});
