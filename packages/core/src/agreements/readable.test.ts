import { describe, expect, it } from "vitest";
import { keepsAll, passagesOf, rewritePieces, type DocJSON } from "../docs";
import { FEE_TABLE } from "./fee-table";
import { markupToDoc, type PMDoc } from "./markup";
import { feeLinesIn, readableBody } from "./readable";

const VALUES = { "Client.Name": "Bellhaven Marine Supply Inc.", "Fee.Retainer": "$5,000.00" };
const DOC = markupToDoc(
  ["# Engagement letter", "{{Client.Name}} pays a retainer of {{Fee.Retainer}} within {{Terms.PayDays}} days.", "Signed: [[signature:client]] [[initials:firm:Your initials]]"].join("\n\n"),
);
const read = (doc: PMDoc = DOC) => readableBody(doc, VALUES, { client: "Jordan Pike" }) as unknown as DocJSON;

describe("an agreement as Spector reads it", () => {
  it("reads a variable as its value, or its name while it's empty", () => {
    expect(passagesOf(read()).map((p) => p.text)).toContain("Bellhaven Marine Supply Inc. pays a retainer of $5,000.00 within [Pay Days] days.");
  });

  it("reads a signer's field as whose it is and what, never as something filled in", () => {
    expect(passagesOf(read()).at(-1)!.text).toBe("Signed: [Signature, for Jordan Pike to fill in] [Your initials, for Firm to fill in]");
  });

  it("leaves every block and place where it was, and the agreement as it was", () => {
    const before = structuredClone(DOC);
    const strip = (n: unknown) => JSON.parse(JSON.stringify(n, (k, v) => (k === "label" ? undefined : v)));
    expect(strip(read())).toEqual(strip(DOC));
    expect(DOC).toEqual(before);
  });

  it("gives a reword its chips and fields as things to keep, so one that loses a signature isn't used", () => {
    const content = read();
    // The third block's line: a chip is one character, U+FFFC, as the browser has it.
    const line = "Signed: \uFFFC \uFFFC";
    const got = rewritePieces(content, [{ index: 2, start: 0, end: line.length, text: line }]);
    if (!("pieces" in got)) throw new Error(got.bar);
    const [piece] = got.pieces;
    expect(piece!.kept.map((k) => k.reads)).toEqual(["[Signature, for Jordan Pike to fill in]", "[Your initials, for Firm to fill in]"]);
    expect(keepsAll(piece!.text, piece!.text.replace(piece!.kept[0]!.mark, ""))).toBe(false);
    expect(keepsAll(piece!.text, `${piece!.text}${piece!.kept[0]!.mark}`)).toBe(false);
  });

  it("reads a key nobody knows, and a field of a kind that's gone, without failing", () => {
    const odd: PMDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "agreementVariable", attrs: { key: "odd" } }, { type: "agreementField", attrs: { kind: "stamp", role: "client" } }] }] };
    expect(passagesOf(readableBody(odd, {}) as unknown as DocJSON)[0]!.text).toBe("[Variable][Field, for Client to fill in]");
  });

  it("says what a fee table holds, with its variables filled", () => {
    const table: PMDoc = { type: "doc", content: [{ type: FEE_TABLE, attrs: { rows: [{ service: "Lease review for {{Client.Name}}", detail: null, charge: "flat", cents: 250_000, quantity: 1 }] } }] };
    const lines = feeLinesIn(table, VALUES).join("\n");
    expect(lines).toContain("Lease review for Bellhaven Marine Supply Inc.");
    expect(lines).toContain("$2,500.00");
    expect(feeLinesIn(DOC, VALUES)).toEqual([]);
  });
});
