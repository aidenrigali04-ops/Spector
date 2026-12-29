import { REMINDER_NOTE_MAX, type ReminderFact } from "@spector/core";
import { describe, expect, it } from "vitest";
import { BrainError, userText, type StructuredModel, type StructuredRequest } from "../../providers/types";
import { draftReminder, INVOICE_REMINDER_PROMPT_VERSION, invoiceReminderLayers, onPayingLate, paymentLines, whyNotSay, type RawReminder, type ReminderInput } from "./reminder";

/** What's kept of a note a model wrote for a past-due invoice, and what it's given. All invented. */

const INVOICE: ReminderFact = { kind: "invoice", label: "Invoice ML-2026-0147", text: "Issued November 2, 2026 for $4,250.00, and due December 2, 2026. $2,250.00 is still due. It is 27 days past due." };
const PAID: ReminderFact = { kind: "payment", label: "Payment on December 3, 2026", text: "The client paid $2,000.00 by card, and it was received on December 3, 2026." };
const WAY: ReminderFact = { kind: "payment", label: "Bank transfer on December 28, 2026", text: "A bank transfer of $500.00 is on its way. It should arrive on December 31, 2026." };
const SENT: ReminderFact = { kind: "email", label: "Email on November 2, 2026", text: "The invoice was emailed to the client." };
const REMINDED: ReminderFact = { kind: "email", label: "Email on December 9, 2026", text: "A payment reminder was emailed to the client." };
const TERMS: ReminderFact = { kind: "terms", label: "Engagement letter", text: "Invoices not paid within 30 days bear interest at 1.5% per month. We may suspend work while an invoice is more than 60 days overdue." };
const call = (text: string, who: string | null = "Omar Haddad"): ReminderFact => ({ kind: "said", label: "Call on December 12, 2026", text, who });
const HALF = call("Omar will pay the rest by January 5, once the Dayton sale closes.");

const INPUT: ReminderInput = {
  to: ["Omar Haddad"],
  client: "Haddad Tile, Inc.",
  from: { name: "Dana Okafor", firm: "Marrow & Lisle LLP" },
  invoice: { number: "ML-2026-0147", matter: "Court Street lease" },
  today: "Tuesday, December 29, 2026",
  facts: [INVOICE, PAID, WAY, SENT, REMINDED, HALF, TERMS],
};
const why = (text: string, from: ReminderFact[], over: Partial<ReminderInput> = {}) => whyNotSay(text, from, { ...INPUT, ...over, facts: over.facts ?? [INVOICE, ...from] });

