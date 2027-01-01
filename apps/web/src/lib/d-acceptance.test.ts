// @vitest-environment jsdom
import { decideEvidence, factStanding, readingNow, type CheckResult } from "@spector/core";
import { describe, expect, it } from "vitest";
import { recordCitationText, recordSupportStatus } from "@/components/results/chat-answer-card";
import { buildDefenseReport, defenseReportText, reportCitationsCsv, type DefenseFact } from "./defense-report";

/**
 * Track D's release tests (slice 8): the review-focus cases of docs/phases/d-defensible-core.md that the app
 * decides. Each is also covered where it was built; they are gathered here so one file says whether the track's
 * promises still hold. Page 7 of 8, walls and concurrent edits are decided by the database
 * (`packages/db/test/d-acceptance.test.ts`).
 */
const base = {
  question: "When was the client first treated?",
  matterName: "Ridgeway acquisition review",
  askedAt: "2026-03-13T10:00:00.000Z",
  timeZone: "America/New_York",
  work: [{ purpose: "compose" }],
  origin: "https://spector.example",
};

describe("1. A corrected fact", () => {
  const answer = {
    kind: "answer",
    final: true,
    answer: {
      bottomLine: "The client was first treated on March 12.",
      why: [{ point: "The first treatment was on March 12.", source: { kind: "fact", factId: "fact-1", versionId: "v1" } }],
      missing: [],
      nextStep: "",
      notInRecord: false,
    },
    sources: [],
  };
  const v = (id: string, value: string, classification: DefenseFact["classification"], cause: string, at: string) => ({ id, label: "First treatment", value, classification, cause, byName: "Dana", at });
  // Saved on March 12 as verified; corrected to March 5 after the answer, then verified again.
  const fact: DefenseFact = {
    id: "fact-1",
    label: "First treatment",
    value: "March 5",
    approvedByName: "Dana",
    createdAt: "2026-03-01T09:00:00.000Z",
    updatedAt: "2026-03-20T09:00:00.000Z",
    versionId: "v3",
    classification: "verified",
    retired: false,
    versions: [
      v("v1", "March 12", "verified", "classified", "2026-03-01T09:00:00.000Z"),
      v("v2", "March 5", "unresolved", "corrected", "2026-03-19T09:00:00.000Z"),
      v("v3", "March 5", "verified", "classified", "2026-03-20T09:00:00.000Z"),
    ],
  } as DefenseFact;

  it("an answer saved on March 12, corrected to March 5, never shows Verified beside the new date", () => {
    const report = buildDefenseReport({ ...base, content: answer, facts: [fact] })!;
    const row = report.statements.find((s) => s.section === "Why")!;
    expect(row.status).not.toBe("Verified");
    expect(row.reason).toMatch(/changed after this answer/);
    // The value shown is the one the answer read, never the corrected one under the old answer's words.
    expect(row.source?.quote).toBe("March 12");
    expect(JSON.stringify(row)).not.toContain("March 5");
    // The bottom line restates March 12: it is no better than the fact it stands on, and nothing exported says Verified.
    expect(report.statements[0]!.status).not.toBe("Verified");
    const text = defenseReportText(report);
    expect(text).not.toMatch(/March 5/);
    expect(text).not.toContain("Status: Verified");
    // The rule chat's badge uses for the same source: the version the answer read is no longer the fact's newest.
    const standing = factStanding({ versionId: "v1" }, { versionId: "v3", retired: false, createdAt: fact.createdAt, updatedAt: fact.updatedAt, versionIds: ["v1", "v2", "v3"] }, base.askedAt);
    expect(standing).toBe("changed");
    expect(decideEvidence({ kind: "fact", version: standing, label: "verified" }).status).not.toBe("verified");
  });
});

describe("2. A doubtful scan", () => {
  const PASS = { kind: "proposition_support", outcome: "pass", performedBy: "auditor_model", reason: "The passage says this." } as unknown as CheckResult;
  const span = { matterId: "m1", fileId: "f1", fileName: "ER notes.pdf", page: 4, start: 10, end: 52, quality: "low_confidence" as const, revision: 1 };
  const source = { kind: "record" as const, recordRef: "r1", quote: "patient seen in the emergency department", span };
  const answer = {
    kind: "answer",
    final: true,
    answer: { bottomLine: "The client was seen the same day.", why: [{ point: "The ER note records the visit.", source }], missing: [], nextStep: "", notInRecord: false },
    sources: [{ type: "source", item: "why", index: 0, citation: null, quote: null, support: PASS }],
  };

  it("a positive support check on low-confidence text is Needs review in chat, the report and the export alike", () => {
    // Chat's badge.
    expect(recordSupportStatus({ citation: null, quote: null, support: PASS }, true, readingNow(span, undefined))).toMatchObject({ word: "Needs review" });
    // The report's row, and its bottom line, which is never better than its weakest reason.
    const report = buildDefenseReport({ ...base, content: answer, facts: [] })!;
    const row = report.statements.find((s) => s.section === "Why")!;
    expect(row).toMatchObject({ status: "Needs review", reason: expect.stringContaining("hard to read") });
    expect(report.statements[0]!.status).toBe("Needs review");
    // The export: the text says so, and no exported line calls the quote Verified.
    const text = defenseReportText(report);
    expect(text).toContain("Status: Needs review.");
    expect(text).not.toContain("Status: Verified");
    // The citation leaves with its link either way; its status never travels as Verified.
    expect(reportCitationsCsv(report)).toContain("ER notes.pdf");
    expect(recordCitationText(source, base.origin)).toContain(`"patient seen in the emergency department" https://spector.example/matters/m1/records/f1?p=4`);
  });

  it("the same quote on a clean page is Verified, so the test above is about the scan", () => {
    const clean = { ...span, quality: "ok" as const };
    expect(recordSupportStatus({ citation: null, quote: null, support: PASS }, true, readingNow(clean, undefined))).toMatchObject({ word: "Verified" });
    const content = { ...answer, answer: { ...answer.answer, why: [{ point: "The ER note records the visit.", source: { ...source, span: clean } }] } };
    expect(buildDefenseReport({ ...base, content, facts: [] })!.statements.find((s) => s.section === "Why")!.status).toBe("Verified");
  });
});
