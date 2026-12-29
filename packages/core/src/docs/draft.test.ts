import { describe, expect, it } from "vitest";
import { clauseFromDocs, DRAFTED, draftedDoubts, draftedLeft, draftedOf, draftedSection, draftTitle, numberDocument, withoutDrafted, type DocJSON } from "./index";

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

describe("a drafted section", () => {
  it("is its heading and its blocks, every paragraph marked, with what to check in it", () => {
    const out = draftedSection(section, blocks, false);
    expect(out.map((n) => n.type)).toEqual(["heading", "orderedList", "heading", "paragraph"]);
    expect(out[0]).toEqual({ type: "heading", attrs: { level: 2, [DRAFTED]: [] }, content: [{ type: "text", text: "Fees" }] });
    expect(out[2]!.attrs).toMatchObject({ level: 3 });
    const items = out[1]!.content!;
    expect(items.map((i) => i.content![0]!.attrs)).toEqual([{ [DRAFTED]: ["$4,200"] }, { [DRAFTED]: [] }]);
    // The bullet goes under the clause before it, and is marked too.
    expect(items[1]!.content![1]!.content![0]!.content![0]).toMatchObject({ attrs: { [DRAFTED]: [] } });
    expect(draftedLeft({ type: "doc", content: out })).toEqual({ paragraphs: 6, toCheck: 1 });
  });

  it("counts on from its heading when the document is numbered, and has no heading when the outline says so", () => {
    const content = [...draftTitle("Services Agreement"), ...draftedSection(section, blocks.slice(0, 2), true), ...draftedSection({ ...section, name: "Term" }, [{ kind: "numbered", text: "One year." }], true)];
    const labels = numberDocument({ type: "doc", attrs: { headingNumbering: "legal" }, content }).map((b) => b.label);
    expect(labels).toEqual(["1.", "1.1", "1.2", "2.", "2.1"]);
    expect(draftedSection({ ...section, name: "Opening", titled: false }, [{ kind: "paragraph", text: "Dear Ms. Cole:" }], false).map(words)).toEqual(["Dear Ms. Cole:"]);
  });
});

describe("the mark", () => {
  it("is a list of what to check, and nothing else is one", () => {
    expect(draftedOf([])).toEqual([]);
    expect(draftedOf(["45", 3])).toEqual(["45"]);
    for (const value of [null, undefined, true, "45", {}]) expect(draftedOf(value)).toBeNull();
  });

  it("doesn't count an empty line, and goes when it's kept or saved as a clause", () => {
    const drafted = draftedSection(section, blocks, false);
    expect(draftedLeft({ type: "doc", content: [{ type: "paragraph", attrs: { [DRAFTED]: [] } }, { type: "paragraph", content: [{ type: "text", text: "Mine." }] }] })).toEqual({ paragraphs: 0, toCheck: 0 });
    expect(draftedLeft(withoutDrafted({ type: "doc", content: drafted }))).toEqual({ paragraphs: 0, toCheck: 0 });
    expect(withoutDrafted(drafted[0]!)).toEqual({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Fees" }] });
    expect(JSON.stringify(clauseFromDocs(drafted))).not.toContain(DRAFTED);
    const mine: DocJSON = { type: "paragraph", content: [{ type: "text", text: "Mine." }] };
    expect(withoutDrafted(mine)).toEqual(mine);
  });

  it("says each thing still to check once, so what it writes next isn't built on it", () => {
    const twice = draftedSection(section, [...blocks, { kind: "paragraph", text: "Net 45, then $4,200.", unsure: ["45", "$4,200"] }], false);
    expect(draftedDoubts({ type: "doc", content: twice })).toEqual(["$4,200", "45"]);
    expect(draftedDoubts(withoutDrafted({ type: "doc", content: twice }))).toEqual([]);
  });
});
