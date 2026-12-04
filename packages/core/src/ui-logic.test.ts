import { describe, expect, it } from "vitest";
import { wordDiff } from "./diff";
import { RunEvent, type RunEventInput } from "./events";
import { briefPasteOffer, countCitations, detectJurisdiction } from "./infer";
import { reduceRun, sortCitationsForReview } from "./run-view";

function log(inputs: RunEventInput[]): RunEvent[] {
  return inputs.map((e, seq) => RunEvent.parse({ ...e, runId: "r1", seq, at: new Date(seq * 1000).toISOString() }));
}

const EVENTS = log([
  { type: "run_started", task: "Check citations", spectorModel: "auto" },
  { type: "step_started", step: "verify" },
  { type: "citation_extracted", citationId: "c1", rawText: "248 N.Y. 339" },
  { type: "citation_extracted", citationId: "c2", rawText: "925 F.3d 1339" },
  { type: "source_opened", citationId: "c1", sourceId: "s1", sourceLabel: "Palsgraf v. Long Island R.R. Co." },
  { type: "passage_matched", citationId: "c1", passageId: "p1", page: 344 },
  { type: "check_completed", citationId: "c1", kind: "existence", outcome: "pass", reason: "Found." },
  { type: "check_completed", citationId: "c2", kind: "existence", outcome: "fail", reason: "No such case." },
  { type: "badge_assigned", citationId: "c2", badge: "unverified" },
  { type: "badge_assigned", citationId: "c1", badge: "verified" },
  { type: "step_completed", step: "verify", durationMs: 900 },
  { type: "run_completed", durationMs: 1000 },
]);

describe("reduceRun", () => {
  it("folds a full run into citations, counts and ticks", () => {
    const v = reduceRun(EVENTS);
    expect(v.status).toBe("done");
    expect(v.durationMs).toBe(1000);
    expect(v.citations.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(v.citations[0]).toMatchObject({ sourceLabel: "Palsgraf v. Long Island R.R. Co.", page: 344, badge: "verified" });
    expect(v.counts).toMatchObject({ verified: 1, unverified: 1, pending: 0 });
    expect(v.ticks).toHaveLength(EVENTS.length - 1); // step_completed adds no tick
  });

  it("shows a run in progress when given a prefix of the log (replay)", () => {
    const v = reduceRun(EVENTS.slice(0, 8));
    expect(v.status).toBe("running");
    expect(v.currentStep).toBe("verify");
    expect(v.counts.pending).toBe(2);
    expect(v.citations[1]!.checks.existence?.outcome).toBe("fail");
  });

  it("is order-independent (sorts by seq)", () => {
    expect(reduceRun([...EVENTS].reverse())).toEqual(reduceRun(EVENTS));
  });

  it("puts problems first for review", () => {
    expect(sortCitationsForReview(reduceRun(EVENTS).citations).map((c) => c.id)).toEqual(["c2", "c1"]);
  });
});

describe("detectJurisdiction", () => {
  it.each([
    ["Is this enforceable under New York law?", "ny"],
    ["What's the rule in the Ninth Circuit?", "us-ca9"],
    ["Apply California law to the lease", "ca"],
    ["Second Circuit standard for summary judgment", "us-ca2"],
    ["Does FRCP 12(b)(6) apply?", "federal"],
  ])("%s → %s", (text, id) => {
    expect(detectJurisdiction(text)).toBe(id);
  });

  it("ignores a citation to an out-of-state case", () => {
    expect(detectJurisdiction("Explain Palsgraf, 248 N.Y. 339 (1928)")).toBeNull();
  });

  it("prefers the earliest explicit mention", () => {
    expect(detectJurisdiction("Under California law, and unlike the Ninth Circuit…")).toBe("ca");
  });
});

describe("brief paste detection", () => {
  it("counts common reporter citations", () => {
    expect(
      countCitations("See 347 U.S. 483; 925 F.3d 1339; 248 N.Y. 339; 2023 WL 1234567; 410 U.S. 113, 120."),
    ).toBe(5);
  });

  it("offers a check for pasted text with citations, not for questions", () => {
    expect(briefPasteOffer("See Brown, 347 U.S. 483, and Roe, 410 U.S. 113.")).toEqual({ citations: 2 });
    expect(briefPasteOffer("What is negligence?")).toBeNull();
    expect(briefPasteOffer("x ".repeat(900))).toEqual({ citations: 0 });
  });
});

describe("wordDiff", () => {
  it("marks the changed word and keeps the rest", () => {
    expect(
      wordDiff("Separate educational facilities are inherently unequal.", "Separate educational facilities are always unequal."),
    ).toEqual([
      { op: "same", text: "Separate educational facilities are" },
      { op: "removed", text: "inherently" },
      { op: "added", text: "always" },
      { op: "same", text: "unequal." },
    ]);
  });

  it("treats case and punctuation differences as the same word", () => {
    expect(wordDiff("The risk reasonably", "the risk, reasonably")).toEqual([{ op: "same", text: "the risk, reasonably" }]);
  });
});
