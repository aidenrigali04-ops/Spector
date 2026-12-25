import { zonedTime } from "@spector/core";
import { describe, expect, it } from "vitest";
import { readFunction } from "@/lib/smart/functions";
import { answerFor, isNote } from "./answers";
import { buildDemo } from "./data";
import { CASE_FILE, CASE_PAGES } from "./data/case-file";
import { dayName, workday } from "./dates";
import { daysOf } from "./office";
import { askedOf, asTyped, checkAsked, examplesOf, keptOf, namesHere, nowHere, sentenceFrom } from "./sentence";

const d = buildDemo("2026-12-22");
const lease = { id: "pier4lease", name: "Pier 4 lease (landlord’s draft)", part: null };

describe("a sentence the sample sends", () => {
  it("has its names as chips and reads the documents it names", () => {
    const a = asTyped("Email Elena Vasquez about the separation agreement", d);
    expect(a.question).toBe("Email Elena Vasquez about the Halden separation agreement");
    expect(a.chips?.map((c) => [c.kind, c.id])).toEqual([["client", "vasquez"], ["document", "separation"]]);
    expect(a.reads).toEqual([{ id: "separation", name: "Halden separation agreement", part: null }]);
    expect(a.writes).toBe(true);
    for (const c of a.chips!) expect(a.question.slice(c.at, c.at + c.label.length)).toBe(c.label);
  });

  it("goes on reading what the chat read last", () => {
    expect(asTyped("Who pays for the roof?", d, [lease]).reads).toEqual([lease]);
    expect(asTyped("Review the term sheet", d, [lease], true)).toMatchObject({ file: true, reads: [lease, { id: "termsheet" }] });
  });

  it("checks the citations of the document it names, else the one held, else what was typed", () => {
    expect(asTyped("Check the citations in our opposition brief", d, [lease], true).check).toBe("opposition");
    expect(asTyped("Check the citations", d, [lease], true).check).toBe("motion");
    expect(asTyped("Check the citations", d, [lease]).check).toBe("pier4lease");
    expect(asTyped("Check the citations", d).check).toBeNull();
    expect(asTyped("Check the citations in our opposition brief", d).reads).toBeUndefined();
  });

  it("says when it is research or a strategy", () => {
    expect(asTyped("Research whether a court can weigh a declaration", d).focus).toBe("research");
    expect(asTyped("Build a strategy for Vasquez v. Halden Foods", d)).toMatchObject({ focus: "strategy", chips: [{ kind: "matter", id: "halden" }] });
  });
});

describe("what the question box hands over", () => {
  it("is a question with what goes with it, the only file being the case PDF", () => {
    const plain = { text: "Who pays for the roof?", mode: "quick" as const, document: null, matterId: null };
    expect(askedOf(plain)).toEqual({ question: "Who pays for the roof?" });
    expect(askedOf({ ...plain, document: { name: CASE_FILE.name, text: "…" }, reads: [lease], focus: { kind: "research", jurisdiction: null } })).toEqual({ question: "Who pays for the roof?", file: true, reads: [lease], focus: "research" });
  });

  it("is a check of the PDF, of a document by its title, or of citations that were typed", () => {
    expect(checkAsked({ name: CASE_FILE.name, text: CASE_PAGES.join("\n\n"), mode: "quick" }, d)).toEqual({ question: "Check the citations in Coastline motion to dismiss.pdf", file: true, check: "motion" });
    const brief = d.docs.find((x) => x.id === "opposition")!.title;
    expect(checkAsked({ name: brief, text: "…", mode: "quick" }, d)).toMatchObject({ question: `Check the citations in ${brief}`, check: "opposition", chips: [{ id: "opposition" }] });
    expect(checkAsked({ name: `Supply agreement with Coastline Freight and ${brief}`, text: "…", mode: "quick" }, d).check).toBe("opposition");
    expect(checkAsked({ name: `Supply agreement with Coastline Freight and ${brief}`, text: "…", mode: "quick" }, d).chips).toMatchObject([{ id: "supply", at: 23 }, { id: "opposition", at: 67 }]);
    const typed = "Check Bell Atlantic Corp. v. Twombly, 550 U.S. 544, 570 (2007)";
    expect(checkAsked({ text: `${typed}\n`, mode: "quick" }, d)).toEqual({ question: typed, check: null });
  });

  it("goes on reading what a question read, and nothing after a check", () => {
    expect(keptOf({ question: "…", file: true, reads: [lease] })).toEqual({ reads: [lease], file: true });
    expect(keptOf({ question: "…", file: true, check: "motion" })).toEqual({ reads: [], file: false });
  });
});

describe.each(["2026-12-22", "2026-12-26", "2027-01-01", "2027-07-05", "2028-02-29"])("the sentences to try on %s", (today) => {
  const demo = buildDemo(today);
  const examples = examplesOf(demo);

  it("leave out a document the visitor has deleted", () => {
    expect(examples).toHaveLength(6);
    expect(examplesOf({ ...demo, docs: demo.docs.filter((x) => x.id !== "pier4lease") }).map((e) => e.fn)).toEqual(["citations", "message", "agreement", "conflicts", "event"]);
  });

  it("do what they say, one kind of thing each", () => {
    for (const e of examples) expect(readFunction(sentenceFrom(e.text, namesHere(demo), nowHere(demo))), e.text).toBe(e.fn);
    expect(new Set(examples.map((e) => e.fn)).size).toBe(examples.length);
  });

  it("fit on one line of the box, whatever day of the week it is", () => {
    for (const e of examples) expect(e.text.replace(/\b\w+day\b/, "Wednesday").length, e.text).toBeLessThanOrEqual(48);
  });

  it("ask for a time when the colleague is free", () => {
    const day = workday(today, 1);
    expect(examples.at(-1)!.text).toBe(`Book a call with Sam Reyes ${dayName(day)} at 4:30`);
    const [sam] = daysOf(demo, day, ["sam"], "America/New_York");
    const [from, to] = ["16:30", "17:00"].map((t) => zonedTime(day, t, "America/New_York"));
    expect(sam!.busy.filter((b) => b.from < to! && b.to > from!)).toEqual([]);
  });

  it("have an answer waiting where the chat answers them", () => {
    for (const e of examples) if (["citations", "review", "message"].includes(e.fn)) expect(isNote(answerFor(asTyped(e.text, demo), demo)), e.text).toBe(false);
  });
});
