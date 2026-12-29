import { describe, expect, it } from "vitest";
import { clauseFromDocs, clauseSection, DRAFT_ID, DRAFTED, draftedDoubts, draftedLeft, draftedOf, draftedSection, draftTitle, mergeFieldLabel, numberDocument, unfinishedIn, withoutDrafted, type DocJSON } from "./index";

/** Draft with AI: a section as the document's own blocks, and the mark on what nobody has read yet. */

const words = (node: DocJSON): string => (node.text ?? "") + (node.content ?? []).map(words).join("");
const section = { name: "Fees", covers: "What the client pays.", titled: true };
const blocks = [
  { kind: "numbered" as const, text: "Client pays $4,200 a month.", unsure: ["$4,200"] },
  { kind: "numbered" as const, text: "Invoices are due on receipt." },
  { kind: "bullet" as const, text: "by wire" },
  { kind: "heading" as const, text: "Late fees" },
  { kind: "paragraph" as const, text: "None." },
];

const plain = { numbered: false, id: "d1" };
const legal = { numbered: true, id: "d1" };

describe("a drafted section", () => {
  it("is its heading and its blocks, every paragraph marked, with what to check in it", () => {
    const out = draftedSection(section, blocks, plain);
    expect(out.map((n) => n.type)).toEqual(["heading", "orderedList", "heading", "paragraph"]);
    expect(out[0]).toEqual({ type: "heading", attrs: { level: 2, [DRAFTED]: [], [DRAFT_ID]: "d1" }, content: [{ type: "text", text: "Fees" }] });
    expect(out[2]!.attrs).toMatchObject({ level: 3 });
    const items = out[1]!.content!;
    expect(items.map((i) => i.content![0]!.attrs)).toEqual([{ [DRAFTED]: ["$4,200"], [DRAFT_ID]: "d1" }, { [DRAFTED]: [], [DRAFT_ID]: "d1" }]);
    // The bullet goes under the clause before it, and is marked too.
    expect(items[1]!.content![1]!.content![0]!.content![0]).toMatchObject({ attrs: { [DRAFTED]: [] } });
    expect(draftedLeft({ type: "doc", content: out })).toEqual({ paragraphs: 6, toCheck: 1 });
  });

  it("counts on from its heading when the document is numbered, and has no heading when the outline says so", () => {
    const content = [...draftTitle("Services Agreement", "d1"), ...draftedSection(section, blocks.slice(0, 2), legal), ...draftedSection({ ...section, name: "Term" }, [{ kind: "numbered", text: "One year." }], legal)];
    const labels = numberDocument({ type: "doc", attrs: { headingNumbering: "legal" }, content }).map((b) => b.label);
    expect(labels).toEqual(["1.", "1.1", "1.2", "2.", "2.1"]);
    expect(draftedSection({ ...section, name: "Opening", titled: false }, [{ kind: "paragraph", text: "Dear Ms. Cole:" }], plain).map(words)).toEqual(["Dear Ms. Cole:"]);
  });
});