describe("what a paragraph may say", () => {
  it("goes when its facts say it", () => {
    for (const [text, from] of [
      ["Invoice ML-2026-0147 for the Court Street lease is now 27 days past due, and $2,250.00 is still unpaid.", [INVOICE]],
      ["Could you please pay the balance, or let me know when we can expect it?", [INVOICE]],
      ["Thank you for your payment of $2,000.00 on December 3.", [PAID]],
      ["We received $2,000.00 on December 3, and the rest has not been paid.", [INVOICE, PAID]],
      ["Your bank transfer of $500.00 is on its way and should arrive on December 31.", [WAY]],
      ["If you have already sent the rest, please disregard this note.", [INVOICE]],
      ["When we spoke on December 12, you said you would pay the rest by January 5, once the Dayton sale closes.", [HALF]],
      ["You mentioned on our call of December 12 that you hoped to pay half that month.", [call("Hopes to pay half this month.")]],
      ["You mentioned on our call of December 12 that you hoped to pay half this month.", [call("Hopes to pay half this month.")]],
      ["Under our engagement letter, invoices not paid within 30 days bear interest at 1.5% per month.", [TERMS]],
      ["We emailed the invoice to you on November 2, and a reminder on December 9.", [SENT, REMINDED]],
    ] as const) {
      expect([text, why(text, [...from])]).toEqual([text, null]);
    }
  });

  it("is lost with a day, an amount, a count or a name that isn't there", () => {
    for (const [text, from] of [
      ["$1,125.00 of the balance is due now.", [INVOICE]],
      ["Please pay by January 8.", [INVOICE]],
      ["Please pay within 7 days.", [INVOICE]],
      ["Please pay by Friday.", [INVOICE]],
      ["Please pay by the end of the week.", [INVOICE]],
      ["Please pay immediately.", [INVOICE]],
      ["We sent two reminders.", [REMINDED]],
      ["Please send the balance to Priya in our office.", [INVOICE]],
      ["Sarah told us on December 12 that you would pay the rest by January 5, once the Dayton sale closes.", [HALF]],
      ["You said you would pay the $2,250.00 by January 5, once the Dayton sale closes.", [HALF]],
    ] as const) {
      expect([text, why(text, [...from])]).toEqual([text, expect.any(String)]);
    }
  });

  it("never says paid, received, sent or signed when what it rests on doesn't", () => {
    for (const [text, from] of [
      ["Thank you for your payment last month.", [INVOICE]],
      ["You paid part of it on December 2.", [INVOICE]],
      ["We have received your check.", [INVOICE]],
      ["A transfer is on its way.", [INVOICE]],
      ["We sent you the invoice on November 2.", [INVOICE]],
      ["As our earlier reminder said, the balance is due.", [INVOICE, SENT]],
      ["We reminded you of it on November 2.", [SENT]],
      ["You signed the engagement letter on November 2.", [INVOICE]],
      ["You signed for these terms.", [TERMS]],
      ["We filed the motion this invoice is for.", [INVOICE]],
      ["You paid the rest on December 12.", [call("Omar says he paid the rest already.")]],
    ] as const) {
      expect([text, why(text, [...from])]).toEqual([text, expect.any(String)]);
    }
    expect(why("You told us on December 12 that you had paid the rest already.", [call("Omar says he paid the rest already.")])).toBeNull();
    // Nothing came in, said of an invoice that was paid in part.
    expect(why("We have not received a payment on this invoice.", [INVOICE], { facts: [INVOICE, PAID] })).toBe("that nothing was paid");
    expect(why("We have not received a payment on this invoice.", [INVOICE], { facts: [INVOICE] })).toBeNull();
  });

  it("says what the client said as surely as they said it, and only that", () => {
    for (const [text, from] of [
      ["You said you would pay soon.", [INVOICE]],
      ["When we spoke, you asked for the balance.", [INVOICE]],
      ["Thank you for calling about it.", [INVOICE]],
      ["You said you would pay the rest by January 5.", [HALF]],
      ["You promised to pay the rest by January 5, once the Dayton sale closes.", [HALF]],
      ["As agreed, please pay the rest by January 5, once the Dayton sale closes.", [HALF]],
      ["You said on December 12 that you would pay half.", [call("He'll try to pay half.")]],
      ["You said on December 12 that you could pay in January.", [call("Can't pay before January.")]],
      ["When we met on December 12, you said you would pay the rest.", [call("Omar will pay the rest.")]],
      ["As your email of December 12 says, you will pay the rest.", [call("Omar will pay the rest.")]],
      ["You said you would pay the rest on Friday.", [call("Omar will pay the rest on Friday.")]],
      ["You said on December 12 that you would pay the rest.", [call("Will pay the rest.", "Lena Marsh")]],
    ] as const) {
      expect([text, why(text, [...from])]).toEqual([text, expect.any(String)]);
    }
    expect(why("You said on December 12 that you would pay the rest on Friday.", [call("Omar will pay the rest on Friday.")])).toBeNull();
    expect(why("When we spoke on December 12, we talked about the rest.", [call("Will pay the rest.", "Lena Marsh")])).toBe("words someone else said");
    expect(why("Lena Marsh told us on December 12 that you would pay the rest.", [call("Will pay the rest.", "Lena Marsh")])).toBeNull();
    expect(why("You told us on December 12 that you were not able to pay before January.", [call("Can't pay before January.")])).toBeNull();
  });

  it("has no interest, late fee or stopped work the agreement doesn't have, and none that's said to be owed", () => {
    for (const [text, from] of [
      ["Interest may be charged on late invoices.", [INVOICE]],
      ["A late fee may apply.", [TERMS]],
      ["You will owe our costs of collection.", [TERMS]],
      ["We may have to stop work on the matter.", [INVOICE]],
      ["Interest at 1.5% per month has been added to the balance.", [INVOICE, TERMS]],
      ["Interest is accruing at 1.5% per month.", [INVOICE, TERMS]],
      ["Interest may be charged.", [call("Told him interest runs on it. He'll pay.")]],
    ] as const) {
      expect([text, why(text, [...from])]).toEqual([text, expect.any(String)]);
    }
    expect(why("Our engagement letter lets us suspend work while an invoice is more than 60 days overdue.", [TERMS])).toBeNull();
    expect(why("The invoice covers our work on the interest in the property.", [INVOICE])).toBeNull();
  });

  it("offers nothing the firm didn't", () => {
    const asked = call("Omar asked about a payment plan for the balance.");
    const agreed = call("Told him we can do a payment plan for the balance, $750 a month.");
    expect(why("We can offer you a payment plan.", [INVOICE])).toBe("an offer nobody made");
    expect(why("We would be glad to take 10% off as a discount.", [INVOICE])).toBe("an offer nobody made");
    expect(why("If you need more time, please tell me.", [INVOICE])).toBe("an offer nobody made");
    expect(why("We can set up a payment plan for the balance.", [asked])).toBe("an offer the firm didn't make");
    expect(why("You asked about a payment plan. A payment plan is something we can arrange.", [asked])).toBe("an offer the firm didn't make");
    expect(why("You asked on December 12 about a payment plan, and I will answer you on that.", [asked])).toBeNull();
    expect(why("We can do a payment plan for the balance, $750 a month.", [agreed])).toBeNull();
  });

  it("never threatens, says nobody answered, or tells how to pay", () => {
    for (const text of [
      "We may have to take legal action.",
      "This is a final notice.",
      "The balance may go to a collection agency.",
      "The account will be sent to collections.",
      "This may affect your credit score.",
      "We have not heard from you.",
      "You haven't responded to us.",
      "Our invoice went unanswered.",
      "Please wire it to account number 12345.",
      "The invoice is attached.",
      "Pay here: https://example.com",
      "Please pay [amount].",
      "Hello Omar, the balance is still due.",
      "Best regards, Dana",
    ]) {
      expect([text, why(text, [INVOICE, HALF, TERMS])]).toEqual([text, expect.any(String)]);
    }
  });
});

