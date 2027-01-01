import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CheckResult } from "../checks";
import { decideEvidence, decideSupport, FACT_READ_GRACE_MS, factStanding, factVersion, pageDisputed, readingNow, spanNow, spanReading, SUPPORT_REASONS, supportReasons, type RecordReading } from "./support";

const ASKED = "2026-03-12T15:00:00.000Z";
const before = (ms: number) => new Date(Date.parse(ASKED) - ms).toISOString();
const after = (ms: number) => new Date(Date.parse(ASKED) + ms).toISOString();

describe("a page whose text was found to differ from its image", () => {
  const c = (outcome: "matches" | "differs", start: number, end: number) => ({ outcome, start, end });
  it("is to be checked until a newer look settles all of what differed", () => {
    expect(pageDisputed([])).toBe(false);
    expect(pageDisputed([c("matches", 0, 100)])).toBe(false);
    expect(pageDisputed([c("differs", 10, 20)])).toBe(true);
    expect(pageDisputed([c("matches", 0, 100), c("differs", 10, 20)])).toBe(false);
    expect(pageDisputed([c("matches", 15, 100), c("differs", 10, 20)])).toBe(true);
    expect(pageDisputed([c("differs", 10, 20), c("matches", 0, 100)])).toBe(true);
    expect(pageDisputed([c("matches", 10, 20), c("differs", 10, 20), c("differs", 40, 50)])).toBe(true);
  });
});

describe("a stored citation's printed number", () => {
  const page = (over: object = {}) => ({ quality: "ok" as const, revision: 1, comparisons: [], ...over });
  it("is the page's own once it's known, and otherwise what the citation was saved with", () => {
    const old: { page: number; printedPage?: string } = { page: 4 };
    expect(spanNow(old, page({ printedPage: "12" }))).toEqual({ page: 4, printedPage: "12" });
    for (const unknown of [page(), page({ printedPage: null }), null, undefined, "unread" as const]) {
      expect(spanNow(old, unknown)).toEqual({ page: 4 });
      expect(spanNow({ page: 4, printedPage: "12" }, unknown)).toEqual({ page: 4, printedPage: "12" });
    }
    expect(old).toEqual({ page: 4 });
  });
});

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