describe("a section that's a clause of the library", () => {
  const p = (text: string): DocJSON => ({ type: "paragraph", content: [{ type: "text", text }] });
  const h = (level: number, text: string): DocJSON => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
  const items = (type: string, ...texts: string[]): DocJSON => ({ type, content: texts.map((t) => ({ type: "listItem", content: [p(t)] })) });
  const labels = (content: DocJSON[]) => numberDocument({ type: "doc", attrs: { headingNumbering: "legal" }, content }).map((b) => b.label);

  it("is its own heading and words, at the outline's level, every paragraph marked", () => {
    const clause = [h(3, "Our fees"), p("Billed monthly."), h(3, "Late"), items("bulletList", "by wire")];
    const out = clauseSection(section, clause, plain);
    expect(out.map((n) => [n.type, n.attrs?.level])).toEqual([["heading", 2], ["paragraph", undefined], ["heading", 2], ["bulletList", undefined]]);
    expect(out.map(words)).toEqual(clause.map(words));
    expect(draftedLeft({ type: "doc", content: out })).toEqual({ paragraphs: 4, toCheck: 0 });
    expect(out[0]!.attrs).toMatchObject({ [DRAFTED]: [], [DRAFT_ID]: "d1" });
  });

  it("has the section's name over it when it has no heading, and none when the outline gives none", () => {
    expect(clauseSection(section, [p("Billed monthly."), h(1, "Late")], plain).map((n) => [words(n), n.attrs?.level])).toEqual([["Fees", 2], ["Billed monthly.", undefined], ["Late", 3]]);
    expect(clauseSection({ ...section, titled: false }, [p("Billed monthly.")], plain).map(words)).toEqual(["Billed monthly."]);
  });

  it("counts with the rest of a numbered document: its paragraphs are clauses, and a list goes under the one before it", () => {
    const clause = [h(2, "Fees"), p("Billed monthly, for:"), items("orderedList", "time", "costs"), p("Due on receipt.")];
    const out = clauseSection(section, clause, legal);
    expect(labels(out)).toEqual(["1.", "1.1", "(a)", "(b)", "1.2"]);
    expect(out.map(words).join("")).toBe(clause.map(words).join(""));
    // One saved from a numbered document already, and a table, which stays as it is.
    expect(labels(clauseSection(section, [items("orderedList", "Billed monthly.", "Due on receipt.")], legal))).toEqual(["1.", "1.1", "1.2"]);
    const table: DocJSON = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p("$400")] }] }] };
    expect(clauseSection(section, [p("As below."), table, p("Due on receipt.")], legal).map((n) => n.type)).toEqual(["heading", "orderedList", "table", "orderedList"]);
  });
});

describe("a clause's numbers", () => {
  const p = (text: string): DocJSON => ({ type: "paragraph", content: [{ type: "text", text }] });
  const h = (text: string): DocJSON => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
  const drawn = (content: DocJSON[]) => numberDocument({ type: "doc", attrs: { headingNumbering: "legal" }, content }).map((b) => b.label);

  it("are for what's under a heading: an opening or a signature block has none", () => {
    const out = clauseSection({ ...section, titled: false }, [p("IN WITNESS WHEREOF, the parties sign."), p("By: ____"), h("Exhibits"), p("As attached.")], legal);
    expect(out.map((n) => n.type)).toEqual(["paragraph", "paragraph", "heading", "orderedList"]);
    expect(drawn(out)).toEqual(["1.", "1.1"]);
  });

  it("aren't drawn beside those typed in it, and one typed before its heading gives way", () => {
    const out = clauseSection(section, [h("4. Confidentiality"), p("4.1 The Recipient keeps it secret."), p("(a) keep it safe.")], legal);
    expect(out.map(words)).toEqual(["Confidentiality", "4.1 The Recipient keeps it secret.", "(a) keep it safe."]);
    expect(drawn(out)).toEqual(["1."]);
    // Where the document draws none, its own stays.
    expect(words(clauseSection(section, [h("4. Confidentiality"), p("Kept secret.")], plain)[0]!)).toBe("4. Confidentiality");
  });
});

describe("the document's title and a section's name", () => {
  it("say what in them nothing gives, as a paragraph does", () => {
    const title = draftTitle("Note for $45,000", "d1", ["$45,000"]);
    const named = draftedSection({ ...section, name: "Payment by June 5" }, blocks.slice(0, 1), { ...plain, unsure: ["June 5"] });
    expect(named[0]!.attrs).toEqual({ level: 2, [DRAFTED]: ["June 5"], [DRAFT_ID]: "d1" });
    expect(draftedDoubts({ type: "doc", content: [...title, ...named] })).toEqual(["$45,000", "June 5", "$4,200"]);
    // Over a clause too: its name is the outline's, and its words are the library's.
    const over = clauseSection({ ...section, name: "Payment by June 5" }, [{ type: "paragraph", content: [{ type: "text", text: "Billed monthly." }] }], { ...plain, unsure: ["June 5"] });
    expect(over.map((n) => n.attrs?.[DRAFTED])).toEqual([["June 5"], []]);
  });
});

