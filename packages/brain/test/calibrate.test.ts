import { describe, expect, it } from "vitest";
import { propositionSupportCheck } from "../src/calibrate";
import type { ClaimAudit } from "../src/contracts";
import { EvidenceLedger } from "../src/ledger";
import { PALSGRAF_P1 } from "./fixtures";

const ledger = new EvidenceLedger([PALSGRAF_P1]);
const audit = (o: Partial<ClaimAudit>): ClaimAudit => ({
  claimId: "C1",
  verdict: "supported",
  supportingQuote: "The risk reasonably to be perceived defines the duty to be obeyed",
  reason: "Direct statement of the rule.",
  ...o,
});

describe("propositionSupportCheck", () => {
  it("passes when the auditor agrees AND its supporting quote is really in the passage", () => {
    const r = propositionSupportCheck({ audit: audit({}), citedPassageIds: ["P1"], ledger });
    expect(r.outcome).toBe("pass");
    expect(r.evidencePassageId).toBe("P1");
  });

  it("rounds down when the auditor invents its supporting quote", () => {
    const r = propositionSupportCheck({
      audit: audit({ supportingQuote: "Airlines owe the highest duty of care" }),
      citedPassageIds: ["P1"],
      ledger,
    });
    expect(r.outcome).toBe("uncertain");
  });

  it("a scrap of the opinion is no proof: part of a word, or fewer than four words", () => {
    for (const supportingQuote of ["the", "perceive", "to be perceived", "isk reasonably to be perceived defines"]) {
      const r = propositionSupportCheck({ audit: audit({ supportingQuote }), citedPassageIds: ["P1"], ledger });
      expect([supportingQuote, r.outcome]).toEqual([supportingQuote, "uncertain"]);
      expect(r.evidenceText).toBeUndefined();
    }
  });

  it("a short passage of a record is proof as it stands, in whole words", () => {
    const record = new EvidenceLedger([{ ...PALSGRAF_P1, id: "R1", sourceKind: "record", text: "No fracture." }]);
    const check = (supportingQuote: string) =>
      propositionSupportCheck({ audit: audit({ supportingQuote }), citedPassageIds: ["R1"], ledger: record }).outcome;
    expect(check("No fracture.")).toBe("pass");
    expect(check("No fract")).toBe("uncertain");
  });

  it("one word of a record is a scrap, unless it's all the record says", () => {
    const check = (text: string, supportingQuote: string) =>
      propositionSupportCheck({
        audit: audit({ supportingQuote }),
        citedPassageIds: ["R1"],
        ledger: new EvidenceLedger([{ ...PALSGRAF_P1, id: "R1", sourceKind: "record", text }]),
      }).outcome;
    expect(check("The patient was seen on June 3.", "the")).toBe("uncertain");
    expect(check("The patient was seen on June 3.", "patient.")).toBe("uncertain");
    expect(check("The patient was seen on June 3.", "June 3")).toBe("pass");
    expect(check("Denied.", "Denied.")).toBe("pass");
  });

  it("shows the source's own words, not the reviewer's copy of them", () => {
    const text = "It held that  the “duty of care”\nis owed to passengers.";
    const own = new EvidenceLedger([{ ...PALSGRAF_P1, text }]);
    const r = propositionSupportCheck({
      audit: audit({ supportingQuote: 'The "duty of care" is owed to passengers' }),
      citedPassageIds: ["P1"],
      ledger: own,
    });
    expect(r.outcome).toBe("pass");
    expect(r.evidenceText).toBe("the “duty of care” is owed to passengers");
  });

  it("fails when the source does not support or contradicts the claim", () => {
    expect(propositionSupportCheck({ audit: audit({ verdict: "unsupported" }), citedPassageIds: ["P1"], ledger }).outcome).toBe(
      "fail",
    );
    expect(propositionSupportCheck({ audit: audit({ verdict: "contradicted" }), citedPassageIds: ["P1"], ledger }).outcome).toBe(
      "fail",
    );
  });

  it("is amber (uncertain) when the auditor and the tie-breaker disagree", () => {
    const r = propositionSupportCheck({
      audit: audit({}),
      tiebreak: audit({ verdict: "unsupported" }),
      citedPassageIds: ["P1"],
      ledger,
    });
    expect(r.outcome).toBe("uncertain");
    expect(r.performedBy).toBe("tiebreaker_model");
  });

  it("warns on partial support", () => {
    expect(
      propositionSupportCheck({ audit: audit({ verdict: "partially_supported" }), citedPassageIds: ["P1"], ledger }).outcome,
    ).toBe("warn");
  });
});
