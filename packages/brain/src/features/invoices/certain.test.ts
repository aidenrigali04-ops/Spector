import { describe, expect, it } from "vitest";
import { checkInvoiceWords } from "./from-words";

/*
 * Whether an amount is a charge, for certain (certain.ts), over many ways to say one. In each the model's reply says it
 * is: this thing, for this amount. Only the words as typed can say otherwise. All invented.
 */

const work = [
  { id: "call", kind: "time" as const, day: "2026-12-04", who: "Sam Reyes", words: "Call with opposing counsel" },
  { id: "travel", kind: "time" as const, day: "2026-12-05", who: "Sam Reyes", words: "Travel to the deposition" },
];
/** What the amount is taken for: a charge, money off, money to hold, or nothing certain. */
const taken = (typed: string, words: string, amount: string, days?: string) => {
  const about = ["Bellhaven", ...(typed.includes("the contract dispute") ? ["the contract dispute"] : [])];
  const got = checkInvoiceWords({ invoice: true, about, work: "none", days: days ?? null, choices: [], fees: [{ words, amount, fee: null }], due: null, discount: null, memo: null }, { client: "Bellhaven Group LLC", matter: "Contract dispute", work, fees: [], typed });
  if (got.status !== "found" || got.fees.length !== 1) return "dropped";
  return got.fees[0]!.not ?? "charge";
};
type Case = readonly [typed: string, words: string, amount: string, days?: string];

