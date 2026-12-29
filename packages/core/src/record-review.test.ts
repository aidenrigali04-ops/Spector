import { describe, expect, it } from "vitest";
import {
  absenceVerdict,
  absenceWithheldCopy,
  isAbsenceClaim,
  pageMatchesQuestion,
  recordScopeLine,
  reviewCovers,
  type RecordScope,
} from "./record-review";

const scope = (covers: boolean | null): RecordScope => ({
  quoted: 6,
  pages: 8,
  review: covers === null ? null : { id: "r", covers, finishedAt: covers ? "2026-12-20" : null },
});

describe("phase D slice 5: every page accounted for", () => {
  it("matches a page by the question's words, including longer forms", () => {
    expect(pageMatchesQuestion("Patient reports lumbar pain before the accident.", "lumbar pain")).toBe(true);
    expect(pageMatchesQuestion("Painful lower back.", "pain")).toBe(true);
    expect(pageMatchesQuestion("Knee sprain.", "lumbar pain")).toBe(false);
    expect(pageMatchesQuestion("anything", "what was the")).toBe(false);
  });

  it("labels a search answer's limited scope", () => {
    expect(recordScopeLine(scope(null))).toBe("Focused search: quoted 6 pages of 8 readable on this matter. Not a full review of the records.");
    expect(recordScopeLine(scope(false))).toContain("Not a full review");
    expect(recordScopeLine(scope(true))).toContain("A full review of every page has also finished.");
  });

  it("finds claims that something is absent from the records, and leaves ordinary negatives alone", () => {
    for (const s of [
      "There is no record of prior back pain.",
      "The records don't mention a prior injury.",
      "Back pain was never documented before March.",
      "Nothing in the records shows treatment before 2025.",
      "No prior complaints of lumbar pain.",
      "The chart does not show any earlier visit.",
      "I could not find any mention of prior treatment.",
      "The records contain no reference to physical therapy.",
      "There is no mention in the records of a prior injury.",
      "None of the records mention a fall.",
      "No records show treatment before the collision.",
      "The records also do not show a referral.",
      "A prior injury does not appear in the records.",
      "Prior back pain is not documented.",
    ]) {
      expect(isAbsenceClaim(s), s).toBe(true);
    }
    for (const s of [
      "The client did not attend the deposition.",
      "Pain improved with therapy.",
      "File the motion by Friday.",
      "The court did not find a violation.",
      "The jury found no negligence.",
      "The injury was not reported to the employer until May.",
    ]) {
      expect(isAbsenceClaim(s), s).toBe(false);
    }
  });

  it("holds back an absence claim unless a covering review exists, and never verifies it", () => {
    expect(absenceVerdict(null)).toBe("withheld");
    expect(absenceVerdict(scope(null))).toBe("withheld");
    expect(absenceVerdict(scope(false))).toBe("withheld");
    expect(absenceVerdict(scope(true))).toBe("unchecked");
    expect(absenceWithheldCopy(scope(null))).toBe(
      "Held back: this says something isn't in the records, but only 6 pages of 8 were searched. Review all records to account for every page.",
    );
  });

  it("lets a review stand for every page only when finished, complete and current", () => {
    const base = { status: "finished" as const, counts: { pending: 0, failed: 0 }, newRecords: 0, removedRecords: 0, changedPages: 0, recordsNotReady: 0 };
    // A record that wasn't ready was never in the review: it can't stand for every page.
    expect(reviewCovers({ ...base, recordsNotReady: 1 })).toBe(false);
    expect(reviewCovers(base)).toBe(true);
    expect(reviewCovers({ ...base, status: "running" })).toBe(false);
    expect(reviewCovers({ ...base, counts: { pending: 0, failed: 1 } })).toBe(false);
    expect(reviewCovers({ ...base, newRecords: 1 })).toBe(false);
    expect(reviewCovers({ ...base, changedPages: 1 })).toBe(false);
    expect(reviewCovers({ ...base, removedRecords: 1 })).toBe(false);
  });
});
