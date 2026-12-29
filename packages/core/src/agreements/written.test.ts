import { describe, expect, it } from "vitest";
import { checkAgreementBody } from "./body";
import { FEE_TABLE } from "./fee-table";
import { markupToDoc } from "./markup";
import { clauseLines, headingLevelAt, writtenNodes } from "./written";

/* New text for an agreement: Spector's as the agreement's own blocks, and a library clause's as lines. */

describe("a library clause as lines", () => {
  it("reads as it will in this agreement: values filled in, fields as whose they are, lists as items", () => {
    const doc = markupToDoc("## Fees for {{Client.Name}}\n\nYou pay **{{Fee.HourlyRate}}** an hour.\n\n- Monthly\n- In arrears\n\n1. First\n2. Second\n\nInitials: [[initials:client]]");
    expect(clauseLines(doc, { "Client.Name": "Tidewell" }, { client: "Jordan Pike" })).toEqual([
      { kind: "heading", text: "Fees for Tidewell" },
      { kind: "paragraph", text: expect.stringMatching(/^You pay \[.+\] an hour\.$/) },
      { kind: "bullet", text: "Monthly" },
      { kind: "bullet", text: "In arrears" },
      { kind: "numbered", text: "First" },
      { kind: "numbered", text: "Second" },
      { kind: "paragraph", text: "Initials: [Initials, for Jordan Pike to fill in]" },
    ]);
    const table = { type: "doc" as const, content: [{ type: FEE_TABLE, attrs: { rows: [{ service: "Filing", detail: null, charge: "flat", cents: 90_000, quantity: 1 }] } }] };
    expect(clauseLines(table, {}).map((b) => b.text)).toEqual(["Filing | Flat fee | $900.00", "Total | $900.00"]);
  });
});

describe("Spector's text as an agreement's blocks", () => {
  it("is a body the agreement takes as it is, bullets under the clause before them included", () => {
    const nodes = writtenNodes([{ kind: "heading", text: "Late fees" }, { kind: "paragraph", text: "A bill is late after 30 days." }, { kind: "numbered", text: "We write to you first." }, { kind: "bullet", text: "By email" }], 2);
    const checked = checkAgreementBody({ type: "doc", content: nodes });
    if (!checked.ok) throw new Error(checked.reason);
    expect(checked.doc.content.map((n) => n.type)).toEqual(["heading", "paragraph", "orderedList"]);
    expect(checked.doc.content[0]!.attrs).toEqual({ level: 2 });
    expect(JSON.stringify(checked.doc)).toContain("By email");
  });

  it("never sets a heading as the title is, and goes on from the one before", () => {
    const doc = markupToDoc("# Engagement letter\n\nDear Jordan\n\n### Scope\n\nWe act.\n\n## Fees\n\nYou pay.");
    expect([1, 3, 4, 6].map((i) => headingLevelAt(doc, i))).toEqual([2, 3, 3, 2]);
  });
});
