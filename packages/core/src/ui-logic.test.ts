import { describe, expect, it } from "vitest";
import { wordDiff } from "./diff";
import { RunEvent, type RunEventInput } from "./events";
import { briefPasteOffer, countCitations, detectJurisdiction } from "./infer";
import { CHECK_LABELS, STEP_LABELS, decidingReason, displayCitations, isPartlyVerified, reduceRun, sortCitationsForReview } from "./run-view";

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
  it("a timeline tick for an out-of-coverage check says 'unchecked' (R49)", () => {
    const v = reduceRun(
      log([
        { type: "run_started", task: "Check citations", spectorModel: "auto" },
        { type: "citation_extracted", citationId: "s1", rawText: "42 U.S.C. § 1983" },
        { type: "check_completed", citationId: "s1", kind: "existence", outcome: "out_of_coverage", reason: "Statutes and record cites aren't checked yet" },
      ]),
    );
    expect(v.ticks.at(-1)?.label).toBe("42 U.S.C. § 1983: case exists unchecked");
  });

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

describe("displayCitations", () => {
  it("keeps found order while running", () => {
    const v = reduceRun(EVENTS.slice(0, 10)); // c2 is red, c1 is still green; run not finished
    expect(v.status).toBe("running");
    expect(displayCitations(v).map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("puts problems first once the run is done", () => {
    expect(displayCitations(reduceRun(EVENTS)).map((c) => c.id)).toEqual(["c2", "c1"]);
  });

  it("also sorts a failed run", () => {
    const failed = log([
      { type: "run_started", task: "t", spectorModel: "auto" },
      { type: "citation_extracted", citationId: "a", rawText: "A" },
      { type: "citation_extracted", citationId: "b", rawText: "B" },
      { type: "badge_assigned", citationId: "a", badge: "verified" },
      { type: "badge_assigned", citationId: "b", badge: "unverified" },
      { type: "run_failed", error: "boom" },
    ]);
    expect(displayCitations(reduceRun(failed)).map((c) => c.id)).toEqual(["b", "a"]);
  });
});

describe("isPartlyVerified", () => {
  const passes = [
    { type: "check_completed", citationId: "c1", kind: "existence", outcome: "pass", reason: "Found." },
    { type: "check_completed", citationId: "c1", kind: "metadata", outcome: "pass", reason: "Matches." },
    { type: "check_completed", citationId: "c1", kind: "proposition_support", outcome: "pass", reason: "Supported." },
    { type: "check_completed", citationId: "c1", kind: "treatment", outcome: "out_of_coverage", reason: "Treatment checks cover federal cases first" },
  ] satisfies RunEventInput[];
  const start: RunEventInput[] = [
    { type: "run_started", task: "t", spectorModel: "auto" },
    { type: "citation_extracted", citationId: "c1", rawText: "248 N.Y. 339" },
  ];
  const first = (inputs: RunEventInput[]) => reduceRun(log(inputs)).citations[0]!;

  it("is true for a grey citation whose case, metadata and support all passed", () => {
    expect(isPartlyVerified(first([...start, ...passes, { type: "badge_assigned", citationId: "c1", badge: "out_of_coverage" }]))).toBe(true);
  });

  it("is false when any check failed", () => {
    const failed = passes.map((e) => (e.kind === "proposition_support" ? { ...e, outcome: "fail" as const } : e));
    expect(isPartlyVerified(first([...start, ...failed, { type: "badge_assigned", citationId: "c1", badge: "out_of_coverage" }]))).toBe(false);
  });

  it("is false when a check is uncertain, or when the badge is not grey", () => {
    const uncertain = passes.map((e) => (e.kind === "treatment" ? { ...e, outcome: "uncertain" as const } : e));
    expect(isPartlyVerified(first([...start, ...uncertain, { type: "badge_assigned", citationId: "c1", badge: "out_of_coverage" }]))).toBe(false);
    expect(isPartlyVerified(first([...start, ...passes, { type: "badge_assigned", citationId: "c1", badge: "verified" }]))).toBe(false);
  });

  it("is false when one of the three required checks has not passed", () => {
    expect(isPartlyVerified(first([...start, ...passes.slice(0, 2), { type: "badge_assigned", citationId: "c1", badge: "out_of_coverage" }]))).toBe(false);
  });
});

describe("decidingReason", () => {
  const run = (inputs: RunEventInput[]) =>
    reduceRun(log([{ type: "run_started", task: "t", spectorModel: "auto" }, { type: "citation_extracted", citationId: "c1", rawText: "X" }, ...inputs]))
      .citations[0]!;
  const check = (kind: "existence" | "metadata" | "pin_cite" | "quote_fidelity" | "proposition_support" | "treatment", outcome: "pass" | "not_applicable" | "warn" | "uncertain" | "fail" | "out_of_coverage", reason: string): RunEventInput => ({
    type: "check_completed",
    citationId: "c1",
    kind,
    outcome,
    reason,
  });

  it("is null for a verified citation and for one still being checked", () => {
    expect(decidingReason(run([check("existence", "pass", "Found."), { type: "badge_assigned", citationId: "c1", badge: "verified" }]))).toBeNull();
    expect(decidingReason(run([check("existence", "pass", "Found.")]))).toBeNull();
  });

  it("shows the worst check's reason, failures before warnings", () => {
    const c = run([
      check("pin_cite", "warn", "Page 5 is outside the opinion."),
      check("quote_fidelity", "fail", "The quote does not appear."),
      check("treatment", "uncertain", "Could not reach the treatment source."),
      { type: "badge_assigned", citationId: "c1", badge: "unverified" },
    ]);
    expect(decidingReason(c)).toBe("The quote does not appear.");
  });

  it("puts a failed existence check first", () => {
    const c = run([
      check("existence", "fail", "Could not find this case in CourtListener or the Caselaw Access Project"),
      check("metadata", "fail", "No case to compare."),
      { type: "badge_assigned", citationId: "c1", badge: "unverified" },
    ]);
    expect(decidingReason(c)).toBe("Could not find this case in CourtListener or the Caselaw Access Project");
  });

  it("explains a partly verified citation from the checks that passed (R1)", () => {
    const c = run([
      check("existence", "pass", "Found."),
      check("metadata", "pass", "Matches."),
      check("quote_fidelity", "pass", "Quote matches."),
      check("proposition_support", "pass", "Supported."),
      check("treatment", "out_of_coverage", "Treatment checks cover federal cases first"),
      { type: "badge_assigned", citationId: "c1", badge: "out_of_coverage" },
    ]);
    expect(decidingReason(c)).toBe("Case, quote and support verified. Treatment checks cover federal cases first");
  });

  it("does not claim a quote was verified when nothing was quoted", () => {
    const c = run([
      check("existence", "pass", "Found."),
      check("metadata", "pass", "Matches."),
      check("quote_fidelity", "not_applicable", "Nothing is quoted."),
      check("proposition_support", "pass", "Supported."),
      check("treatment", "out_of_coverage", "Treatment checks cover federal cases first"),
      { type: "badge_assigned", citationId: "c1", badge: "out_of_coverage" },
    ]);
    expect(decidingReason(c)).toBe("Case and support verified. Treatment checks cover federal cases first");
  });

  it("falls back to the uncovered check's reason when it is not treatment", () => {
    const c = run([
      check("existence", "pass", "Found."),
      check("metadata", "pass", "Matches."),
      check("pin_cite", "out_of_coverage", "Page numbers aren't available for this opinion."),
      check("quote_fidelity", "pass", "Quote matches."),
      check("proposition_support", "pass", "Supported."),
      check("treatment", "pass", "No negative treatment found (as of Dec 4, 2026)"),
      { type: "badge_assigned", citationId: "c1", badge: "out_of_coverage" },
    ]);
    expect(decidingReason(c)).toBe("Case, quote and support verified. Page numbers aren't available for this opinion.");
  });

  it("uses the plain reason for a grey citation that is not partly verified", () => {
    const c = run([check("existence", "out_of_coverage", "This reporter is outside our coverage."), { type: "badge_assigned", citationId: "c1", badge: "out_of_coverage" }]);
    expect(decidingReason(c)).toBe("This reporter is outside our coverage.");
  });
});

describe("labels and new event fields", () => {
  it("labels the treatment check 'Treatment'", () => {
    expect(CHECK_LABELS.treatment).toBe("Treatment");
  });

  it("labels the three document steps", () => {
    expect(STEP_LABELS.read_document).toBe("Reading the document");
    expect(STEP_LABELS.find_citations).toBe("Finding citations");
    expect(STEP_LABELS.look_up).toBe("Looking up cases");
  });

  it("accepts the new optional fields and step names", () => {
    const base = { runId: "r1", seq: 0, at: "2026-12-04T00:00:00.000Z" };
    expect(RunEvent.parse({ ...base, type: "step_started", step: "read_document" }).type).toBe("step_started");
    expect(RunEvent.parse({ ...base, type: "step_completed", step: "look_up", durationMs: 5 }).type).toBe("step_completed");
    expect(RunEvent.parse({ ...base, type: "run_started", task: "t", spectorModel: "auto", documentName: "brief.pdf", citationLimit: 150 })).toMatchObject({
      documentName: "brief.pdf",
      citationLimit: 150,
    });
    expect(
      RunEvent.parse({
        ...base,
        type: "citation_extracted",
        citationId: "c1",
        rawText: "347 U.S. 483, 495",
        proposition: "Segregation is unconstitutional.",
        quotedText: "inherently unequal",
        pinCite: "495",
        authorityKind: "case",
      }),
    ).toMatchObject({ pinCite: "495", authorityKind: "case" });
    expect(() => RunEvent.parse({ ...base, type: "citation_extracted", citationId: "c1", rawText: "x", authorityKind: "novel" })).toThrow();
  });

  it("copies the new citation fields onto the view", () => {
    const v = reduceRun(
      log([
        { type: "run_started", task: "t", spectorModel: "auto" },
        { type: "citation_extracted", citationId: "c1", rawText: "347 U.S. 483", proposition: "P", quotedText: "Q", authorityKind: "case" },
      ]),
    );
    expect(v.citations[0]).toMatchObject({ proposition: "P", quotedText: "Q", authorityKind: "case" });
  });
});
