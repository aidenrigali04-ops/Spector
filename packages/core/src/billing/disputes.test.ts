import { describe, expect, it } from "vitest";
import { allocateRefund, refundableCents } from "./corrections";
import {
  DISPUTED_LAST4, DISPUTE_FILE_TYPES, DISPUTE_REASON_LABELS, DISPUTE_REASONS, DISPUTE_STATUS_LABELS, DISPUTE_STATUSES, checkDisputeFile, disputeAnswer,
  disputeIsOpen, disputeLoses,
} from "./disputes";
import { cardLast4, testCardOutcome } from "./payments";

describe("a disputed payment", () => {
  it("starts from Stripe's test card, which pays first", () => {
    expect(testCardOutcome("4000 0000 0000 0259")).toBe("succeeds");
    expect(cardLast4("4000 0000 0000 0259")).toBe(DISPUTED_LAST4);
  });

  it("names every reason and status", () => {
    for (const r of DISPUTE_REASONS) expect(DISPUTE_REASON_LABELS[r]).toBeTruthy();
    for (const s of DISPUTE_STATUSES) expect(DISPUTE_STATUS_LABELS[s]).toBeTruthy();
  });

  it("is open until the bank decides", () => {
    expect(DISPUTE_STATUSES.filter(disputeIsOpen)).toEqual(["needs_response", "under_review"]);
  });

  it("has nothing left to refund or keep", () => {
    const p = { id: "a", amountCents: 50000, refundedCents: 10000, disputedCents: 40000 };
    expect(refundableCents(p)).toBe(0);
    expect(allocateRefund([p, { id: "b", amountCents: 5000, refundedCents: 0 }], 5000)).toEqual([{ paymentId: "b", amountCents: 5000 }]);
  });

  it("is lost when the answer holds the test phrase", () => {
    expect(disputeLoses("Here is the invoice. losing_evidence")).toBe(true);
    expect(disputeLoses("LOSING_EVIDENCE")).toBe(true);
    expect(disputeLoses("Here is the invoice.")).toBe(false);
    expect(disputeLoses(null)).toBe(false);
  });
});

describe("the answer Spector starts", () => {
  const facts = { firmName: "Hale & Ortiz", number: "HO-2026-0412", totalCents: 125000, issuedOn: "2026-12-02", paidCents: 125000, paidOn: "2026-12-10", last4: "0259" };

  it("gives the dates and amounts, and nothing about the work", () => {
    expect(disputeAnswer({ ...facts, sentOn: "2026-12-02", viewedOn: "2026-12-05" })).toBe(
      "Hale & Ortiz issued invoice HO-2026-0412 for $1,250.00 on Dec 2, 2026 for legal services.\n" +
        "It was emailed to the client on Dec 2, 2026.\n" +
        "The client opened it on Dec 5, 2026.\n" +
        "The client paid $1,250.00 on Dec 10, 2026 on the invoice's payment page, with the card ending 0259.",
    );
  });

  it("leaves out what didn't happen", () => {
    const text = disputeAnswer(facts);
    expect(text).not.toContain("emailed");
    expect(text).not.toContain("opened");
    expect(text.split("\n")).toHaveLength(2);
  });
});

describe("files for the bank", () => {
  it("takes PDFs and pictures", () => {
    expect(DISPUTE_FILE_TYPES).toEqual(["application/pdf", "image/jpeg", "image/png"]);
    expect(checkDisputeFile({ type: "application/pdf", size: 1000 }, [])).toBeNull();
    expect(checkDisputeFile({ type: "text/plain", size: 1000 }, [])).toMatch(/PDF, JPEG or PNG/);
    expect(checkDisputeFile({ type: "image/png", size: 0 }, [])).toMatch(/empty/);
  });

  it("holds the bank's limit for all of them together", () => {
    expect(checkDisputeFile({ type: "image/png", size: 2_000_000 }, [{ size: 3_000_000 }])).toMatch(/4\.5 MB/);
    expect(checkDisputeFile({ type: "image/png", size: 10 }, Array.from({ length: 5 }, () => ({ size: 10 })))).toMatch(/5 files/);
  });
});