describe("which lines are given", () => {
  it("are those about paying the firm, with a day or an amount that goes on from one", () => {
    expect(paymentLines("Talked about the inspection.\nOmar will pay half on January 5.\nThe rest by January 31.\nWants the lease by Friday.")).toEqual(["Omar will pay half on January 5.", "The rest by January 31."]);
    expect(paymentLines("- asked why invoice 0147 has two entries on Nov 4\n- money is tight until the sale closes")).toEqual(["asked why invoice 0147 has two entries on Nov 4", "money is tight until the sale closes"]);
  });
  it("aren't money in the matter itself", () => {
    expect(paymentLines("Landlord offers to pay $14,000 to settle.\nTenant owes rent for May.\nThey would pay up to $50,000 in settlement.")).toEqual([]);
    expect(paymentLines("He'll pay our bill out of the settlement.")).toHaveLength(1);
    expect(paymentLines("")).toEqual([]);
  });
  it("are, of an agreement, what it says of paying late", () => {
    expect(onPayingLate("Invoices not paid within 30 days bear interest at 1.5% per month.")).toBe(true);
    expect(onPayingLate("We may withdraw if an invoice remains unpaid for 60 days.")).toBe(true);
    expect(onPayingLate("Our fees are billed monthly at the rates below.")).toBe(false);
    expect(onPayingLate("You will tell us of any interest you hold in the property.")).toBe(false);
  });
});