describe("the mark", () => {
  it("is a list of what to check, and nothing else is one", () => {
    expect(draftedOf([])).toEqual([]);
    expect(draftedOf(["45", 3])).toEqual(["45"]);
    for (const value of [null, undefined, true, "45", {}]) expect(draftedOf(value)).toBeNull();
  });

  it("doesn't count an empty line, and goes when it's kept or saved as a clause", () => {
    const drafted = draftedSection(section, blocks, plain);
    expect(draftedLeft({ type: "doc", content: [{ type: "paragraph", attrs: { [DRAFTED]: [] } }, { type: "paragraph", content: [{ type: "text", text: "Mine." }] }] })).toEqual({ paragraphs: 0, toCheck: 0 });
    expect(draftedLeft(withoutDrafted({ type: "doc", content: drafted }))).toEqual({ paragraphs: 0, toCheck: 0 });
    expect(withoutDrafted(drafted[0]!)).toEqual({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Fees" }] });
    expect(JSON.stringify(clauseFromDocs(drafted))).not.toContain(DRAFTED);
    const mine: DocJSON = { type: "paragraph", content: [{ type: "text", text: "Mine." }] };
    expect(withoutDrafted(mine)).toEqual(mine);
  });

  it("says each thing still to check once, so what it writes next isn't built on it", () => {
    const twice = draftedSection(section, [...blocks, { kind: "paragraph", text: "Net 45, then $4,200.", unsure: ["45", "$4,200"] }], plain);
    expect(draftedDoubts({ type: "doc", content: twice })).toEqual(["$4,200", "45"]);
    expect(draftedDoubts(withoutDrafted({ type: "doc", content: twice }))).toEqual([]);
  });
});

describe("what's left before it goes to anyone", () => {
  const line = (text: string, over: Partial<DocJSON> = {}): DocJSON => ({ type: "paragraph", content: [{ type: "text", text }], ...over });
  const doc = (...content: DocJSON[]): DocJSON => ({ type: "doc", content });

  it("is what nobody has read, and every blank, in order", () => {
    const out = unfinishedIn(doc(...draftedSection(section, blocks, plain), line("Between [NEEDED: the other party] and us, by [NEEDED: the closing date]."), line("[AUTHORITY NEEDED: the notice rule] [NEEDED: the other party]")));
    expect(out).toEqual({ paragraphs: 6, toCheck: 1, blanks: ["the other party", "the closing date", "the notice rule", "the other party"] });
  });

  it("reads a blank through its formatting, and in a footnote", () => {
    const split: DocJSON = { type: "paragraph", content: [{ type: "text", text: "[NEEDED: the " }, { type: "text", text: "closing", marks: [{ type: "bold" }] }, { type: "text", text: " date]" }] };
    const noted: DocJSON = { type: "paragraph", content: [{ type: "text", text: "Paid." }, { type: "footnote", content: [{ type: "text", text: "See [NEEDED: the exhibit]." }] }] };
    expect(unfinishedIn(doc(split, noted))?.blanks).toEqual(["the closing date", "the exhibit"]);
  });

  it("counts the merge fields nothing filled, after the blanks", () => {
    const field = (key: string): DocJSON => ({ type: "mergeField", attrs: { key } });
    expect(unfinishedIn(doc({ type: "paragraph", content: [field("Fee.HourlyRate"), { type: "text", text: " by [NEEDED: a date]" }] }))?.blanks).toEqual(["a date", mergeFieldLabel("Fee.HourlyRate")]);
  });

  it("leaves out a blank that's only suggested, and is nothing for a finished document", () => {
    const suggested: DocJSON = { type: "paragraph", content: [{ type: "text", text: "Paid" }, { type: "text", text: " by [NEEDED: the date]", marks: [{ type: "insertion", attrs: { id: "s1" } }] }] };
    const field: DocJSON = { type: "paragraph", content: [{ type: "mergeField", attrs: { key: "Fee.HourlyRate" }, marks: [{ type: "insertion", attrs: { id: "s2" } }] }] };
    expect(unfinishedIn(doc(suggested, field, line("All of it is a person's own.")))).toBeNull();
  });
});
