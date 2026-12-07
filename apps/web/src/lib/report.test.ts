import { NOT_A_CITATOR, reduceRun, type RunEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { bottomLine } from "@/components/results/results";
import { cite, runEvents } from "@/components/results/test-run";
import { reportBottomLine, reportMetaLine, reportText, reportView, type ReportMeta } from "./report";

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
        "2 of 4 citations verified. 2 need attention.",
        [
          "Fake v. Case, 999 U.S. 1 (2001): Not found. No case with this citation was found.",
          "Plessy v. Ferguson, 163 U.S. 537 (1896): Mismatch. One word differs from the opinion.",
        ].join("\n"),
        "2 verified.",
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
    expect(text).toContain("Not finished. 1 of 2 citations checked before it stopped.");
    expect(text).toContain("1 verified.");
  });

  it("reads Not finished in the meta line for a check that ended without finishing", () => {
    expect(reportMetaLine({ ...FINISHED, state: "not_finished" })).toBe("Thorough · Not finished");
    expect(reportMetaLine({ ...FINISHED, state: "finished", checkedAt: null })).toBe("Thorough");
  });
});

describe("the report's bottom line is the answer card's", () => {
  const view = reduceRun(events);

  it("is the same sentence and the same verified count for a partly verified citation", () => {
    const card = bottomLine(view, true);
    expect(card).toBe("2 of 4 citations verified. 2 need attention.");
    expect(reportBottomLine(view, FINISHED)).toBe(card);
    const text = reportText(view, FINISHED);
    expect(text).toContain(card);
    expect(text).toContain("2 verified.");
    expect(text).not.toContain("Roe v. Wade");
  });

  it("is the same for a stopped run and for a check with no citations", () => {
    const open = reduceRun(runEvents([cite("a", "verified"), cite("b", "pending")], { running: true }));
    expect(reportBottomLine(open, { ...FINISHED, state: "stopped" })).toBe(bottomLine(reportView(open, "stopped"), true));
    expect(reportBottomLine(open, { ...FINISHED, state: "not_finished" })).toBe(bottomLine(reportView(open, "not_finished"), true));
    const none = reduceRun(runEvents([]));
    expect(reportBottomLine(none, FINISHED)).toBe("No citations found.");
    expect(reportText(none, FINISHED)).toContain("No citations found.");
  });
});