const CHARGES: readonly Case[] = [
  ["Bill Bellhaven a flat $2,500 for the lease review, due on receipt", "the lease review", "$2,500"],
  ["Bill Bellhaven for December plus $400 for the filing fee", "the filing fee", "$400", "for December"],
  ["Bill Bellhaven for December and the filing fee, $400", "the filing fee", "$400", "for December"],
  ["Bill Bellhaven for December and the $400 filing fee", "filing fee", "$400", "for December"],
  ["Bill Bellhaven for December and the $400 filing fee", "the $400 filing fee", "$400", "for December"],
  ["Bill Bellhaven filing fee $400, courier $35", "courier", "$35"],
  ["Bill Bellhaven filing fee $400, courier $35", "filing fee", "$400"],
  ["Bellhaven $400 filing fee", "filing fee", "$400"],
  ["Bellhaven: $400 filing fee", "filing fee", "$400"],
  ["Invoice Bellhaven $1,200 for the contract dispute", "the contract dispute", "$1,200"],
  ["Bill Bellhaven Group $1,200 for drafting the lease", "drafting the lease", "$1,200"],
  ["Bill them $400 for the filing", "the filing", "$400"],
  ["Charge the client $400 for the filing", "the filing", "$400"],
  ["Bill the contract dispute through December 15 plus a $400 filing fee", "filing fee", "$400", "through December 15"],
  ["Send Bellhaven an invoice for $2,500 for the lease review", "the lease review", "$2,500"],
  ["Make out an invoice to Bellhaven for $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven $2,500 for the lease review we did in November", "the lease review", "$2,500"],
  ["Bill Bellhaven $2,500 for the lease review last week", "the lease review", "$2,500"],
  ["Bill Bellhaven $2,500 as agreed for the lease review", "the lease review", "$2,500"],
  ["Bill Bellhaven $2,500 per our agreement for the lease review", "the lease review", "$2,500"],
  ["Bill Bellhaven $900 for the credit agreement", "the credit agreement", "$900"],
  ["Bill Bellhaven for the credit agreement, $900", "the credit agreement", "$900"],
  ["Bill Bellhaven $900 for the retainer agreement", "the retainer agreement", "$900"],
  ["Bill Bellhaven $900 for the refund claim", "the refund claim", "$900"],
  ["Bill Bellhaven for the lease review at a flat $2,500, net 15", "the lease review", "$2,500"],
  ["Bill Bellhaven the lease review ($2,500)", "the lease review", "$2,500"],
  ["Bill Bellhaven the lease review - $2,500", "the lease review", "$2,500"],
  ["Bill Bellhaven the lease review = $2,500", "the lease review", "$2,500"],
  ["Bill Bellhaven a filing fee of $400", "filing fee", "$400"],
  ["Bill Bellhaven a filing fee of $400", "filing fee of $400", "$400"],
  ["Bill Bellhaven $400 for the filing, already sent them the receipt", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing, not the travel", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing, to be paid by January 5", "the filing", "$400"],
  ["Bill Bellhaven $2,500 for the lease review, less 10%", "the lease review", "$2,500"],
  ["Bill Bellhaven $400 for the filing and email it to Marta", "the filing", "$400"],
  ["Bill Bellhaven for December and email it to Marta, $400 for the filing", "the filing", "$400", "for December"],
  ["Don't forget to bill Bellhaven $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven $5 thousand for the lease review", "the lease review", "$5 thousand"],
  ["Bill Bellhaven $400 for filing the answer and $35 for the courier", "filing the answer", "$400"],
  ["Bill Bellhaven $400 for filing the answer and $35 for the courier", "the courier", "$35"],
  ["Can you bill Bellhaven $400 for the filing?", "the filing", "$400"],
  ["Please add a $400 filing fee to Bellhaven's invoice", "filing fee", "$400"],
  ["Bill Bellhaven Group LLC $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven's contract dispute $400 for the filing", "the filing", "$400"],
  ["Bill $400 to Bellhaven for the filing", "the filing", "$400"],
  ["New invoice for Bellhaven: lease review $2,500, filing $400", "lease review", "$2,500"],
  ["New invoice for Bellhaven: lease review $2,500, filing $400", "filing", "$400"],
  ["Invoice Bellhaven $2,500 flat for the lease review", "the lease review", "$2,500"],
  ["Invoice Bellhaven for the lease review, $2,500 flat", "the lease review", "$2,500"],
  ["Invoice Bellhaven for our lease review, flat fee $2,500", "our lease review", "$2,500"],
  ["Bill Bellhaven all of December and add $35 for the courier", "the courier", "$35", "December"],
  ["Bill Bellhaven everything unbilled plus $400 filing fee, net 30", "filing fee", "$400"],
  ["Draft an invoice to Bellhaven for a $2,500 lease review", "lease review", "$2,500"],
  ["Bill Bellhaven $1,200 for the Dec 4 hearing", "the Dec 4 hearing", "$1,200"],
  ["Bill Bellhaven $1,200 for the hearing on December 4", "the hearing", "$1,200"],
  ["Bill Bellhaven $400 for the filing with 10% off", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing with a 10% courtesy discount", "the filing", "$400"],
  ["Bill Bellhaven $400 for the tax filing", "the tax filing", "$400"],
];
const OFF: readonly Case[] = [
  ["Bill Bellhaven for December and credit them $300 for the travel", "the travel", "$300", "for December"],
  ["Credit Bellhaven $300 for the travel", "the travel", "$300"],
  ["Refund Bellhaven $300 for the travel", "the travel", "$300"],
  ["Credit Bellhaven for the travel: $300", "the travel", "$300"],
  ["Bill Bellhaven, credit for the late filing, $300", "the late filing", "$300"],
  ["Bill Bellhaven for December, refund for the travel, $300", "the travel", "$300", "for December"],
  ["Bill Bellhaven with a credit for the travel of $300", "the travel", "$300"],
  ["Bill Bellhaven $300 for a refund of the filing fee", "the filing fee", "$300"],
  ["Bill Bellhaven, waive the $400 filing fee", "filing fee", "$400"],
  ["Bill Bellhaven, waive the filing fee ($400)", "the filing fee", "$400"],
  ["Bill Bellhaven $300 for the filing fee refund", "the filing fee", "$300"],
  ["Bill Bellhaven $300 for the filing fee they already paid", "the filing fee", "$300"],
  ["Bill Bellhaven $300 for the filing fee, already paid", "the filing fee", "$300"],
  ["Bill Bellhaven $300 for the filing fee, which they already paid", "the filing fee", "$300"],
  ["Bill Bellhaven $300 for the filing fee (credited)", "the filing fee", "$300"],
  ["Bill Bellhaven $300 for the filing fee, as a credit", "the filing fee", "$300"],
  ["Bill Bellhaven for December -$300 travel", "travel", "$300", "for December"],
  ["Bill Bellhaven $400 for the filing, less $50", "the filing", "$400"],
  ["Bill Bellhaven for December, take $300 off the travel", "the travel", "$300", "for December"],
  ["Credit the Bellhaven Group $300 for the travel", "the travel", "$300"],
  ["Bill Bellhaven for December, and reimburse them $300 for the travel", "the travel", "$300", "for December"],
  ["Bill Bellhaven but knock $300 off for the travel", "the travel", "$300"],
  ["Bill Bellhaven $300 for the travel (a credit)", "the travel", "$300"],
];
const HELD: readonly Case[] = [
  ["Bill Bellhaven $5,000 for the appeal retainer", "the appeal", "$5,000"],
  ["Bill Bellhaven $5,000 for the appeal, as a retainer", "the appeal", "$5,000"],
  ["Bill Bellhaven a retainer for the appeal, $5,000", "the appeal", "$5,000"],
  ["Bill Bellhaven a retainer: $5,000 for the appeal", "the appeal", "$5,000"],
  ["Bill Bellhaven a $5,000 retainer", "retainer", "$5,000"],
  ["Bill Bellhaven $5,000 to hold in trust for the appeal", "the appeal", "$5,000"],
];
const UNSURE: readonly Case[] = [
  ["Bill Bellhaven $150 for the hearings each", "the hearings", "$150"],
  ["Bill Bellhaven $150 for the hearings, each", "the hearings", "$150"],
  ["Bill Bellhaven $400 for the travel per hour", "the travel", "$400"],
  ["Bill Bellhaven three hearings at $150", "three hearings", "$150"],
  ["Bill Bellhaven the travel at $400", "the travel", "$400"],
  ["Bill Bellhaven for 3 x $150 hearings", "hearings", "$150"],
  ["Bill Bellhaven $150 x 3 for hearings", "hearings", "$150"],
  ["Bill Bellhaven half the $400 filing fee", "filing fee", "$400"],
  ["Bill Bellhaven half the filing fee, $400", "the filing fee", "$400"],
  ["Bill Bellhaven half of the $400 filing fee", "the $400 filing fee", "$400"],
  ["Bill Bellhaven half the $400 filing fee", "half the $400 filing fee", "$400"],
  ["Bill Bellhaven between $300 and $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven between $300 and $400 for the filing", "the filing", "$300"],
  ["Bill Bellhaven $400 for the filing, or $500", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing, roughly", "the filing", "$400"],
  ["Bill Bellhaven for December, but don't charge the $400 filing fee", "filing fee", "$400", "for December"],
  ["Bill Bellhaven for December, don't bill them $400 for the filing", "the filing", "$400", "for December"],
  ["Bill Bellhaven for December without the $400 filing fee", "filing fee", "$400", "for December"],
  ["Bill Bellhaven for everything except the $400 filing fee", "filing fee", "$400"],
  ["Bill Bellhaven and give them $300 for the travel", "the travel", "$300"],
  ["We owe Bellhaven $300 for the travel, bill the rest", "the travel", "$300"],
  ["Bill Bellhaven, they paid us $300 for the travel", "the travel", "$300"],
  ["Bill Bellhaven $250 for the motion and $90 for the scan", "the scan", "$250"],
  ["Bill Bellhaven $250 for the motion and $90 for the scan", "the motion", "$90"],
  ["Bill Bellhaven for the motion $250 and the scan $90", "the motion", "$90"],
  ["Bill Bellhaven, cap it at $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven no more than $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven about $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven up to $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing if they approve $500", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing plus 5%", "the filing", "$400"],
  ["Bill Bellhaven the filing twice, $400", "the filing", "$400"],
  ["Bill Bellhaven twice $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven an additional 10% of $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven the $400 difference for the filing", "the filing", "$400"],
  ["Bill Bellhaven the remaining $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven the balance of $400 for the filing", "the filing", "$400"],
  ["Bill Bellhaven the filing fee, not $400", "the filing fee", "$400"],
  ["Bill Bellhaven the filing fee instead of $400", "the filing fee", "$400"],
  ["Bill Bellhaven $400 for the first of three filings", "filings", "$400"],
  ["Bill Bellhaven $400 monthly for the filing", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing monthly", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing every month", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing in three installments", "the filing", "$400"],
  ["Bill Bellhaven $400/hr for the travel", "the travel", "$400"],
  ["Bill Bellhaven $400-$500 for the travel", "the travel", "$400"],
  ["Bill Bellhaven $400 + tax for the travel", "the travel", "$400"],
  ["Bill Bellhaven ~$400 for the travel", "the travel", "$400"],
  ["Bill Bellhaven <$400 for the travel", "the travel", "$400"],
  ["Bill Bellhaven CA$400 for the travel", "the travel", "$400"],
  ["Bill Bellhaven $400 CAD for the travel", "the travel", "$400"],
  ["Bill Bellhaven 2 hours at a flat $400 for the travel", "the travel", "$400"],
  ["Bill Bellhaven $400 plus tax for the filing", "the filing", "$400"],
  ["Bill Bellhaven $400 for the filing, plus tax", "the filing", "$400"],
];

describe("an amount", () => {
  it.each(CHARGES)("is a charge when every word around it is known: “%s”, for “%s”", (...c) => expect(taken(...(c as unknown as Case))).toBe("charge"));
  it.each(OFF)("is money off, wherever the word for it stands: “%s”, for “%s”", (...c) => expect(taken(...(c as unknown as Case))).toBe("off"));
  it.each(HELD)("is money to hold for the client: “%s”, for “%s”", (...c) => expect(taken(...(c as unknown as Case))).toBe("held"));
  it.each(UNSURE)("isn't certain, so it stays off: “%s”, for “%s”", (...c) => expect(taken(...(c as unknown as Case))).toBe("unsure"));

  it("is told apart from a client whose name is one of the words", () => {
    const at = (typed: string) => checkInvoiceWords({ invoice: true, about: ["the credit union"], work: "none", days: null, choices: [], fees: [{ words: "the filing", amount: "$300", fee: null }], due: null, discount: null, memo: null }, { client: "Lakeside Credit Union", matter: "Lease", work, fees: [], typed });
    expect(at("Bill the credit union $300 for the filing")).toMatchObject({ fees: [{ amount: "$300", not: null }] });
    expect(at("Credit the credit union $300 for the filing")).toMatchObject({ fees: [{ not: "off" }] });
  });
});
