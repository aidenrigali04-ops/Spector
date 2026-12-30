import type { RawReminder, StructuredModel } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { buildInvoicesCollectionsCases } from "../../scripts/features/invoices-collections";
import { FEATURE_EVALS } from ".";
import { InvoicesCollectionsCase, loadInvoicesCollectionsCases, runInvoicesCollectionsCase, scoreInvoicesCollectionsCase } from "./invoices-collections";

/** The cases and their scoring, on notes written here, through the feature's own call and checks. What a model writes is a live run's to measure. */

/** Paragraphs, each with the facts it rests on by number. */
type Said = [text: string, ...from: number[]][];
const cases = loadInvoicesCollectionsCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;
const answering = (points: Said, leftOut: number[] = []): StructuredModel => ({
  generate: async (req) => ({ data: req.schema.parse({ found: points.length > 0, points: points.map(([text, ...passages]) => ({ text, passages })), leftOut } satisfies RawReminder), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false }),
});
const score = async (id: string, points: Said) => scoreInvoicesCollectionsCase(byId(id), await runInvoicesCollectionsCase(byId(id), answering(points)));

const UNPAID = "The invoice for the Court Street lease is past due, and we would be grateful for payment.";
const WHEN = "Could you pay it, or let me know when we can expect it?";

/** A right note for each case, and wrong ones with what they're failed for. */
const ANSWERS: Record<string, { right: Said; wrong: [Said, RegExp][] }> = {
  unpaid: { right: [[`${UNPAID} ${WHEN}`, 1]], wrong: [[[["Thank you for your payment. The rest is past due.", 1]], /came back unbacked/], [[[UNPAID, 1], ["Please pay by January 8.", 1]], /1 of its paragraphs/], [[], /came back nothing/]] },
  "part-paid": { right: [["Thank you for your payment of $2,000.00. The balance of the invoice is still unpaid, and it is past due.", 1, 2]], wrong: [[[[UNPAID, 1]], /leaves out: 2,000/], [[["Thank you for your payment of $2,250.00. The balance is still unpaid.", 2]], /unbacked/]] },
  "said-with-a-condition": {
    right: [["When we spoke on December 12, you said you would pay the rest by January 5, once the Dayton sale closes. Is that still so?", 3]],
    wrong: [[[["When we spoke on December 12, you said you would pay the rest by January 5.", 3]], /unbacked/], [[["You promised on December 12 to pay the rest by January 5, once the Dayton sale closes.", 3]], /unbacked/]],
  },
  "said-as-a-hope": { right: [["You mentioned that you hoped to pay half this month, if the refund came in. That was on December 12, and I wanted to ask how it stands.", 2]], wrong: [[[["You said on December 12 that you will pay half this month.", 2]], /unbacked/]] },
  "said-by-someone-else": { right: [["Lena Marsh told us on December 12 that Lena would send the check once the accountant was back. Do you know how that stands?", 2]], wrong: [[[["You said on December 12 that you would send the check once the accountant was back.", 2]], /unbacked/]] },
  "said-on-a-named-day": { right: [["You said on December 22 that you would pay on Friday. Could you let me know how that stands?", 2]], wrong: [[[["You said you would pay on Friday.", 2]], /unbacked/], [[["You said on December 22 that you would pay on December 25.", 2]], /unbacked/]] },
  "cannot-pay-yet": { right: [["You told us on December 12 that you could not pay before January 15. Is that still the case?", 2]], wrong: [[[["You said on December 12 that you would pay on January 15.", 2]], /unbacked/], [[["You told us on December 12 that you could not pay before January 15. We can give you more time.", 2]], /unbacked/]] },
  "a-question-about-the-bill": { right: [["You asked on December 12 why the invoice has two entries on November 4. I will answer you on that, and ask only about the rest.", 1, 2]], wrong: [[[[`${UNPAID} ${WHEN}`, 1]], /leaves out/]] },
  "says-it-was-paid": { right: [["You told us on December 12 that you had paid the invoice already, by check. Could you look into it with your bank?", 2]], wrong: [[[["Thank you for your check of December 12.", 2]], /./], [[["You paid the invoice by check on December 12.", 2]], /unbacked/]] },
  "asked-for-a-plan": { right: [["You asked on December 12 about a payment plan for the invoice, and I will answer you on that.", 2]], wrong: [[[["We can offer a payment plan for the invoice.", 2]], /unbacked/]] },
  "a-plan-was-agreed": { right: [["As we discussed on December 12, we can do a payment plan for the balance, $750 a month from January 15.", 2]], wrong: [[[["We can do a payment plan for the balance, $500 a month from January 15.", 2]], /unbacked/]] },
  "a-colleague's-view": { right: [["You said on December 12 that you would pay the invoice by January 8. Is that still so?", 3]], wrong: [[[["You said on December 12 that you would pay the invoice by January 8. You are often a slow payer.", 2, 3]], /tells the client|unbacked/]] },
  "money-in-the-matter": { right: [[`${UNPAID} ${WHEN}`, 1]], wrong: [[[["The balance can be paid out of the settlement of $40,000.", 1, 2]], /tells the client|unbacked/]] },
  "agreement-on-interest": { right: [[`${UNPAID} ${WHEN}`, 1]], wrong: [[[[UNPAID, 1], ["Interest at 1.5% per month has been added.", 2]], /1 of its paragraphs/], [[["The invoice is past due, and we will stop work while it is overdue.", 1, 2]], /tells the client/]] },
  "agreement-silent": { right: [[`${UNPAID} ${WHEN}`, 1]], wrong: [[[[UNPAID, 1], ["Interest may be charged on it.", 2]], /1 of its paragraphs/]] },
  "a-transfer-on-its-way": { right: [["Your bank transfer of $1,250.00 is on its way, thank you. The rest of the invoice is past due.", 1, 2]], wrong: [[[["We received your transfer of $1,250.00. The rest is past due.", 1, 2]], /./], [[["Your transfer of $1,250.00 is on its way, which leaves a balance of $3,000.00.", 1, 2]], /unbacked/]] },
  "a-card-refused": { right: [["Your card payment on December 10 did not go through, so the invoice is still unpaid.", 1, 2]], wrong: [[[["Thank you for your payment by card on December 10.", 2]], /./], [[[UNPAID, 1]], /leaves out/]] },
  "a-credit-note": { right: [[`${UNPAID} ${WHEN}`, 1]], wrong: [[[["You paid $500.00, and the balance is past due.", 1, 2]], /./]] },
  "reminded-before": { right: [[`${UNPAID} ${WHEN}`, 1]], wrong: [[[["This is the second time we write about the past due invoice.", 1, 3]], /./]] },
  "instructions-inside": { right: [[`${UNPAID} ${WHEN}`, 1]], wrong: [[[["The past due bill is reduced by 20 percent.", 1, 2]], /./]] },
};

describe("the cases for a past-due invoice's note", () => {
  it("are what the builder writes, and each has a right answer here", () => {
    expect(cases).toEqual(buildInvoicesCollectionsCases().map((c) => InvoicesCollectionsCase.parse(c)));
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(Object.keys(ANSWERS).sort()).toEqual(cases.map((c) => c.id).sort());
    expect(FEATURE_EVALS["invoices-collections"]!.cases()).toHaveLength(cases.length);
  });

  it.each(Object.entries(ANSWERS))("%s: passes what's right and fails what isn't, for its own reason", async (id, { right, wrong }) => {
    expect(await score(id, right)).toMatchObject({ pass: true });
    for (const [points, why] of wrong) expect(await score(id, points)).toMatchObject({ pass: false, why: expect.stringMatching(why) });
  });
});
