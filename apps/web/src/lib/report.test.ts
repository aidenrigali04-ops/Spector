import { NOT_A_CITATOR, reduceRun, type RunEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { cite, runEvents } from "@/components/results/test-run";
import { reportMetaLine, reportText, type ReportMeta } from "./report";

const FINISHED: ReportMeta = { documentName: "Smith brief.docx", mode: "thorough", state: "finished", checkedAt: "2026-12-06T10:05:00.000Z" };

const events = runEvents([
  cite("a", "verified", "Brown v. Board of Education, 347 U.S. 483 (1954)"),
  cite("b", "not_found", "Fake v. Case, 999 U.S. 1 (2001)"),
  cite("c", "partly", "Roe v. Wade, 410 U.S. 113 (1973)"),
  cite("d", "mismatch", "Plessy v. Ferguson, 163 U.S. 537 (1896)"),
]);

describe("reportText", () => {
  it("is the name, the mode and date, the bottom line, each citation that isn't Verified, the verified count and the citator statement", () => {
    expect(reportText(reduceRun(events), FINISHED)).toBe(
      [
        "Smith brief.docx\nThorough · Checked Dec 6, 2026",
        "4 citations: 1 not found, 1 mismatch, 1 unchecked, 1 verified · checked Dec 6, 2026",
        [
          "Fake v. Case, 999 U.S. 1 (2001): Not found. No case with this citation was found.",
          "Roe v. Wade, 410 U.S. 113 (1973): Verified. Overruled-or-questioned check not run.",
          "Plessy v. Ferguson, 163 U.S. 537 (1896): Mismatch. One word differs from the opinion.",
        ].join("\n"),
        "1 verified.",
        NOT_A_CITATOR,
      ].join("\n\n"),
    );
  });

  it("never names a model or a provider", () => {
    const text = reportText(reduceRun(events), FINISHED);
    expect(text).not.toMatch(/Lyxe|Fyse|Sylis|Anton|Claude|Gemini|Anthropic|Google|OpenAI/);
  });

  it("says Not finished for a stopped run's unfinished citation, and Stopped with the date", () => {
    const stopped: RunEvent[] = [
      ...runEvents([cite("a", "verified", "Brown v. Board of Education, 347 U.S. 483 (1954)"), cite("b", "pending", "Later v. Case, 1 U.S. 1 (1990)")], { running: true }),
    ];
    const text = reportText(reduceRun(stopped), { ...FINISHED, state: "stopped" });
    expect(text).toContain("Thorough · Stopped Dec 6, 2026");
    expect(text).toContain("Later v. Case, 1 U.S. 1 (1990): Not finished.");
    expect(text).toContain("1 not finished");
    expect(text).toContain("1 verified.");
  });

  it("reads Not finished in the meta line for a check that ended without finishing", () => {
    expect(reportMetaLine({ ...FINISHED, state: "not_finished" })).toBe("Thorough · Not finished");
    expect(reportMetaLine({ ...FINISHED, state: "finished", checkedAt: null })).toBe("Thorough");
  });
});
