import { describe, expect, it } from "vitest";
import { MAX_CENTS } from "../billing/money";
import { clauseForDocs } from "../docs/clauses";
import { blockText, checkAgreementBody, insertMarkup } from "./body";
import { FEE_ROWS_MAX, FEE_TABLE, feeAmountText, feePrice, feeRows, feeTableGaps, feeTableLines, feeTotal, type FeeRow } from "./fee-table";
import { docToMarkup, markupToDoc, type PMDoc, type PMNode } from "./markup";
import { hasWords, sendProblems } from "./send";
import { agreementText, fillVariables, missingVariables, variablesIn } from "./variables";

const row = (over: Partial<FeeRow> = {}): FeeRow => ({ service: "Review of the lease", detail: null, charge: "flat", cents: 250_000, quantity: 1, ...over });
const HOURLY = row({ service: "Partner work", charge: "hourly", cents: 45_000 });
const FILINGS = row({ service: "Filings", detail: "One for each parcel", charge: "each", cents: 7_500, quantity: 4 });
const table = (rows: unknown): PMNode => ({ type: FEE_TABLE, attrs: { rows } });
const text = (t: string): PMNode => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const doc = (...content: PMNode[]): PMDoc => ({ type: "doc", content });
const checked = (d: unknown) => {
  const r = checkAgreementBody(d);
  if (!r.ok) throw new Error(r.reason);
  return r.doc;
};

describe("a fee table's rows", () => {
  it("say how each is priced and what it comes to, and total what has an amount", () => {
    expect([row(), HOURLY, FILINGS].map((r) => [feePrice(r), feeAmountText(r)])).toEqual([
      ["Flat fee", "$2,500.00"],
      ["$450.00 an hour", "As worked"],
      ["4 × $75.00", "$300.00"],
    ]);
    expect(feeTotal([row(), HOURLY, FILINGS])).toEqual({ cents: 280_000, hourly: true });
    // Nothing by the hour has a total, and a free service still does.
    expect(feeTotal([HOURLY])).toEqual({ cents: null, hourly: true });
    expect(feeTotal([row({ cents: 0 })])).toEqual({ cents: 0, hourly: false });
  });

  it("are tidied: no price that isn't whole cents, a count only for a price each, and nothing that says nothing", () => {
    expect(
      feeRows([
        { service: "  A \n b ", detail: " ", charge: "barter", cents: 12.5, quantity: 3 },
        { service: "C", charge: "each", cents: -1, quantity: 0 },
        { service: "", detail: "", charge: "flat", cents: null },
        { service: "D", charge: "hourly", cents: MAX_CENTS + 1, extra: "x" },
        "no",
        null,
      ]),
    ).toEqual([row({ service: "A b", cents: null }), row({ service: "C", charge: "each", cents: null }), row({ service: "D", charge: "hourly", cents: null })]);
    // A price for something that can't be read isn't kept as the price of something else.
    expect(feeRows([row({ charge: "each", quantity: 1000 }), { ...row(), charge: "monthly" }]).map((r) => r.cents)).toEqual([null, null]);
    expect(feeRows("rows")).toEqual([]);
    // The most a table can hold is still a whole number of cents.
    const most = feeRows(Array.from({ length: FEE_ROWS_MAX }, () => row({ charge: "each", cents: MAX_CENTS, quantity: 999 })));
    expect(Number.isSafeInteger(feeTotal(most).cents)).toBe(true);
  });
});

