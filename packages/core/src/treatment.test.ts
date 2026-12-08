import { describe, expect, it } from "vitest";
import { reduceRun, type RunEvent } from "./index";
import {
  COVERAGE_LIMIT,
  cautionLine,
  unreadLine,
  excerptLimit,
  findingLine,
  noneFoundLine,
  overruledByLine,
  passageCapLimit,
  readLimit,
  tableLimit,
  TreatmentStatus,
  unconfirmedLine,
} from "./treatment";

describe("treatment copy", () => {
  it("states each status in the owner's words", () => {
    expect(overruledByLine("Lawrence v. Texas, 539 U.S. 558 (2003)", false)).toBe(
      "Overruled by Lawrence v. Texas, 539 U.S. 558 (2003)",
    );
    expect(
      findingLine(
        { label: "negative", signal: "reversed", caseName: "Smith v. Jones", year: "1990" },
        true,
      ),
    ).toBe("Reversed by Smith v. Jones (1990)");
    expect(
      findingLine(
        { label: "negative", signal: "overruled", caseName: "Doe v. Roe", year: "2010" },
        false,
      ),
    ).toBe("Overruled, as noted in Doe v. Roe (2010)");
    expect(
      findingLine({ label: "caution", signal: "questioned", caseName: "A v. B", year: "" }, false),
    ).toBe("Questioned in A v. B");
    expect(cautionLine(3)).toBe("Caution: questioned in 3 later opinions");
    expect(cautionLine(1)).toBe("Caution: questioned in 1 later opinion");
    expect(cautionLine(2, ["criticized", "criticized"])).toBe(
      "Caution: criticized in 2 later opinions",
    );
    expect(cautionLine(1, ["declined to follow"])).toBe("Caution: not followed in 1 later opinion");
    expect(cautionLine(2, ["limited", "questioned"])).toBe(
      "Caution: treated with caution in 2 later opinions",
    );
    expect(unreadLine(2)).toBe(
      "Treatment couldn't be confirmed: 2 later opinions that cite this case couldn't be read in full. Read them in CourtListener",
    );
    expect(noneFoundLine("2026-12-07")).toBe(
      "No negative treatment found in CourtListener as of 2026-12-07",
    );
    expect(readLimit(6, 40)).toContain("Read 6 of 40 later opinions");
  });

  it("never says good law, and uses no dashes", () => {
    const lines = [
      overruledByLine("X", true),
      findingLine({ label: "negative", signal: "vacated", caseName: "X", year: "1" }, true),
      cautionLine(2),
      unconfirmedLine(2),
      noneFoundLine("2026-12-07"),
      COVERAGE_LIMIT,
      tableLimit("June 2022"),
      readLimit(0, 0),
      readLimit(3, 3),
      readLimit(6, 9),
      excerptLimit(2),
      passageCapLimit(8),
    ];
    for (const line of lines) {
      expect(line).not.toMatch(/good law/i);
      expect(line).not.toMatch(/[—–]| - /);
    }
  });
});

describe("treatment on the run", () => {
  it("rides on check_completed into the citation's view", () => {
    const treatment: TreatmentStatus = {
      status: "caution",
      line: cautionLine(1),
      asOf: "2026-12-07",
      sources: ["courtlistener"],
      findings: [
        {
          label: "caution",
          signal: "questioned",
          line: "Questioned in A v. B (2015)",
          caseName: "A v. B",
          citation: "",
          year: "2015",
          url: "https://www.courtlistener.com/opinion/1/a/",
          quote: "we question its reasoning",
          from: "courtlistener",
        },
      ],
      read: 1,
      found: 1,
      limits: [COVERAGE_LIMIT],
    };
    const at = "2026-12-07T00:00:00Z";
    const events: RunEvent[] = [
      { runId: "r", seq: 0, at, type: "run_started", task: "Check citations" },
      { runId: "r", seq: 1, at, type: "citation_extracted", citationId: "c1", rawText: "1 U.S. 1" },
      {
        runId: "r",
        seq: 2,
        at,
        type: "check_completed",
        citationId: "c1",
        kind: "treatment",
        outcome: "warn",
        reason: treatment.line,
        treatment,
      },
    ];
    expect(reduceRun(events).citations[0]!.checks.treatment?.treatment).toEqual(treatment);
  });
});
