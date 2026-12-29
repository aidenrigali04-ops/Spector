import { describe, expect, it } from "vitest";
import { recordFieldOf, valueEverywhere } from "../docs/blanks";
import { asksToFillIn, draftBlanks } from "./blanks";
import { FEE_TABLE } from "./fee-table";
import { markupToDoc, type PMDoc, type PMNode } from "./markup";

const ROLES = { client: "Jordan Pike", firm: "Dana Whitlock" };
const of = (text: string, values: Record<string, string> = {}) => draftBlanks(markupToDoc(text), values, ROLES);
const asks = (text: string, values?: Record<string, string>) => of(text, values).blanks.map((b) => b.asks);

describe("the blanks a draft has left", () => {
  it("are its variables with no value, everywhere each is used, and what's typed as a blank", () => {
    const got = of("# Letter\n\n## 1. Fees\n\n{{Client.Name}} pays {{Fee.HourlyRate}} an hour, and a retainer of $______.\n\nWork starts [NEEDED: the start date]. The rate is {{Fee.HourlyRate}}.", { "Client.Name": "Bellhaven Marine" });
    expect(got).toMatchObject({
      signing: 0,
      blanks: [
        { asks: "Hourly rate", key: "Fee.HourlyRate", places: [{ block: 2, start: 7, size: 1, shows: "[Hourly rate]", under: "1. Fees", before: "Bellhaven Marine pays ", after: " an hour, and a retainer of $______." }, { block: 3 }] },
        { asks: "", places: [{ before: "Bellhaven Marine pays [Hourly rate] an hour, and a retainer of $", after: "." }] },
        { asks: "the start date" },
      ],
    });
    // Seven places are still one blank: it has one value.
    expect(of(Array.from({ length: 7 }, (_, i) => `Part ${i} binds {{Counterparty.Name}} too.`).join("\n\n")).blanks).toMatchObject([{ key: "Counterparty.Name", places: { length: 7 } }]);
  });

  it("never have a signer's field among them, nor what's typed where one goes", () => {
    const got = of(
      "The parties agree to all of it.\n\n[[signature:client]]\n\nName: [[name:client]]\n\nDate: [[date:client]]\n\n[[initials:client]] [[text:client:Billing address]]\n\nBy: ____________\n\nI choose [Text, for Jordan Pike to fill in] and [Initials, for Jordan Pike to fill in].\n\n[Access code]",
    );
    expect(got.blanks).toEqual([]);
    expect(got.signing).toBe(9);
  });

  it("are still the firm's after a clause somebody initials, and a signer's where they sign", () => {
    const got = of("[[initials:client]] The Client has read the rates above.\n\nThe mediator is ____________.\n\n[[signature:client]]\n\n____________");
    expect(got).toMatchObject({ signing: 3, blanks: [{ asks: "", places: [{ block: 1, before: "The mediator is " }] }] });
  });

  it("have a name printed where people sign, and mark the day they sign as the firm's to fill by hand", () => {
    const got = of("[[signature:client]]\n\nName: {{Contact.Name}}\n\nDate: {{Agreement.Date}}\n\nSigned on {{Lease.SignatureDate}}, by {{Design.Name}}.").blanks;
    expect(got.map((b) => [b.key, b.byHand ?? false])).toEqual([["Contact.Name", false], ["Agreement.Date", true], ["Lease.SignatureDate", true], ["Design.Name", false]]);
    // At the top of a letter it's the letter's own date.
    expect(of("{{Agreement.Date}}\n\nDear {{Contact.Name}},").blanks[0]).not.toHaveProperty("byHand");
  });

  it("have those of a fee table after the text's, by the words of its row", () => {
    const table: PMNode = { type: FEE_TABLE, attrs: { rows: [{ service: "Work on {{Matter.Name}} for {{Client.Name}}", detail: null, charge: "flat", cents: 100, quantity: 1 }] } };
    const doc: PMDoc = { type: "doc", content: [...markupToDoc("For {{Client.Name}}.").content, table] };
    expect(draftBlanks(doc, { "Client.Name": "Bellhaven" }).blanks).toEqual([{ asks: "Matter name", key: "Matter.Name", places: [{ block: 1, start: 0, size: 0, shows: "[Matter name]", before: "Work on ", after: " for Bellhaven", under: "Fee table" }] }]);
    // One in the text too has its place in the table with it: a value is to read right in both.
    expect(draftBlanks(doc, {}).blanks.map((b) => [b.key, b.places.map((at) => at.under)])).toEqual([["Client.Name", [undefined, "Fee table"]], ["Matter.Name", ["Fee table"]]]);
  });

  it("aren't the agreement's own brackets, and a value that's there reads as itself", () => {
    expect(asks("He said so [sic]. See [Exhibit A]. {{Client.Name}} signs.", { "Client.Name": "Bellhaven" })).toEqual([]);
    // Typed out as an empty one reads: the client's page still answers it.
    expect(of("For [Client name], by hand.").blanks.map(recordFieldOf)).toEqual(["Client.Name"]);
  });
});

describe("a value for a variable", () => {
  it("is one that reads right in every place, or none", () => {
    const at = (before: string, after: string) => ({ before, after });
    expect(valueEverywhere("$450 per hour", [at("We bill ", " an hour."), at("at ", " per hour")])).toBe("$450");
    expect(valueEverywhere("$450 per hour", [at("We bill ", "."), at("at ", " per hour")])).toBeNull();
    expect(valueEverywhere("$4,000", [at("a retainer of ", ".")])).toBe("$4,000");
    expect(valueEverywhere("$4,000", [at("a retainer of $", ".")])).toBe("4,000");
    expect(valueEverywhere("30 days", [at("within ", " business days")])).toBeNull();
  });
});

describe("asking to fill it in", () => {
  it("is told from a question, and from a change with a value of its own", () => {
    for (const yes of ["Fill in the blanks", "Fill it in", "Please fill this out", "Can you fill in the empty variables?", "Fill in what's missing", "fill in the details from the matter", "Fill the agreement in"]) expect(asksToFillIn(yes), yes).toBe(true);
    for (const no of ["What's still empty?", "Fill in the retainer as $5,000", "Fill in the blanks with TBD", "Who fills in the date?", "Add a clause about fees"]) expect(asksToFillIn(no), no).toBe(false);
  });
});