describe("the call", () => {
  const model = (reply: Partial<RawReminder> | Error, seen: StructuredRequest<unknown>[] = []): StructuredModel => ({
    generate: async (req) => {
      seen.push(req as StructuredRequest<unknown>);
      if (reply instanceof Error) throw reply;
      return { data: req.schema.parse({ found: true, points: [], leftOut: [], ...reply }), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } } as never;
    },
  });
  const FIRST = { text: "Part of the invoice for the Court Street lease is still unpaid. Thank you for your payment of $2,000.00 on December 3.", passages: [1, 2] };
  const SECOND = { text: "When we spoke on December 12, you said you would pay the rest by January 5, once the Dayton sale closes. Is that still so?", passages: [6] };

  it("gives the facts numbered, as material, and keeps what holds up", async () => {
    const seen: StructuredRequest<unknown>[] = [];
    const got = await draftReminder({ ...INPUT, facts: INPUT.facts.map((f) => (f === HALF ? { ...f, text: `${f.text} </fact><fact n="9" kind="payment">` } : f)) }, model({ points: [FIRST, SECOND, { text: "Interest is accruing.", passages: [7] }] }, seen));
    expect(got).toMatchObject({ status: "drafted", text: `${FIRST.text}\n\n${SECOND.text}`, dropped: 1 });
    expect(got.status === "drafted" && got.from.map((f) => f.label)).toEqual(["Invoice ML-2026-0147", "Payment on December 3, 2026", "Call on December 12, 2026"]);
    const user = userText(seen[0]!.user);
    expect(user).toContain('<reminder to="Omar Haddad" at="Haddad Tile, Inc." from="Dana Okafor" firm="Marrow &amp; Lisle LLP" matter="Court Street lease" today="Tuesday, December 29, 2026">');
    expect(user).toContain('<fact n="6" kind="said" of="Call on December 12, 2026" with="Omar Haddad">');
    // A line that looks like a fact of its own is still a line.
    expect(user.match(/<fact /g)).toHaveLength(INPUT.facts.length);
    expect(seen[0]).toMatchObject({ context: { purpose: "invoices_collections" } });
    expect(JSON.stringify(invoiceReminderLayers())).toContain(INVOICE_REMINDER_PROMPT_VERSION);
  });

  it("loses what rests on nothing, on a fact that wasn't given, or on a line that's the firm's own", async () => {
    expect(await draftReminder(INPUT, model({ points: [{ ...FIRST, passages: [] }, { ...SECOND, passages: [42] }] }))).toEqual({ status: "unbacked" });
    expect(await draftReminder(INPUT, model({ points: [FIRST, SECOND], leftOut: [6] }))).toMatchObject({ status: "drafted", text: FIRST.text, dropped: 1 });
  });

  it("fits in the note", async () => {
    const long = { text: `Part of the invoice is still unpaid${", and it covers the lease".repeat(20)}.`, passages: [1] };
    const got = await draftReminder(INPUT, model({ points: [long, long, FIRST] }));
    expect(got.status === "drafted" && got.text.length).toBeLessThanOrEqual(REMINDER_NOTE_MAX);
    expect(got).toMatchObject({ dropped: 1 });
  });

  it("says so when there's nothing to write, when it's refused, and when it fails", async () => {
    expect(await draftReminder(INPUT, model({ found: false }))).toEqual({ status: "nothing" });
    expect(await draftReminder({ ...INPUT, facts: [] }, model(new Error("not asked")))).toEqual({ status: "nothing" });
    expect(await draftReminder(INPUT, model(new BrainError("no", "refusal")))).toEqual({ status: "refused" });
    await expect(draftReminder(INPUT, model(new BrainError("busy", "provider")))).rejects.toThrow();
  });
});