describe("factStanding (D, Slice 4)", () => {
  const now = { versionId: "v2", retired: false, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-06-01T00:00:00.000Z", versionIds: ["v1", "v2"] };
  it("a statement that names its version stands only on the fact's newest", () => {
    expect(factStanding({ versionId: "v2" }, now, null)).toBe("current");
    expect(factStanding({ versionId: "v1" }, now, "2026-12-01T00:00:00.000Z")).toBe("changed");
    expect(factStanding({ versionId: "v9" }, now, "2026-12-01T00:00:00.000Z")).toBe("unproven");
  });
  it("a retired fact is said as retired, and a fact that isn't there as missing", () => {
    expect(factStanding({ versionId: "v2" }, { ...now, retired: true }, null)).toBe("retired");
    expect(factStanding({ versionId: "v2" }, null, null)).toBe("missing");
  });
  it("a statement from before versions were kept falls back to the time rule", () => {
    expect(factStanding({}, now, "2026-12-01T00:00:00.000Z")).toBe("current");
    expect(factStanding({}, now, "2026-05-01T00:00:00.000Z")).toBe("changed");
    expect(factStanding({}, now, null)).toBe("unproven");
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
    expect(decideEvidence({ kind: "record", placed: false, support: undefined, reading: { quality: "ok" } }).status).toBe("unverified");
    expect(decideEvidence({ kind: "record", placed: true, support: undefined, reading: { quality: "ok" } }).status).toBe("needs_review");
    expect(decideEvidence({ kind: "record", placed: true, support: null, reading: { quality: "ok" } }).status).toBe("needs_review");
    expect(decideEvidence({ kind: "record", placed: true, support: support("pass"), reading: { quality: "ok" } }).status).toBe("verified");
    expect(decideEvidence({ kind: "record", placed: true, support: support("fail"), reading: { quality: "ok" } }).status).toBe("fails");
    expect(decideEvidence({ kind: "record", placed: true, support: support("uncertain"), reading: { quality: "ok" } }).status).toBe("needs_review");
    expect(decideEvidence({ kind: "record", placed: true, support: support("out_of_coverage"), reading: { quality: "ok" } }).status).toBe("unverified");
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
    expect(decideEvidence({ kind: "fact", version: "current", label: "verified" }).status).toBe("verified");
    expect(decideEvidence({ kind: "fact", version: "current", label: "client_reported" })).toMatchObject({ status: "unverified", reasons: ["fact_client_reported"] });
    expect(decideEvidence({ kind: "fact", version: "current", label: "attorney_interpretation" })).toMatchObject({ status: "unverified", reasons: ["fact_interpretation"] });
    expect(decideEvidence({ kind: "fact", version: "current", label: "unresolved" })).toMatchObject({ status: "needs_review", reasons: ["fact_unresolved"] });
    expect(decideEvidence({ kind: "fact", version: "retired", label: "verified" })).toMatchObject({ status: "needs_review", reasons: ["fact_retired"] });
    expect(decideEvidence({ kind: "fact", version: "changed", label: "verified" })).toMatchObject({ status: "needs_review", reasons: ["source_changed"] });
    expect(decideEvidence({ kind: "fact", version: "unproven", label: "verified" })).toMatchObject({ status: "needs_review", reasons: ["version_unproven"] });
    expect(decideEvidence({ kind: "fact", version: "missing", label: "verified" })).toMatchObject({ status: "unverified", reasons: ["source_missing"] });
    expect(decideEvidence({ kind: "fact", version: "unread", label: "verified" })).toMatchObject({ status: "unverified", reasons: ["source_unread"] });
  });

  it("never mentions a model provider (browser-safe)", () => {
    expect(readFileSync(join(__dirname, "support.ts"), "utf8")).not.toMatch(/anthropic|claude|openai|opus|sonnet|haiku|fable/i);
  });
});

describe("a record quote on a doubtful page (D, Slice 3)", () => {
  const pass: CheckResult = { kind: "proposition_support", outcome: "pass", performedBy: "auditor_model", reason: "The passage says this." };
  const fail: CheckResult = { ...pass, outcome: "fail", reason: "The passage doesn't say this." };
  const record = (support: CheckResult | null | undefined, reading: RecordReading) =>
    decideEvidence({ kind: "record", placed: true, support, reading });

  it("is Verified only on a clearly read page whose review passed", () => {
    expect(record(pass, { quality: "ok" })).toEqual({ status: "verified", reasons: ["support_passed"], reviewNeeded: false });
  });

  it("can't be Verified on low-confidence text, whatever the reviewer said", () => {
    expect(record(pass, { quality: "low_confidence" })).toEqual({ status: "needs_review", reasons: ["source_doubtful"], reviewNeeded: true });
  });

  it("can't be Verified when nothing recorded how the page was read", () => {
    expect(record(pass, spanReading({}))).toEqual({ status: "needs_review", reasons: ["reading_unknown"], reviewNeeded: true });
    expect(spanReading({ quality: "ok" })).toEqual({ quality: "ok" });
  });

  it("still fails when the review failed, doubtful page or not", () => {
    expect(record(fail, { quality: "low_confidence" }).status).toBe("fails");
  });

  it("a canceled or missing review is Needs review on a clear page too", () => {
    expect(record(null, { quality: "ok" })).toEqual({ status: "needs_review", reasons: ["support_unchecked"], reviewNeeded: true });
    expect(record(undefined, { quality: "low_confidence" }).reasons).toEqual(["support_unchecked", "source_doubtful"]);
  });

  it("a person's comparison with the image lifts the doubt, for that reading only", () => {
    expect(record(pass, { quality: "low_confidence", compared: "matches" }).status).toBe("verified");
    expect(record(pass, { quality: null, compared: "matches" }).status).toBe("verified");
    expect(record(pass, { quality: "ok", compared: "differs" })).toEqual({ status: "needs_review", reasons: ["reading_disputed"], reviewNeeded: true });
    // A comparison never stands in for the support review.
    expect(record(undefined, { quality: "low_confidence", compared: "matches" }).reasons).toEqual(["support_unchecked"]);
  });

  it("a corrected page puts the quote back to Needs review, whatever was approved on the old text", () => {
    expect(record(pass, { quality: "ok", changed: true, compared: "matches" })).toEqual({ status: "needs_review", reasons: ["source_changed"], reviewNeeded: true });
  });

  it("a quote code couldn't place is Unverified, with nothing borrowed from the page", () => {
    expect(supportReasons({ kind: "record", placed: false, support: pass, reading: { quality: "ok" } })).toEqual(["not_placed"]);
  });
});

describe("readingNow: a stored quote against its page today", () => {
  const span = { start: 10, end: 40, quality: "low_confidence" as const, revision: 2 };
  const page = (over: Partial<Parameters<typeof readingNow>[1] & object> = {}) => ({ quality: "low_confidence", revision: 2, comparisons: [], ...over });

  it("with no lookup, the span speaks for itself", () => {
    expect(readingNow(span, undefined)).toEqual({ quality: "low_confidence" });
  });

  it("a failed lookup and a missing page are said as such, never as unchanged", () => {
    expect(readingNow(span, "unread")).toEqual({ quality: "low_confidence", unread: true });
    expect(readingNow(span, null)).toEqual({ quality: "low_confidence", missing: true });
    const pass: CheckResult = { kind: "proposition_support", outcome: "pass", performedBy: "auditor_model", reason: "Yes." };
    expect(decideEvidence({ kind: "record", placed: true, support: pass, reading: readingNow({ ...span, quality: "ok" }, "unread") }).status).toBe("unverified");
    expect(decideEvidence({ kind: "record", placed: true, support: pass, reading: readingNow({ ...span, quality: "ok" }, null) }).status).toBe("unverified");
  });

  it("a page corrected since the quote was taken reads as changed, whatever was compared", () => {
    expect(readingNow(span, page({ revision: 3, comparisons: [{ start: 0, end: 100, outcome: "matches" }] }))).toEqual({ quality: "low_confidence", changed: true });
  });

  it("a quote newer than the lookup speaks for itself", () => {
    expect(readingNow({ ...span, revision: 3 }, page({ revision: 2 }))).toEqual({ quality: "low_confidence" });
  });

  it("the newest comparison that covers the whole quote decides; one that covers part of it doesn't count", () => {
    expect(readingNow(span, page({ comparisons: [{ start: 10, end: 40, outcome: "matches" }] })).compared).toBe("matches");
    expect(readingNow(span, page({ comparisons: [{ start: 0, end: 200, outcome: "differs" }, { start: 10, end: 40, outcome: "matches" }] })).compared).toBe("differs");
    expect(readingNow(span, page({ comparisons: [{ start: 12, end: 40, outcome: "matches" }, { start: 10, end: 39, outcome: "matches" }] })).compared).toBeNull();
    // A member who disputes part of the quote disputes the quote, even after an earlier "matches" of the whole page.
    expect(readingNow(span, page({ comparisons: [{ start: 20, end: 25, outcome: "differs" }, { start: 0, end: 200, outcome: "matches" }] })).compared).toBe("differs");
    expect(readingNow(span, page({ comparisons: [{ start: 0, end: 200, outcome: "matches" }, { start: 20, end: 25, outcome: "differs" }] })).compared).toBe("matches");
    // One that only borders it doesn't.
    expect(readingNow(span, page({ comparisons: [{ start: 40, end: 60, outcome: "differs" }] })).compared).toBeNull();
  });

  it("an older span with no revision is proven only on a page that was never corrected", () => {
    const old = { start: 10, end: 40 };
    expect(readingNow(old, page({ revision: 1, quality: "ok" }))).toEqual({ quality: "ok", compared: null });
    expect(readingNow(old, page({ revision: 1 }))).toEqual({ quality: "low_confidence", compared: null });
    expect(readingNow(old, page({ revision: 2, quality: "ok" }))).toEqual({ quality: null, changed: true });
    expect(readingNow(old, page({ revision: 1, quality: "unreadable" })).quality).toBeNull();
  });
});

describe("a quote whose words are on its page more than once (D, Slice 6)", () => {
  const span = { start: 40, end: 55, quality: "ok" as const, revision: 1 };
  const page = (picked: { start: number; end: number } | null) => ({ quality: "ok", revision: 1, comparisons: [], repeats: [{ start: 40, end: 55, of: 2, picked }] });
  const decide = (reading: RecordReading) => decideEvidence({ kind: "record", placed: true, support: { outcome: "pass" } as CheckResult, reading });

  it("needs review until a member says which place is meant, whatever the support review said", () => {
    expect(decide(readingNow(span, page(null)))).toMatchObject({ status: "needs_review", reasons: ["passage_ambiguous"] });
    expect(decide(readingNow(span, page({ start: 40, end: 55 }))).status).toBe("verified");
    expect(decide(readingNow(span, page({ start: 90, end: 105 }))).status).toBe("verified");
  });

  it("a quote placed among several places is not Verified even before its page is looked up", () => {
    const fresh = { ...span, places: 2 };
    expect(decide(readingNow(fresh, undefined))).toMatchObject({ status: "needs_review", reasons: ["passage_ambiguous"] });
    // A lookup that didn't reach the repeats leaves the span's own count standing; one that did decides.
    expect(decide(readingNow(fresh, { quality: "ok", revision: 1, comparisons: [] })).status).toBe("needs_review");
    expect(decide(readingNow(fresh, page({ start: 90, end: 105 }))).status).toBe("verified");
    expect(decide(readingNow(span, undefined)).status).toBe("verified");
  });

  it("a person's 'matches' of the text doesn't say which place, and another quote on the page isn't touched", () => {
    const compared = { ...page(null), comparisons: [{ start: 40, end: 55, outcome: "matches" as const }] };
    expect(decide(readingNow(span, compared)).reasons).toEqual(["passage_ambiguous"]);
    expect(decide(readingNow({ ...span, start: 0, end: 10 }, page(null))).status).toBe("verified");
  });
});

describe("a quote on a page that a person typed in", () => {
  const pass: CheckResult = { kind: "proposition_support", outcome: "pass", performedBy: "auditor_model", reason: "The passage says this." };
  const decide = (reading: RecordReading) => decideEvidence({ kind: "record", placed: true, support: pass, reading });
  // As a citation stores it (`citedReading`): a quality every version of the app knows, and the mark beside it.
  const span = { start: 10, end: 40, quality: "low_confidence" as const, typed: true, revision: 2 };
  const page = (over: Partial<Parameters<typeof readingNow>[1] & object> = {}) => ({ quality: "typed", revision: 2, comparisons: [], ...over });

  it("needs review because a person typed it, and that is the reason given, not that the page was hard to read", () => {
    for (const now of [undefined, page()]) expect(decide(readingNow(span, now))).toEqual({ status: "needs_review", reasons: ["source_typed"], reviewNeeded: true });
    expect(SUPPORT_REASONS.source_typed).toBe("needs_review");
  });

  it("stands once somebody has compared it with the page image, and is disputed when it differs", () => {
    expect(decide(readingNow(span, page({ comparisons: [{ start: 0, end: 90, outcome: "matches" }] }))).status).toBe("verified");
    expect(decide(readingNow(span, page({ comparisons: [{ start: 12, end: 20, outcome: "differs" }] }))).reasons).toEqual(["reading_disputed"]);
  });

  it("says the page changed when what was typed is corrected after the quote was taken", () => {
    expect(readingNow(span, page({ revision: 3 }))).toMatchObject({ typed: true, changed: true });
    expect(decide(readingNow(span, page({ revision: 3, comparisons: [{ start: 0, end: 90, outcome: "matches" }] }))).reasons).toEqual(["source_changed"]);
  });

  it("is said to be typed by the page itself when the quote was stored without a reading", () => {
    expect(readingNow({ start: 10, end: 40, revision: 2 }, page())).toEqual({ quality: "low_confidence", typed: true, compared: null });
    // Before it was typed in there was nothing to quote, so an older quote with no revision isn't from this text.
    expect(readingNow({ start: 10, end: 40 }, page())).toEqual({ quality: null, changed: true });
  });
});
