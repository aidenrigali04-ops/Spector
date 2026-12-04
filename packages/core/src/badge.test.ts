import { describe, expect, it } from "vitest";
import { decideBadge, worstBadge } from "./badge";
import { CHECK_KINDS, type CheckKind, type CheckOutcome, type CheckResult } from "./checks";

function check(kind: CheckKind, outcome: CheckOutcome, reason = `${kind}: ${outcome}`): CheckResult {
  return { kind, outcome, performedBy: kind === "proposition_support" ? "auditor_model" : "code", reason };
}

function allPass(overrides: Partial<Record<CheckKind, CheckOutcome>> = {}): CheckResult[] {
  return CHECK_KINDS.map((k) => check(k, overrides[k] ?? "pass"));
}

describe("decideBadge", () => {
  it("is green only when all six checks pass", () => {
    expect(decideBadge(allPass()).badge).toBe("verified");
  });

  it("is red when nothing was checked", () => {
    expect(decideBadge([]).badge).toBe("unverified");
  });

  it("never shows green when a check is missing (uncertain rounds down)", () => {
    const missingTreatment = allPass().filter((c) => c.kind !== "treatment");
    const d = decideBadge(missingTreatment);
    expect(d.badge).toBe("caution");
    expect(d.decidingChecks).toContain("treatment");
  });

  it("rounds uncertain down to amber, never up", () => {
    expect(decideBadge(allPass({ proposition_support: "uncertain" })).badge).toBe("caution");
  });

  it("is red when the case does not exist, regardless of other checks", () => {
    const d = decideBadge([check("existence", "fail", "No case at 925 F.3d 1339")]);
    expect(d.badge).toBe("unverified");
    expect(d.reasons).toEqual(["No case at 925 F.3d 1339"]);
  });

  it("is red on a misquote", () => {
    expect(decideBadge(allPass({ quote_fidelity: "fail" })).badge).toBe("unverified");
  });

  it("is amber on negative treatment", () => {
    expect(decideBadge(allPass({ treatment: "warn" })).badge).toBe("caution");
  });

  it("allows not_applicable for quote and pin cite, but not for must-pass checks", () => {
    expect(decideBadge(allPass({ quote_fidelity: "not_applicable", pin_cite: "not_applicable" })).badge).toBe(
      "verified",
    );
    expect(decideBadge(allPass({ proposition_support: "not_applicable" })).badge).toBe("caution");
    expect(decideBadge(allPass({ existence: "not_applicable" })).badge).toBe("caution");
  });

  it("is grey (not red) when the source is outside verified coverage", () => {
    const results = CHECK_KINDS.map((k) => check(k, "out_of_coverage"));
    expect(decideBadge(results).badge).toBe("out_of_coverage");
  });

  it("keeps the worse result when a check ran twice, so a retry cannot upgrade a badge", () => {
    const results = [...allPass({ quote_fidelity: "fail" }), check("quote_fidelity", "pass")];
    expect(decideBadge(results).badge).toBe("unverified");
  });
});

describe("worstBadge", () => {
  it("orders red > amber > grey > green", () => {
    expect(worstBadge(["verified", "out_of_coverage"])).toBe("out_of_coverage");
    expect(worstBadge(["out_of_coverage", "caution"])).toBe("caution");
    expect(worstBadge(["caution", "unverified", "verified"])).toBe("unverified");
  });

  it("treats an empty list as unverified", () => {
    expect(worstBadge([])).toBe("unverified");
  });
});
