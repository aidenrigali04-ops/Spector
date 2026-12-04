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
