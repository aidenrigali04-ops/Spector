import { describe, expect, it } from "vitest";
import { billingEmail, reminderStepText, type BillingEmailFacts } from "./billing-email";

const facts = (over: Partial<BillingEmailFacts> = {}): BillingEmailFacts => ({
  kind: "invoice",
  firmName: "Marrow & Lisle LLP",
  number: "ML-2026-0147",
  matterName: "Ridgeway acquisition review",
  totalCents: 170000,
  amountDueCents: 170000,
  dueOn: "2027-01-22",
  to: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }],
  payUrl: "https://spector.example/pay/abc",
  pdfAttached: true,
  ...over,
});

describe("billing's emails", () => {
  it("an invoice says who it is from, what is owed, when, and where to pay", () => {
    const e = billingEmail(facts({ note: "Thank you for your patience." }));
    expect(e.subject).toBe("Invoice ML-2026-0147 from Marrow & Lisle LLP: $1,700.00 due Jan 22, 2027");
    expect(e.text).toBe(
      [
        "Hello Marcus Hale,",
        "Thank you for your patience.",
        "Marrow & Lisle LLP has sent you invoice ML-2026-0147 for Ridgeway acquisition review.",
        "Invoice: ML-2026-0147\nAmount due: $1,700.00\nDue: Jan 22, 2027",
        "View and pay online:\nhttps://spector.example/pay/abc",
        "The invoice is attached as a PDF.",
        "If you have a question about this invoice, reply to this email.",
        "Marrow & Lisle LLP",
      ].join("\n\n"),
    );
    expect(e.html).toContain("Marrow &amp; Lisle LLP");
    expect(e.html).toContain('href="https://spector.example/pay/abc"');
  });

  it("carries the firm's letterhead: its logo or its name in its color, its button, and its contact lines", () => {
    const letterhead = { color: "#0f766e", contact: "400 Elm Street\n<b>Suite 2</b>" };
    const named = billingEmail(facts({ letterhead }));
    expect(named.html).toContain('font-weight:bold;color:#0f766e">Marrow &amp; Lisle LLP</p>');
    expect(named.html).toContain("background:#0f766e");
    expect(named.html).toContain("400 Elm Street<br>&lt;b&gt;Suite 2&lt;/b&gt;</p>");
    expect(named.text.endsWith("Marrow & Lisle LLP\n400 Elm Street\n<b>Suite 2</b>")).toBe(true);
    const drawn = billingEmail(facts({ letterhead: { ...letterhead, contact: null, picture: { src: "cid:logo", width: 120, height: 30 } } }));
    expect(drawn.html).toContain('<img src="cid:logo" alt="Marrow &amp; Lisle LLP" width="120" height="30"');
    expect(drawn.text.endsWith("Marrow & Lisle LLP")).toBe(true);
    expect(billingEmail(facts()).html).toContain("background:#1f4fd8");
  });

  it("says what the client's own credit paid, and asks for nothing once it paid it all", () => {
    const part = billingEmail(facts({ amountDueCents: 140000, clientCreditCents: 30000 }));
    expect(part.subject).toContain("$1,400.00 due Jan 22, 2027");
    expect(part.text).toContain("Amount due: $1,400.00\nInvoice total: $1,700.00\nPaid by your credit: $300.00\nDue: Jan 22, 2027");
    const all = billingEmail(facts({ amountDueCents: 0, clientCreditCents: 170000, payUrl: null }));
    expect(all.subject).toBe("Invoice ML-2026-0147 from Marrow & Lisle LLP: paid by your credit");
    expect(all.text).toContain("Your credit with the firm paid it, so nothing is due.");
    expect(all.text).not.toContain("Due:");
    const kept = billingEmail(facts({ kind: "credit_note", creditNumber: "ML-2026-0147-CN-01", amountCents: 50000, amountDueCents: 0, keptCents: 30000 }));
    expect(kept.text).toContain("$300.00 of it is kept as your credit, toward a later invoice.");
    expect(kept.text).toContain("Kept as your credit: $300.00");
  });

  it("reminders read differently before, on and after the due date, and a partly paid invoice shows both figures", () => {
    expect(billingEmail(facts({ kind: "reminder", reminderOffset: -3 })).subject).toBe("Reminder: invoice ML-2026-0147 from Marrow & Lisle LLP is due Jan 22, 2027");
    expect(billingEmail(facts({ kind: "reminder", reminderOffset: 0 })).subject).toBe("Reminder: invoice ML-2026-0147 from Marrow & Lisle LLP is due today");
    const late = billingEmail(facts({ kind: "reminder", reminderOffset: 14, amountDueCents: 70000 }));
    expect(late.subject).toBe("Past due: invoice ML-2026-0147 from Marrow & Lisle LLP was due Jan 22, 2027");
    expect(late.text).toContain("due on Jan 22, 2027, is 14 days past due and has not been paid in full.");
    expect(late.text).toContain("If you have already sent payment, thank you, and please disregard this message.");
    expect(late.text).toContain("Amount due: $700.00\nInvoice total: $1,700.00");
  });

  it("a receipt thanks the client and shows what remains; a paid invoice carries no pay link", () => {
    const e = billingEmail(facts({ kind: "receipt", amountCents: 170000, amountDueCents: 0, pdfAttached: false, paidOn: "2027-01-20", paidBy: "Card ending 4242" }));
    expect(e.text).toContain("Payment received: $1,700.00\nReceived on: Jan 20, 2027\nPaid by: Card ending 4242\nInvoice: ML-2026-0147");
    expect(e.subject).toBe("Receipt from Marrow & Lisle LLP: $1,700.00 received on invoice ML-2026-0147");
    expect(e.text).toContain("Balance remaining: $0.00");
    expect(e.text).not.toContain("pay online");
    expect(e.html).not.toContain("href=");
  });

  it("a credit note says what came off, what is left and what the client should read; one that settles the invoice carries no pay link", () => {
    const credit = { kind: "credit_note" as const, creditNumber: "ML-2026-0147-CN-01", amountCents: 20000, creditedCents: 20000, amountDueCents: 150000, creditNote: "The reporter was billed twice." };
    const e = billingEmail(facts(credit));
    expect(e.subject).toBe("Credit note from Marrow & Lisle LLP: $200.00 off invoice ML-2026-0147");
    expect(e.text).toContain("has issued credit note ML-2026-0147-CN-01 for $200.00 on invoice ML-2026-0147, for Ridgeway acquisition review.\n\nThe reporter was billed twice.");
    expect(e.text).toContain("Credit note: ML-2026-0147-CN-01\nCredit: $200.00\nInvoice: ML-2026-0147\nAmount now due: $1,500.00\nDue: Jan 22, 2027");
    expect(e.text).toContain("The credit note is attached as a PDF.");
    // A bank transfer on its way already covers the rest: the client isn't asked for it again.
    const covered = billingEmail(facts({ ...credit, processingCents: 150000 }));
    expect(covered.text).toContain("Bank transfer on its way: $1,500.00\nAmount now due: $0.00");
    expect(covered.text).toContain("Nothing more is due on this invoice.");
    expect(covered.text).not.toContain("spector.example");
    const settled = billingEmail(facts({ ...credit, amountCents: 170000, amountDueCents: 0 }));
    expect(settled.text).toContain("Nothing more is due on this invoice.");
    expect(settled.text).not.toContain("spector.example");
  });

  it("a refund says how much, where to and when, what is due now, and asks for nothing on a void invoice", () => {
    const refund = { kind: "refund" as const, amountCents: 40000, amountDueCents: 40000, refundTo: "Card ending 4242", pdfAttached: false };
    const card = billingEmail(facts(refund));
    expect(card.subject).toBe("Refund from Marrow & Lisle LLP: $400.00 on invoice ML-2026-0147");
    expect(card.text).toContain("Your bank may take a few days to show it.");
    expect(card.text).toContain("Refund: $400.00\nRefunded to: Card ending 4242\nInvoice: ML-2026-0147\nAmount now due: $400.00\nDue: Jan 22, 2027");
    expect(card.text).toContain("https://spector.example/pay/abc");
    expect(card.text).not.toContain("attached");
    const bank = billingEmail(facts({ ...refund, amountDueCents: 0, payUrl: null, refundTo: "Your bank account", refundArrivesOn: "2026-12-21", creditNumber: "ML-2026-0147-CN-01" }));
    expect(bank.text).toContain("It should reach your bank by Dec 21, 2026.");
    expect(bank.text).toContain("Credit note: ML-2026-0147-CN-01\nAmount now due: $0.00");
    const voided = billingEmail(facts({ ...refund, payUrl: null, invoiceVoid: true }));
    expect(voided.text).not.toMatch(/due/i);
  });

  it("an invoice sent after a credit note shows the credit, and one that replaces another says so", () => {
    expect(billingEmail(facts({ amountDueCents: 150000, creditedCents: 20000 })).text).toContain("Amount due: $1,500.00\nInvoice total: $1,700.00\nCredited: $200.00");
    expect(billingEmail(facts({ replacesNumber: "ML-2026-0140" })).text).toContain("It replaces invoice ML-2026-0140, which is void.");
  });

  it("what a person typed can't add a header or markup, and several recipients get a plain greeting", () => {
    const e = billingEmail(facts({ firmName: "Firm\r\nBcc: someone@example.com", note: "<script>x</script>", to: [{ name: "A", email: "a@example.com" }, { name: "B", email: "b@example.com" }] }));
    expect(e.subject).not.toMatch(/[\r\n]/);
    expect(e.html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(e.text.startsWith("Hello,\n\n")).toBe(true);
  });

  it("names a schedule step in words", () => {
    expect([-3, -1, 0, 7].map(reminderStepText)).toEqual(["3 days before the due date", "1 day before the due date", "on the due date", "7 days after the due date"]);
  });
});
