import type { Negotiation } from "@spector/db";
import { describe, expect, it } from "vitest";
import { parseAmount, timelineCsv } from "./offers-copy";

const negotiation: Negotiation = {
  id: "n1",
  title: "Settlement with Orbit Parts",
  counterparty: "Orbit Parts Inc",
  openedByName: "Paul Okafor",
  openedAt: "2026-12-01T10:00:00.000Z",
  decision: "awaiting_instruction",
  latestRevision: 2,
  instructedRevision: 1,
  events: [
    { id: "e1", revision: 1, kind: "offer", madeBy: "theirs", amountCents: 25_000_000, currency: "USD", paymentTerms: "30 days", conditions: null, otherTerms: null, expiresAt: null, source: "Letter, 1 Dec", note: null, correctsRevision: null, correctedByRevision: null, loggedByName: "Paul Okafor", loggedAt: "2026-12-01T10:00:00.000Z" },
    { id: "e2", revision: 2, kind: "counteroffer", madeBy: "ours", amountCents: 60_000_000, currency: "USD", paymentTerms: null, conditions: "=HYPERLINK(\"x\")", otherTerms: null, expiresAt: null, source: "Our letter, \"final\"", note: null, correctsRevision: null, correctedByRevision: null, loggedByName: "Priya Shah", loggedAt: "2026-12-04T10:00:00.000Z" },
  ],
  instructions: [
    { id: "c1", answersRevision: 1, instruction: "counter", detail: null, counterCents: 60_000_000, givenAt: "2026-12-02T10:00:00.000Z", channel: "phone", speaker: "Dana Whitfield, CFO", correctsId: null, corrected: false, recordedByName: "Priya Shah", recordedAt: "2026-12-02T10:05:00.000Z" },
  ],
  counselNotes: [
    { id: "o1", kind: "assessment", againstRevision: 1, body: "Hold out for 45 million", lowCents: 45_000_000, highCents: 60_000_000, givenAt: null, channel: null, recordedByName: "Priya Shah", recordedAt: "2026-12-01T11:00:00.000Z" },
  ],
};

describe("the negotiation timeline's copy", () => {
  it("exports the timeline and the client's instructions, never counsel's notes", () => {
    const csv = timelineCsv(negotiation);
    expect(csv.trim().split("\n")).toHaveLength(4);
    expect(csv).toContain("$250,000");
    expect(csv).toContain("Dana Whitfield, CFO");
    expect(csv).not.toContain("Hold out");
    expect(csv).not.toContain("45,000,000");
    // A formula is defused and a quote is escaped.
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`"Our letter, ""final"""`);
  });

  it("reads typed amounts as whole cents", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("250000")).toBe(25_000_000);
    expect(parseAmount("$250,000.5")).toBe(25_000_050);
    expect(parseAmount("12.345")).toBe(false);
    expect(parseAmount("-5")).toBe(false);
    expect(parseAmount("abc")).toBe(false);
  });
});
