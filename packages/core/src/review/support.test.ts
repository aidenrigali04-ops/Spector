import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decideEvidence, decideSupport, FACT_READ_GRACE_MS, factVersion, SUPPORT_REASONS, supportReasons } from "./support";

const ASKED = "2026-03-12T15:00:00.000Z";
const before = (ms: number) => new Date(Date.parse(ASKED) - ms).toISOString();
const after = (ms: number) => new Date(Date.parse(ASKED) + ms).toISOString();

describe("decideSupport", () => {
  it("applies the fixed order: Fails, then Needs review, then Unverified, then Verified", () => {
    expect(decideSupport(["quote_matches", "source_changed", "support_failed"])).toEqual({ status: "fails", reasons: ["support_failed"], reviewNeeded: true });
    expect(decideSupport(["fact_current", "check_unfinished", "version_unproven"])).toEqual({ status: "needs_review", reasons: ["version_unproven"], reviewNeeded: true });
    expect(decideSupport(["fact_current", "source_missing"])).toEqual({ status: "unverified", reasons: ["source_missing"], reviewNeeded: false });
    expect(decideSupport(["fact_current", "quote_matches", "fact_current"])).toEqual({ status: "verified", reasons: ["fact_current", "quote_matches"], reviewNeeded: false });
  });

  it("is Unverified with no reason at all, never Verified", () => {
    expect(decideSupport([])).toEqual({ status: "unverified", reasons: ["no_source"], reviewNeeded: false });
  });

  it("gives every reason exactly one status", () => {
    for (const status of Object.values(SUPPORT_REASONS)) expect(["fails", "needs_review", "unverified", "verified"]).toContain(status);
  });
});

describe("factVersion", () => {
  const fact = (createdAt: string, updatedAt: string | null) => ({ createdAt, updatedAt });

  it("proves a fact unchanged since before the question was asked", () => {
    expect(factVersion(fact(before(86_400_000), null), ASKED)).toBe("current");
    expect(factVersion(fact(before(86_400_000), before(FACT_READ_GRACE_MS + 1)), ASKED)).toBe("current");
  });

  it("never proves a fact changed after the question, or so close to it the answer may have read either version", () => {
    // March 12 corrected to March 5 the next week.
    expect(factVersion(fact(before(86_400_000), after(7 * 86_400_000)), ASKED)).toBe("changed");
    expect(factVersion(fact(before(86_400_000), before(1_000)), ASKED)).toBe("changed");
  });

  it("is unproven with no question time, or for a fact newer than the question, and missing when deleted", () => {
    expect(factVersion(fact(before(1), null), null)).toBe("unproven");
    expect(factVersion(fact(after(1), null), ASKED)).toBe("unproven");
    expect(factVersion(fact("not a time", null), ASKED)).toBe("unproven");
    expect(factVersion(null, ASKED)).toBe("missing");
  });
});

describe("decideEvidence", () => {
  const support = (outcome: "pass" | "fail" | "warn" | "uncertain" | "not_applicable" | "out_of_coverage") => ({
    kind: "proposition_support" as const,
    outcome,
    performedBy: "auditor_model" as const,
    reason: "r",
  });

  it("decides a record quote by its placement and support review", () => {
    expect(decideEvidence({ kind: "record", placed: false, support: undefined }).status).toBe("unverified");
    expect(decideEvidence({ kind: "record", placed: true, support: undefined }).status).toBe("needs_review");
    expect(decideEvidence({ kind: "record", placed: true, support: null }).status).toBe("needs_review");
    expect(decideEvidence({ kind: "record", placed: true, support: support("pass") }).status).toBe("verified");
    expect(decideEvidence({ kind: "record", placed: true, support: support("fail") }).status).toBe("fails");
    expect(decideEvidence({ kind: "record", placed: true, support: support("uncertain") }).status).toBe("needs_review");
    expect(decideEvidence({ kind: "record", placed: true, support: support("out_of_coverage") }).status).toBe("unverified");
  });

  it("decides quotes and cases, keeping an unfinished check apart from a pending one", () => {
    expect(supportReasons({ kind: "quote", result: undefined, final: false })).toEqual(["check_pending"]);
    expect(supportReasons({ kind: "quote", result: undefined, final: true })).toEqual(["check_unfinished"]);
    expect(decideEvidence({ kind: "quote", result: "exact_with_alterations", final: true }).status).toBe("verified");
    expect(decideEvidence({ kind: "quote", result: "not_found", final: true }).status).toBe("fails");
    expect(decideEvidence({ kind: "case", word: "Needs review", final: true }).status).toBe("needs_review");
    expect(decideEvidence({ kind: "case", word: "Not found", final: true }).status).toBe("fails");
    expect(decideEvidence({ kind: "case", word: null, final: true }).status).toBe("unverified");
  });

  it("never lets a changed, unproven, deleted or unread fact verify", () => {
    expect(decideEvidence({ kind: "fact", version: "current" }).status).toBe("verified");
    expect(decideEvidence({ kind: "fact", version: "changed" })).toMatchObject({ status: "needs_review", reasons: ["source_changed"] });
    expect(decideEvidence({ kind: "fact", version: "unproven" })).toMatchObject({ status: "needs_review", reasons: ["version_unproven"] });
    expect(decideEvidence({ kind: "fact", version: "missing" })).toMatchObject({ status: "unverified", reasons: ["source_missing"] });
    expect(decideEvidence({ kind: "fact", version: "unread" })).toMatchObject({ status: "unverified", reasons: ["source_unread"] });
  });

  it("never mentions a model provider (browser-safe)", () => {
    expect(readFileSync(join(__dirname, "support.ts"), "utf8")).not.toMatch(/anthropic|claude|openai|opus|sonnet|haiku|fable/i);
  });
});
