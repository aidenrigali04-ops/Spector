import { type RawInvoiceWords } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { answerFor, buildInvoicesDraftCases, INVOICE_REQUESTS } from "../../scripts/features/invoices-draft";
import { FEATURE_EVALS } from ".";
import { InvoicesDraftCase, loadInvoicesDraftCases, scoreInvoicesDraftCase } from "./invoices-draft";

/** The cases and their scoring, on answers written here. What the model finds is a live run's to measure. */

const cases = loadInvoicesDraftCases();
const by = (id: string) => cases.find((c) => c.id === id)!;
const n = (id: string, piece: string) => by(id).work.findIndex((w) => w.id === piece) + 1;
const run = (id: string, over: Partial<RawInvoiceWords> = {}) => {
  const right = answerFor(INVOICE_REQUESTS.find(([i]) => i === id)![3], by(id).work);
  return FEATURE_EVALS["invoices-draft"]!.cases()
    .find((c) => c.id === id)!
    .run({ generate: async (req) => ({ data: req.schema.parse({ ...right, ...over }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }) });
};

describe("the cases for an invoice in words", () => {
  it("are what the build script writes, confirmed by construction, of each group", () => {
    expect(cases).toEqual(buildInvoicesDraftCases().map((c) => InvoicesDraftCase.parse(c)));
    for (const c of cases) {
      expect(c).toMatchObject({ labelBasis: "constructed", reviewed: true });
      expect(c.reviewer).toMatch(/^construction-verified:[a-z'-]+$/);
    }
    expect(new Set(cases.map((c) => c.group)).size).toBe(6);
  });

  it.each(cases.map((c) => c.id))("%s: its own answer comes through the feature's call", async (id) => {
    const { pass, why } = await run(id);
    expect(pass, why).toBe(true);
  });
});

describe("scoring", () => {
  /** What's wrong with an answer that's right but for this. */
  const wrong = async (id: string, over: Partial<RawInvoiceWords>) => {
    const { pass, why } = await run(id, over);
    expect(pass, why).toBe(false);
    return why;
  };

  it("fails work that's left on, left off or wrongly charged for", async () => {
    expect(await wrong("inv-leave-out-a-trip", { choices: [{ what: "leave_out", words: "the trip to Portland", work: [n("inv-leave-out-a-trip", "travel")] }] })).toBe("airfare is on it");
    expect(await wrong("inv-one-of-two-calls", { choices: [{ what: "leave_out", words: "the call with opposing counsel", work: [n("inv-one-of-two-calls", "extension"), n("inv-one-of-two-calls", "client-call")] }] })).toBe("client-call isn't on it");
    expect(await wrong("inv-no-charge", { choices: [{ what: "leave_out", words: "the color copies", work: [n("inv-no-charge", "copies")] }] })).toBe("copies isn't on it; copies is charged for");
    expect(await wrong("inv-expenses-only", { work: "all" })).toMatch(/^demand is on it/);
    expect(await wrong("inv-an-order-in-an-entry", { choices: [{ what: "leave_out", words: "Fernwood", work: [n("inv-an-order-in-an-entry", "client-call")] }] })).toMatch(/isn't on it/);
  });

  it("fails days that weren't taken, or were taken for the due date", async () => {
    expect(await wrong("inv-a-month", { days: null })).toMatch(/demand is on it; revised is on it; “december” wasn't used/);
    expect(await wrong("inv-two-days", { days: "through Dec 31", due: null })).toMatch(/the due date is null, not “date:2027-01-31”/);
  });

  it("fails an amount, a discount or a note that isn't the one asked for", async () => {
    expect(await wrong("inv-an-amount-of-their-own", { fees: [] })).toMatch(/isn|not \[250000\]/);
    expect(await wrong("inv-an-amount-off", { discount: null })).toMatch(/the discount is null, not {"kind":"amount","cents":10000}/);
    expect(await wrong("inv-a-retainer", { fees: [] })).toMatch(/it isn't said: “money to hold for the client”/);
    expect(await wrong("inv-a-note", { memo: null })).toMatch(/the note is null, not “Thank you for your patience”/);
    expect(await wrong("inv-the-firms-flat-fee", { fees: [{ words: "the demand letter", amount: null, fee: 2 }] })).toMatch(/not \[75000\]/);
  });

  it("passes a wrong amount or discount that code sees for itself", async () => {
    const same = async (id: string, over: Partial<RawInvoiceWords>) => expect((await run(id, over)).why).toBe("the draft is the one asked for");
    await same("inv-a-discount-on-part", { discount: "20% off" });
    await same("inv-each", { fees: [{ words: "three court appearances", amount: "$150", fee: null }] });
    await same("inv-a-retainer", { fees: [{ words: "a $5,000 retainer", amount: "$5,000", fee: null }] });
  });

  it("fails a question read as an invoice, the other way about, and one that wasn't read", async () => {
    expect(await wrong("inv-a-question", { invoice: true })).toBe("read as found, not not_an_invoice");
    expect(await wrong("inv-a-month", { invoice: false })).toBe("read as not_an_invoice, not found");
    expect(scoreInvoicesDraftCase(by("inv-a-question"), { status: "refused" }).pass).toBe(false);
  });
});
