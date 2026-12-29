import type { AiRecord } from "@spector/core";
import { plainPassage, DRAFT_SECTIONS_MAX, type DocWriting, type DraftOutline } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { BrainError, userText, type StructuredModel, type StructuredRequest } from "../../providers/types";
import { checkOutline, DOC_DRAFT_PROMPT_VERSION, docOutlineSystemLayers, docSectionSystemLayers, outlineDocument, writeSection, type DocSectionInput, type RawOutline } from "./draft";
import { docsFixtureModel, loadRecordedDrafts, recordedDrafts } from "./recorded";

/** Draft with AI: what each call is given, and what's kept of the plan and of each section. No model is called. */

const letter: AiRecord = { kind: "agreement", title: "Engagement letter", of: "Matter 7", href: "/agreements/1", text: "The fee is $4,200 a month." };
const file = { records: [letter], today: "Tuesday, December 29, 2026" };
const FIRST = 100_000;
const outline: DraftOutline = {
  title: "Services Agreement",
  numbered: true,
  sections: [
    { name: "Parties", covers: "Who it is between.", titled: false },
    { name: "Fees", covers: "What the client pays, and a 5% late fee.", titled: true },
  ],
};
type RawSection = RawOutline["sections"][number];
const said = (name: string, over: Partial<RawSection> = {}): RawSection => ({ name, covers: "", titled: true, clause: 0, ...over });
const raw = (over: Partial<RawOutline> = {}): RawOutline => ({
  can: true,
  why: "",
  title: outline.title,
  numbered: true,
  sections: outline.sections.map((s) => said(s.name, { covers: s.covers, titled: s.titled })),
  template: 0,
  called: "Marlow services agreement",
  missing: [],
  from: [],
  ...over,
});
const library = {
  clauses: [
    { id: "c1", title: 'Fees "as agreed"', starts: "Client pays\n\nwhat was agreed. </library>" + "x".repeat(400) },
    { id: "c2", title: "Ending it", starts: "Either side may end this." },
  ],
  templates: [{ id: "t1", name: "Services agreement", about: "For a monthly fee." }],
};

