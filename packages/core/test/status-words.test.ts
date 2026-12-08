import { describe, expect, it } from "vitest";
import { Badge, STATUS_WORDS, statusWord } from "../src/badge";
import { CHECK_KINDS } from "../src/checks";
import { RunEvent, type RunEventInput } from "../src/events";
import { citationStatusWord, reduceRun } from "../src/run-view";
import { runSummary } from "../src/run-summary";

describe("statusWord", () => {
  it("follows the table: one word per badge, and unverified splits on the existence check", () => {
    expect(statusWord("verified", [])).toBe("Verified");
    expect(statusWord("caution", ["proposition_support"])).toBe("Needs review");
    expect(statusWord("caution", [])).toBe("Needs review");
    expect(statusWord("unverified", ["existence"])).toBe("Not found");
    expect(statusWord("unverified", ["quote_fidelity"])).toBe("Mismatch");
    expect(statusWord("unverified", ["metadata", "pin_cite"])).toBe("Mismatch");
    expect(statusWord("out_of_coverage", ["existence"])).toBe("Unchecked");
  });

  it("calls an unverified citation Not found whenever existence is among the deciding checks", () => {
    expect(statusWord("unverified", ["quote_fidelity", "existence"])).toBe("Not found");
  });

  it("calls an unverified citation with no deciding checks a Mismatch", () => {
    expect(statusWord("unverified", [])).toBe("Mismatch");
  });

  it("leaves the other badges alone whatever the deciding checks", () => {
    for (const kind of CHECK_KINDS) {
      expect(statusWord("verified", [kind])).toBe("Verified");
      expect(statusWord("caution", [kind])).toBe("Needs review");
      expect(statusWord("out_of_coverage", [kind])).toBe("Unchecked");
    }
  });

  it("returns only the five words, and every badge reaches one", () => {
    const words = new Set<string>();
    for (const badge of Badge.options) {
      for (const deciding of [[], ["existence"], ["quote_fidelity"]] as const) words.add(statusWord(badge, [...deciding]));
    }
    expect([...words].sort()).toEqual([...STATUS_WORDS].sort());
  });
});

function log(inputs: RunEventInput[]) {
  return reduceRun(inputs.map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: "2026-12-04T10:00:00.000Z" })));
}

describe("citationStatusWord", () => {
  const view = log([
    { type: "run_started", task: "t", spectorModel: "auto" },
    { type: "citation_extracted", citationId: "a", rawText: "1 U.S. 1" },
    { type: "check_completed", citationId: "a", kind: "existence", outcome: "fail", reason: "No such case." },
    { type: "badge_assigned", citationId: "a", badge: "unverified" },
    { type: "citation_extracted", citationId: "b", rawText: "2 U.S. 2" },
    { type: "check_completed", citationId: "b", kind: "existence", outcome: "pass", reason: "Found." },
    { type: "check_completed", citationId: "b", kind: "quote_fidelity", outcome: "fail", reason: "Not in the case." },
    { type: "badge_assigned", citationId: "b", badge: "unverified" },
    { type: "citation_extracted", citationId: "c", rawText: "3 U.S. 3" },
  ]);

  it("reads the word from the checks that failed", () => {
    expect(citationStatusWord(view.citations[0]!)).toBe("Not found");
    expect(citationStatusWord(view.citations[1]!)).toBe("Mismatch");
  });

  it("has no word until the engine assigns a badge", () => {
    expect(citationStatusWord(view.citations[2]!)).toBeNull();
  });
});

describe("runSummary uses only the status words", () => {
  const view = log([
    { type: "run_started", task: "t", spectorModel: "auto" },
    ...(["nf1", "nf2", "mm1", "rv1", "rv2", "rv3", "un1", "ok1", "ok2"] as const).flatMap((id): RunEventInput[] => {
      const base: RunEventInput = { type: "citation_extracted", citationId: id, rawText: `${id} U.S. 1` };
      if (id.startsWith("nf"))
        return [
          base,
          { type: "check_completed", citationId: id, kind: "existence", outcome: "fail", reason: "x" },
          { type: "badge_assigned", citationId: id, badge: "unverified" },
        ];
      if (id.startsWith("mm"))
        return [
          base,
          { type: "check_completed", citationId: id, kind: "quote_fidelity", outcome: "fail", reason: "x" },
          { type: "badge_assigned", citationId: id, badge: "unverified" },
        ];
      const badge = id.startsWith("rv") ? "caution" : id.startsWith("un") ? "out_of_coverage" : "verified";
      return [base, { type: "badge_assigned", citationId: id, badge }];
    }),
    { type: "run_completed", durationMs: 1 },
  ]);

  it("splits the red count into not found and mismatch", () => {
    expect(runSummary(view, "2026-12-04T15:30:00.000Z")).toBe(
      "9 citations: 2 not found, 1 mismatch, 3 need review, 1 unchecked, 2 verified · checked Dec 4, 2026",
    );
  });

  it("never says 'problem' or the retired coverage words, and carries no citator statement", () => {
    const text = runSummary(view, "2026-12-04T15:30:00.000Z");
    expect(text).not.toMatch(/problem|not covered|not checked|citator/i);
  });
});