describe("a fee table in an agreement", () => {
  it("is kept with its rows and nothing else, on its own and never in a list", () => {
    expect(checked(doc(text("Fees"), { ...table([{ ...HOURLY, onclick: "x" }]), content: [text("no")] }))).toEqual(doc(text("Fees"), table([HOURLY])));
    expect(checked(doc(text("Fees"), table([])))).toEqual(doc(text("Fees")));
    const inList = doc({ type: "bulletList", content: [{ type: "listItem", content: [text("a"), table([row()])] }] });
    expect(checkAgreementBody(inList)).toEqual({ ok: false, reason: "A fee table goes on its own, not inside a list." });
  });

  it("reads as words wherever the agreement does", () => {
    const lines = [
      "Review of the lease | Flat fee | $2,500.00",
      "Partner work | $450.00 an hour | As worked",
      "Filings | One for each parcel | 4 × $75.00 | $300.00",
      "Total | Work by the hour is billed as it's done and isn't in this total. | $2,800.00",
    ];
    const d = doc(text("Our fees"), table([row(), HOURLY, FILINGS]), text("After"));
    expect(feeTableLines([row(), HOURLY, FILINGS])).toEqual(lines);
    expect(agreementText(d)).toBe(["Our fees", ...lines, "After"].join("\n"));
    expect(blockText(d.content[1]!)).toContain("Partner work");
    // So the chat can put something after it.
    expect(insertMarkup(d, "New words", "partner work").doc.content.map((n) => n.type)).toEqual(["paragraph", FEE_TABLE, "paragraph", "paragraph"]);
    expect(hasWords(doc(table([row()])))).toBe(true);
  });

  it("can't be sent with a price or a service left out", () => {
    const d = doc(text("Fees"), table([row({ cents: null }), row({ service: "", cents: 100 }), HOURLY]), table([row({ cents: null })]));
    const gaps = ["Review of the lease has no price in the fee table.", "A row in the fee table doesn't say what it's for."];
    expect(feeTableGaps(d)).toEqual(gaps);
    const ready = { recipients: [{ name: "Marcus Hale", role: "signer" as const, role_key: "client" }], fields: [{ role: "client" }], missing: [] };
    expect(sendProblems({ ...ready, content: d })).toEqual(gaps);
    expect(sendProblems({ ...ready, content: doc(text("Fees"), table([row(), HOURLY])) })).toEqual([]);
  });

  it("is a plain table in a document", () => {
    const [t] = clauseForDocs(doc(table([row(), HOURLY])));
    const cells = t!.content!.map((r) => r.content!.map((c) => c.content![0]!.content?.[0]?.text ?? ""));
    expect(t!.type).toBe("table");
    expect(cells).toEqual([
      ["Service", "Price", "Amount"],
      ["Review of the lease", "Flat fee", "$2,500.00"],
      ["Partner work", "$450.00 an hour", "As worked"],
      ["Total. Work by the hour is billed as it's done and isn't in this total.", "", "$2,500.00"],
    ]);
  });

  it("has its variables found, filled and asked for like those in the text", () => {
    const rows = [row({ service: "Work on {{Matter.Name}}", detail: "For [Client.Name], see [exhibit A] and [Client.Name]" }), HOURLY];
    const d = checked(doc({ type: "paragraph", content: [{ type: "agreementVariable", attrs: { key: "Firm.Name" } }] }, table(rows)));
    const values = { "Firm.Name": "Vale Law", "Matter.Name": "the lease\nrenewal", "Client.Name": "Hale & Co" };
    // The exhibit is only words in brackets.
    expect(variablesIn(d)).toEqual(["Firm.Name", "Matter.Name", "Client.Name"]);
    expect(missingVariables(d, { ...values, "Client.Name": " " })).toEqual(["Client.Name"]);
    expect(agreementText(d)).toContain("Work on [Matter.Name] | For [Client.Name], see [exhibit A] and [Client.Name] | Flat fee | $2,500.00");
    expect(agreementText(d, values)).toContain("Work on the lease renewal | For Hale & Co, see [exhibit A] and Hale & Co | Flat fee | $2,500.00");
    expect(variablesIn(fillVariables(d, values))).toEqual([]);
    expect(feeTableGaps(d, { ...values, "Client.Name": "" })).toEqual(["Client.Name is empty."]);
    expect(feeTableGaps(d, values)).toEqual([]);
    const cell = clauseForDocs(d)[1]!.content![1]!.content![0]!.content![0]!.content!;
    expect(cell.slice(0, 3)).toEqual([{ type: "text", text: "Work on " }, { type: "mergeField", attrs: { key: "Matter.Name" } }, { type: "text", text: " (For " }]);
  });

  it("goes through the chat's markup and back", () => {
    const d = checked(doc(text("Fees"), table([row({ service: "Work on [Matter.Name]", cents: null }), HOURLY, FILINGS]), text("After")));
    const markup = docToMarkup(d);
    expect(markup).toBe("Fees\n\n[[fees]]\nWork on {{Matter.Name}} | flat | \nPartner work | hourly | 450.00\nFilings | 4 | 75.00 | One for each parcel\n\nAfter");
    expect(markupToDoc(markup)).toEqual(d);
    // What the chat gets wrong is left to fill in, never guessed.
    expect(markupToDoc("[[fees]]\nAdvice | by the hour | $450")).toEqual(doc(table([row({ service: "Advice", cents: null })])));
    expect(markupToDoc("Fees\n\n[[fees]]\n\nAfter")).toEqual(doc(text("Fees"), text("After")));
  });

  it("is read from markup however its lines are spaced", () => {
    const rows = [row(), HOURLY];
    const want = doc(text("Our fees:"), table(rows), text("Thank you."));
    for (const spaced of [
      "Our fees:\n\n[[fees]]\nReview of the lease | flat | 2,500\nPartner work | hourly | 450\n\nThank you.",
      "Our fees:\n[[fees]]\n\nReview of the lease | flat | $2,500.00\n\nPartner work | hourly | 450.00 |\n\n\nThank you.",
    ])
      expect(markupToDoc(spaced)).toEqual(want);
  });

  it("is refused when it's more than a table holds, never cut to fit", () => {
    const refused = (rows: FeeRow[]) => {
      const r = checkAgreementBody(doc(table(rows)));
      return r.ok ? null : r.reason;
    };
    const rows = Array.from({ length: FEE_ROWS_MAX }, () => row());
    expect(refused(rows)).toBeNull();
    expect(refused([...rows, row()])).toBe("A fee table holds up to 30 services.");
    expect(refused([row({ service: "s".repeat(201) })])).toBe("A service in a fee table is up to 200 characters.");
    expect(refused([row({ detail: "d".repeat(501) })])).toBe("What's included in a fee table is up to 500 characters a service.");
    // From the chat's markup too: every row gets as far as the check that refuses it.
    expect(markupToDoc(["[[fees]]", ...rows.map(() => "A | flat | 1"), "A | flat | 1"].join("\n")).content[0]!.attrs!.rows).toHaveLength(31);
  });
});