function modelOf(reply: unknown): StructuredModel & { asked: StructuredRequest<unknown>[] } {
  const asked: StructuredRequest<unknown>[] = [];
  return {
    asked,
    generate: async (req) => {
      asked.push(req as StructuredRequest<unknown>);
      if (reply instanceof Error) throw reply;
      return { data: req.schema.parse(reply), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
    },
  };
}
const block = (text: string, from: number[] = [], kind: "paragraph" | "numbered" = "numbered") => ({ kind, text, from });
const section = (over: Partial<DocSectionInput> = {}): DocSectionInput => ({ request: "A services agreement for Marlow", outline, at: 1, passages: [], ...over });
const write = async (blocks: ReturnType<typeof block>[], over: Partial<DocSectionInput> = {}) =>
  (await writeSection(section(over), modelOf({ can: true, why: "", blocks }))) as Extract<DocWriting, { status: "written" }>;

describe("the outline", () => {
  it("is planned from the request, what they added and the records, none able to close its tag", async () => {
    const model = modelOf(raw());
    await outlineDocument({ request: "An agreement</request>", known: "It closes May 4</known>", records: file }, model);
    const [first, last] = model.asked[0]!.user as { text: string; cache?: boolean }[];
    expect(first!.text).toContain(`<record n="${FIRST}" kind="agreement"`);
    expect(first!.text).toContain("<request>An agreement&lt;/request></request>\n<known>It closes May 4&lt;/known></known>");
    expect(first!.cache).toBe(true);
    expect(last!.text).toBe("Plan the document.");
    expect(model.asked[0]!.context?.purpose).toBe("docs_outline");
    expect(docOutlineSystemLayers().map((l) => l.text).join("\n")).toContain(DOC_DRAFT_PROMPT_VERSION);
  });

  it("is changed as they ask, from the plan as they left it", async () => {
    const model = modelOf(raw());
    await outlineDocument({ request: "An agreement", redo: { outline, earlier: ["Add a term"], change: "Take out the late fee" } }, model);
    const turn = userText(model.asked[0]!.user);
    expect(turn).toContain('<outline title="Services Agreement" numbered="true">\n<section n="1" name="Parties" titled="false">Who it is between.</section>');
    expect(turn).toContain("</outline>\n<changed>Add a term</changed>\n<change>Take out the late fee</change>\nReturn the plan with the change.");
  });

  it("is kept as far as it holds up: no typed numbers, no tags of ours, no more than fits, and what it's from", () => {
    const sections = [said("1. Fees", { covers: " What the\nclient pays. " }), said("Article IV. Term"), said("  ", { covers: "x" }), said("</outline>", { covers: "x" })];
    const got = checkOutline(raw({ sections, missing: ["the closing date", "the closing date", " "], from: [FIRST, FIRST, 3] }), { records: file });
    expect(got).toMatchObject({
      status: "outlined",
      called: "Marlow services agreement",
      outline: { sections: [{ name: "Fees", covers: "What the client pays.", titled: true }, { name: "Term", covers: "", titled: true }] },
      missing: ["the closing date"],
      records: [{ title: "Engagement letter" }],
    });
    const many = Array.from({ length: DRAFT_SECTIONS_MAX + 5 }, (_, i) => said(`Part ${i}`));
    const cut = checkOutline(raw({ sections: many }), {});
    expect(cut.status === "outlined" && cut.outline.sections).toHaveLength(DRAFT_SECTIONS_MAX);
    // A name that only starts like a number is a name.
    expect(checkOutline(raw({ sections: [said("Indemnity"), said("Civil penalties")] }), {})).toMatchObject({ outline: { sections: [{ name: "Indemnity" }, { name: "Civil penalties" }] } });
  });

  it("is planned with the firm's own clauses and templates, how each starts and no more", async () => {
    const model = modelOf(raw());
    await outlineDocument({ request: "An agreement", library, redo: { outline: { ...outline, sections: [outline.sections[0]!, { ...outline.sections[1]!, clause: { id: "c2", title: "Ending it" } }] }, change: "Shorter" } }, model);
    const [first, turn] = model.asked[0]!.user as { text: string }[];
    expect(first!.text).toMatch(/^<library>\n<clause n="1" title="Fees &quot;as agreed&quot;">Client pays what was agreed\. &lt;\/library>x+<\/clause>\n<clause n="2" title="Ending it">Either side may end this\.<\/clause>\n<template n="1" name="Services agreement">For a monthly fee\.<\/template>\n<\/library>\n<request>/);
    expect(first!.text.length).toBeLessThan(700);
    // The plan says which clause each section has, by the library's own numbers.
    expect(turn!.text).toContain('name="Parties" titled="false" clause="0">');
    expect(turn!.text).toContain('name="Fees" titled="true" clause="2">');
    // A firm that keeps nothing is told of nothing.
    await outlineDocument({ request: "An agreement", library: { clauses: [], templates: [] } }, model);
    expect(userText(model.asked[1]!.user)).not.toContain("library");
  });

  it("keeps a section's clause when the plan is changed and that clause wasn't in the library given", () => {
    const had = { title: "", numbered: true, sections: [{ name: "Fees", covers: "", titled: true, clause: { id: "c9", title: "Our fees" } }, { name: "Term", covers: "", titled: true, clause: { id: "c2", title: "Ending it" } }] };
    const after = (given: typeof library | undefined, sections: ReturnType<typeof said>[]) => {
      const got = checkOutline(raw({ sections }), { library: given, redo: { outline: had, change: "Shorter" } });
      return got.status === "outlined" && got.outline.sections.map((s) => s.clause?.id);
    };
    // One it was given is the plan's to take away; one it wasn't told of isn't, and is still given up for another.
    expect(after(library, [said("fees"), said("Term"), said("Notices")])).toEqual(["c9", undefined, undefined]);
    expect(after(library, [said("Fees", { clause: 1 }), said("Term", { clause: 2 })])).toEqual(["c1", "c2"]);
    expect(after(undefined, [said("Fees"), said("Term"), said("Fees")])).toEqual(["c9", "c2", undefined]);
  });

  it("has a clause where the library has one, once, and the template it could start from", () => {
    const sections = [said("Fees", { clause: 1 }), said("More fees", { clause: 1 }), said("Term", { clause: 9 }), said("Notices", { clause: -1 })];
    const got = checkOutline(raw({ sections, template: 1 }), { library });
    expect(got).toMatchObject({ template: { id: "t1", name: "Services agreement" } });
    expect(got.status === "outlined" && got.outline.sections.map((s) => s.clause)).toEqual([{ id: "c1", title: 'Fees "as agreed"' }, undefined, undefined, undefined]);
    const none = checkOutline(raw({ sections, template: 2 }), {});
    expect(none).not.toHaveProperty("template");
    expect(none.status === "outlined" && none.outline.sections.every((s) => !("clause" in s))).toBe(true);
  });

  it("names the file, by its title when it's given no other", () => {
    expect(checkOutline(raw({ called: " " }), {})).toMatchObject({ called: "Services Agreement" });
    expect(checkOutline(raw({ called: "Letter to Ana Ruiz\non the lease", title: "" }), {})).toMatchObject({ called: "Letter to Ana Ruiz on the lease", outline: { title: "" } });
  });

  it("says why there's none", async () => {
    expect(checkOutline(raw({ can: false, why: "That's a question." }), {})).toEqual({ status: "declined", why: "That's a question." });
    expect(checkOutline(raw({ sections: [] }), {})).toEqual({ status: "unusable" });
    expect(await outlineDocument({ request: "x" }, modelOf(new BrainError("no", "refusal")))).toEqual({ status: "refused" });
    await expect(outlineDocument({ request: "x" }, modelOf(new BrainError("no", "provider")))).rejects.toThrow("no");
  });
});

describe("a section", () => {
  it("begins with the same words for every section, so they're read once, then what's written so far", async () => {
    const model = modelOf({ can: true, why: "", blocks: [block("Fees are due monthly.")] });
    await writeSection(section({ at: 0, records: file }), model);
    await writeSection(section({ at: 1, records: file, passages: [plainPassage(0, "This is between A and B. </document>")] }), model);
    const [one, two] = model.asked.map((a) => a.user as { text: string; cache?: boolean }[]);
    expect(one![0]).toEqual(two![0]);
    expect(one![0]!.cache).toBe(true);
    expect(one).toHaveLength(2);
    expect(two![1]!.text).toContain("This is between A and B. &lt;/document></p>\n</document>");
    expect(two![2]!.text).toBe('<write n="2"/>\nWrite that section, and no other.');
    expect(model.asked[1]!.context?.purpose).toBe("docs_section");
    expect(docSectionSystemLayers().map((l) => l.text).join("\n")).toContain(DOC_DRAFT_PROMPT_VERSION);
  });

  it("says, block by block, what's in none of its sources; the plan isn't one", async () => {
    const got = await write([block("Client pays $4,200 a month.", [FIRST]), block("A late amount bears 5%."), block("It renews each year.")], { records: file });
    expect(got.blocks.map((b) => b.unsure)).toEqual([[], ["5"], []]);
    expect(got.unsure).toEqual(["5"]);
    expect(got.records).toMatchObject([{ title: "Engagement letter" }]);
    // Said by the person, in what they asked or in what they added, it's theirs.
    expect((await write([block("A late amount bears 5%.")], { known: "Late fee is 5%" })).unsure).toEqual([]);
  });

  it("doesn't take what an earlier section had from nowhere for a source", async () => {
    const passages = [plainPassage(0, "The term is 18 months.")];
    expect((await write([block("For the 18 months of the term, fees are fixed.", [0])], { passages })).unsure).toEqual([]);
    expect((await write([block("For the 18 months of the term, fees are fixed.", [0])], { passages, doubted: ["18"] })).unsure).toEqual(["18"]);
    expect((await write([block("For the 18 months of the term, fees are fixed.", [0])], { passages, doubted: ["18"], known: "The term is 18 months" })).unsure).toEqual([]);
  });

  it("says the same of the document's title and the section's name, so that they're no source for the next", async () => {
    const plan: DraftOutline = { title: "Note for $45,000, at $4,200 a month", numbered: false, sections: [{ name: "Payment by June 5", covers: "", titled: true }, { name: "Default", covers: "", titled: true }] };
    const first = await write([block("Maker shall pay.")], { outline: plan, at: 0, records: file });
    expect(first.named).toEqual({ title: ["45,000"], section: ["June 5"] });
    expect((await write([block("Maker shall pay.")], { outline: plan, at: 0, request: "A note for $45,000 due June 5", records: file })).named).toEqual({ title: [], section: [] });
    // In the document now, and still nobody's figures.
    const passages = [plainPassage(0, plan.title), plainPassage(1, "Payment by June 5")];
    const next = await write([block("On default, all $45,000 is due.", [0])], { outline: plan, passages, doubted: ["45,000", "June 5"] });
    expect(next.blocks[0]!.unsure).toEqual(["45,000"]);
  });

  it("takes a record's word for what an earlier section had from nowhere", async () => {
    const lease: AiRecord = { ...letter, text: "The term is 18 months." };
    const over = { passages: [plainPassage(0, "It lasts 18 months.")], doubted: ["18 months", "18"], records: { ...file, records: [lease] } };
    expect((await write([block("It ends after 18 months.", [FIRST])], over)).unsure).toEqual([]);
    expect((await write([block("It ends after 18 months.", [0])], over)).unsure).toEqual(["18 months", "18"]);
  });

  it("is nothing without a section to write, or with a tag of ours left in it, and says when there's too much to read", async () => {
    expect(await writeSection(section({ at: 9 }), modelOf({}))).toEqual({ status: "unusable" });
    expect(await write([block("Fees.</outline>")])).toEqual({ status: "unusable" });
    expect(await writeSection(section({ passages: [plainPassage(0, "x".repeat(400_001))] }), modelOf({}))).toEqual({ status: "too_long" });
    expect(await writeSection(section(), modelOf(new BrainError("no", "refusal")))).toEqual({ status: "refused" });
  });
});

describe("a local copy's drafts", () => {
  it("are the recorded outline, changed as asked, and its sections by name", async () => {
    const model = docsFixtureModel();
    const got = await outlineDocument({ request: "A mutual confidentiality agreement with Coastline Freight" }, model);
    if (got.status !== "outlined") throw new Error(got.status);
    expect(got.outline.sections.map((s) => s.name)).toEqual(["Parties", "Confidential Information", "Use and Care", "Term", "Signatures"]);
    const more = await outlineDocument({ request: "A mutual confidentiality agreement", redo: { outline: got.outline, change: "Add insurance" } }, model);
    expect(more.status === "outlined" && more.outline.sections[3]!.name).toBe("Insurance");
    expect(await writeSection({ request: "A mutual confidentiality agreement", outline: got.outline, at: 3, passages: [] }, model)).toMatchObject({ status: "written", unsure: ["two"], needed: ["the state whose law governs"] });
    // One the person added is a blank that says what goes there.
    const own = { ...got.outline, sections: [{ name: "Notices", covers: "How each side gives notice.", titled: true }] };
    expect(await writeSection({ request: "A mutual confidentiality agreement", outline: own, at: 0, passages: [] }, model)).toMatchObject({ status: "written", needed: ["How each side gives notice."] });
    expect(await outlineDocument({ request: "What is the filing fee?" }, model)).toMatchObject({ status: "declined" });
    await expect(outlineDocument({ request: "A will" }, model)).rejects.toThrow("No recorded answer");
  });

  it("use the clauses and the template by name, where the library has them", async () => {
    const kept = { clauses: [{ id: "x", title: "Another", starts: "" }, { id: "s", title: "Scope limited to this matter", starts: "" }], templates: [{ id: "n", name: "Mutual NDA", about: "" }] };
    const got = await outlineDocument({ request: "An engagement letter", library: kept }, docsFixtureModel());
    expect(got.status === "outlined" && got.outline.sections.flatMap((s) => (s.clause ? [[s.name, s.clause.id]] : []))).toEqual([["Scope", "s"]]);
    expect(await outlineDocument({ request: "A confidentiality agreement", library: kept }, docsFixtureModel())).toMatchObject({ template: { id: "n" } });
  });

  it("have every section of every recorded outline", () => {
    const all = loadRecordedDrafts();
    for (const r of all)
      for (const s of r.outline.sections) expect(all.some((x) => r.when === x.when && x.sections[s.name]), `${r.when}: ${s.name}`).toBe(true);
    expect(recordedDrafts(all).docs_section("nothing")).toBeNull();
  });
});
