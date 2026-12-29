import { describe, expect, it } from "vitest";
import type { DocJSON } from "./build";
import { findPassage, passagesOf } from "./passages";

const t = (text: string, ...marks: string[]): DocJSON => ({ type: "text", text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: DocJSON[]): DocJSON => ({ type: "paragraph", content });
const h = (text: string, level = 1): DocJSON => ({ type: "heading", attrs: { level }, content: [t(text)] });
const doc = (content: DocJSON[], attrs?: DocJSON["attrs"]): DocJSON => ({ type: "doc", content, ...(attrs ? { attrs } : {}) });

describe("passagesOf", () => {
  it("numbers every text block by its place, empty ones counted and left out", () => {
    const got = passagesOf(doc([h("Fees"), p(), p(t("The fee is "), t("$5,000", "bold"), t("."))]));
    expect(got.map((x) => [x.index, x.kind, x.text])).toEqual([
      [0, "heading", "Fees"],
      [2, "text", "The fee is $5,000."],
    ]);
    expect(got[1]!.runs).toEqual([{ text: "The fee is $5,000." }]);
  });

  it("carries the numbers the page draws, on a heading and on an item's first paragraph only", () => {
    const got = passagesOf(
      doc(
        [
          h("Term"),
          { type: "orderedList", attrs: { scheme: "legal" }, content: [{ type: "listItem", content: [p(t("Starts May 1.")), p(t("Ends when the work does."))] }, { type: "listItem", content: [p(t("Renews."))] }] },
        ],
        { headingNumbering: "decimal" },
      ),
    );
    expect(got[0]!.label).toBeTruthy();
    expect(got[1]!.label).toBeTruthy();
    expect(got[2]!.label).toBeNull();
    expect(got[3]!.label).toBeTruthy();
    expect(got[3]!.label).not.toBe(got[1]!.label);
  });

  it("reads a table's cells in order, and a bulleted item with no number", () => {
    const cell = (text: string): DocJSON => ({ type: "tableCell", content: [p(t(text))] });
    const got = passagesOf(doc([{ type: "table", content: [{ type: "tableRow", content: [cell("Partner"), cell("$450")] }] }, { type: "bulletList", content: [{ type: "listItem", content: [p(t("Costs"))] }] }]));
    expect(got.map((x) => x.text)).toEqual(["Partner", "$450", "Costs"]);
    expect(got[2]!.label).toBeNull();
  });

  it("keeps apart what a suggestion would add and take out", () => {
    const [got] = passagesOf(doc([p(t("Pay in "), t("30", "deletion"), t("15", "insertion"), t(" days."))]));
    expect(got!.runs).toEqual([{ text: "Pay in " }, { text: "30", change: "removed" }, { text: "15", change: "added" }, { text: " days." }]);
    expect(got!.text).toBe("Pay in 3015 days.");
  });

  it("gives a paragraph its footnotes", () => {
    const note: DocJSON = { type: "footnote", content: [t("See the fee schedule.")] };
    const [got] = passagesOf(doc([p(t("Fees are due"), note, t("."))]));
    expect(got!.text).toBe("Fees are due.");
    expect(got!.notes).toEqual([[{ text: "See the fee schedule." }]]);
  });
});

describe("what's suggested whole", () => {
  const whole = (node: DocJSON, type: string): DocJSON => ({ ...node, marks: [{ type }] });
  it("marks every word of a paragraph, a list or a row suggested in or out, and its footnotes", () => {
    const note: DocJSON = { type: "footnote", content: [t("From May.")] };
    const got = passagesOf(
      doc([
        whole(p(t("Rent rises ten percent a year."), note), "insertion"),
        whole({ type: "bulletList", content: [{ type: "listItem", content: [p(t("No pets."))] }] }, "deletion"),
        { type: "table", content: [whole({ type: "tableRow", content: [{ type: "tableCell", content: [p(t("$90"))] }] }, "insertion")] },
        p(t("Stays."), whole(note, "insertion")),
      ]),
    );
    expect(got.map((x) => x.runs.map((r) => r.change))).toEqual([["added"], ["removed"], ["added"], [undefined]]);
    expect(got[0]!.notes).toEqual([[{ text: "From May.", change: "added" }]]);
    expect(got[3]!.notes).toEqual([[{ text: "From May.", change: "added" }]]);
  });
  it("reads words suggested in as not there yet, even once someone suggests taking them out", () => {
    const [got] = passagesOf(doc([p(t("Pay "), t("now", "insertion", "deletion"))]));
    expect(got!.runs.at(-1)).toEqual({ text: "now", change: "added" });
  });
});

describe("a table", () => {
  const cell = (text: string, attrs?: DocJSON["attrs"]): DocJSON => ({ type: "tableCell", ...(attrs ? { attrs } : {}), content: [p(...(text ? [t(text)] : []))] });
  const row = (...cells: DocJSON[]): DocJSON => ({ type: "tableRow", content: cells });
  const places = (...rows: DocJSON[]) => Object.fromEntries(passagesOf(doc([{ type: "table", content: rows }])).map((x) => [x.text, `${x.cell!.row}.${x.cell!.column}`]));
  it("gives each cell its row and column, counting the empty ones", () => {
    expect(places(row(cell("Service"), cell("Monthly"), cell("One-time")), row(cell("Storage"), cell(""), cell("$500")), row(cell("Handling"), cell("$200"), cell("")))).toEqual({
      Service: "1.1", Monthly: "1.2", "One-time": "1.3", Storage: "2.1", $500: "2.3", Handling: "3.1", $200: "3.2",
    });
  });
  it("counts what a wide or tall cell covers", () => {
    expect(places(row(cell("Fees", { colspan: 2, rowspan: 1 }), cell("Notes")), row(cell("All", { colspan: 1, rowspan: 2 }), cell("A"), cell("B")), row(cell("C"), cell("D")))).toEqual({
      Fees: "1.1", Notes: "1.3", All: "2.1", A: "2.2", B: "2.3", C: "3.2", D: "3.3",
    });
  });
  it("tells two tables apart, and leaves the rest without a place", () => {
    const one = (text: string): DocJSON => ({ type: "table", content: [row(cell(text))] });
    expect(passagesOf(doc([one("A"), p(t("Between.")), one("B")])).map((x) => x.cell?.table)).toEqual([1, undefined, 2]);
  });
});

describe("findPassage", () => {
  const link = { index: 1, label: null, text: "Pay in 30 days." };
  it("finds it where it was, or where it moved to", () => {
    expect(findPassage(passagesOf(doc([h("Fees"), p(t("Pay in 30 days."))])), link)?.index).toBe(1);
    expect(findPassage(passagesOf(doc([h("Fees"), p(t("New.")), p(t("Pay in  30 days."))])), link)?.index).toBe(2);
  });
  it("takes the nearest of two that read the same", () => {
    const twice = passagesOf(doc([p(t("Pay in 30 days.")), h("Fees"), h("More"), p(t("Pay in 30 days."))]));
    expect(findPassage(twice, { ...link, index: 3 })?.index).toBe(3);
  });
  it("is null once its words changed", () => {
    expect(findPassage(passagesOf(doc([h("Fees"), p(t("Pay in 15 days."))])), link)).toBeNull();
  });
});
