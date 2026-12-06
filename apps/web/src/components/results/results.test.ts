import { reduceRun, type CitationView, type RunEvent, type RunEventInput } from "@spector/core";
import { describe, expect, it } from "vitest";
import {
  attentionCitations,
  caseName,
  bottomLine,
  locateCitations,
  misquoteDiff,
  PARTLY_VERIFIED_NOTE,
  resultStatus,
  sentLine,
  treatmentProvenance,
} from "./results";
import { cite, runEvents } from "./test-run";

describe("resultStatus", () => {
  it("reads partly verified as Verified, with the check that didn't run on a second line", () => {
    const view = reduceRun(runEvents([cite("p1", "partly")]));
    expect(resultStatus(view.citations[0]!, true)).toEqual({ kind: "verified", word: "Verified", note: PARTLY_VERIFIED_NOTE });
    expect(PARTLY_VERIFIED_NOTE).toBe("Overruled-or-questioned check not run");
  });

  it("uses the five status words, and Checking or Not finished without a badge", () => {
    const view = reduceRun(runEvents([cite("a", "verified"), cite("b", "not_found"), cite("c", "mismatch"), cite("d", "review"), cite("e", "unchecked")]));
    expect(view.citations.map((c) => resultStatus(c, true).word)).toEqual(["Verified", "Not found", "Mismatch", "Needs review", "Unchecked"]);
    const bare: CitationView = { id: "x", rawText: "X", checks: {} };
    expect(resultStatus(bare, false).word).toBe("Checking");
    expect(resultStatus(bare, true).word).toBe("Not finished");
  });
});

describe("bottomLine", () => {
  it("counts verified (partly verified included) of all, then what needs attention", () => {
    const view = reduceRun(
      runEvents([cite("a", "verified"), cite("b", "partly"), cite("c", "mismatch"), cite("d", "review"), cite("e", "unchecked")]),
    );
    expect(bottomLine(view, true)).toBe("2 of 5 citations verified. 2 need attention, 1 unchecked.");
  });

  it("says Not finished first for a run that stopped", () => {
    const view = reduceRun(runEvents([cite("a", "verified"), { id: "b", outcome: "pending" }], { failed: true }));
    expect(bottomLine(view, true)).toBe("Not finished. 1 of 2 citations checked before it stopped.");
  });
});

describe("attentionCitations", () => {
  it("lists Not found, then Mismatch, then Needs review", () => {
    const view = reduceRun(runEvents([cite("r", "review"), cite("m", "mismatch"), cite("v", "verified"), cite("n", "not_found")]));
    expect(attentionCitations(view).map((c) => c.id)).toEqual(["n", "m", "r"]);
  });
});

describe("misquoteDiff", () => {
  it("diffs the opinion against the quote for a failed quote check", () => {
    const view = reduceRun(runEvents([cite("m", "mismatch")]));
    const parts = misquoteDiff(view.citations[0]!)!;
    expect(parts.find((p) => p.op === "removed")?.text).toBe("inherently");
    expect(parts.find((p) => p.op === "added")?.text).toBe("always");
  });
});

describe("treatmentProvenance", () => {
  it("gives the as-of date and the data source", () => {
    const view = reduceRun(runEvents([cite("a", "verified")]));
    expect(treatmentProvenance(view.citations[0]!)).toEqual({ date: "Dec 6, 2026", source: "CourtListener" });
  });

  it("gives nothing for a check that couldn't finish, and never borrows the run's date", () => {
    const view = reduceRun(runEvents([cite("u", "treatment_unclear"), cite("p", "partly")]));
    expect(treatmentProvenance(view.citations[0]!)).toBeNull();
    expect(treatmentProvenance(view.citations[1]!)).toBeNull();
  });
});

describe("partly verified, narrowly", () => {
  it("is Verified only when the overruled-or-questioned check is the one that didn't run", () => {
    const view = reduceRun(runEvents([cite("p", "partly"), cite("q", "pin_uncovered")]));
    expect(resultStatus(view.citations[0]!, true).word).toBe("Verified");
    expect(resultStatus(view.citations[1]!, true)).toEqual({ kind: "unchecked", word: "Unchecked" });
    expect(bottomLine(view, true)).toBe("1 of 2 citations verified. 1 unchecked.");
  });
});

describe("caseName", () => {
  it("takes the case name from the citation", () => {
    expect(caseName("Federal Insurance v. Safenet, Inc., 817 F. Supp. 2d 290 (S.D.N.Y. 2011)")).toBe("Federal Insurance v. Safenet, Inc.");
    expect(caseName("42 U.S.C. § 1983")).toBe("42 U.S.C. § 1983");
  });
});

describe("locateCitations", () => {
  it("cuts the text into runs and citations, and returns citations it can't place", () => {
    const citations: CitationView[] = [
      { id: "a", rawText: "Roe, 1 U.S. 1", checks: {} },
      { id: "b", rawText: "Nowhere, 2 U.S. 2", checks: {} },
    ];
    const { segments, unplaced } = locateCitations("See Roe, 1 U.S. 1. Done.", citations);
    expect(segments.map((s) => s.text)).toEqual(["See ", "Roe, 1 U.S. 1", ". Done."]);
    expect("citation" in segments[1]!).toBe(true);
    expect(unplaced.map((c) => c.id)).toEqual(["b"]);
  });
});

describe("sentLine", () => {
  it("says the name, the words or size, and the mode once", () => {
    expect(sentLine({ name: "Pasted text", pasted: true, size: "2 KB", text: "one two three", mode: "Quick" })).toBe(
      "Pasted text · 3 words · Quick",
    );
    expect(sentLine({ name: "Pasted text", pasted: true, size: "2 KB", text: null, mode: "Quick" })).toBe("Pasted text · 2 KB · Quick");
    expect(sentLine({ name: "brief.pdf", pasted: false, size: "1 MB", text: null, mode: "Thorough" })).toBe("brief.pdf · Thorough");
  });

  it("leaves out the amount for pasted text reopened at its address, with no text and no size", () => {
    expect(sentLine({ name: "Pasted text", pasted: true, size: "", text: null, mode: "Quick" })).toBe("Pasted text · Quick");
  });
});

// Keep the event helper honest: every event it builds parses.
it("builds valid events", async () => {
  const { RunEvent } = await import("@spector/core");
  for (const e of runEvents([cite("a", "verified")]) as RunEvent[]) expect(RunEvent.safeParse(e).success).toBe(true);
  const input: RunEventInput = { type: "run_completed", durationMs: 1 };
  expect(input.type).toBe("run_completed");
});
