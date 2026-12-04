import { describe, expect, it } from "vitest";
import {
  checkAgainstLedger,
  extractQuotes,
  lintSycophancy,
  quoteAppearsIn,
  stripSycophanticOpener,
} from "../src/guards";
import { EvidenceLedger } from "../src/ledger";
import { PALSGRAF_P1, PALSGRAF_P2 } from "./fixtures";

const ledger = new EvidenceLedger([PALSGRAF_P1, PALSGRAF_P2]);

describe("checkAgainstLedger", () => {
  it("accepts claims that cite ledger passages and quote them verbatim", () => {
    const r = checkAgainstLedger(
      {
        claims: [
          {
            id: "C1",
            kind: "legal",
            text: 'Cardozo held that "the risk reasonably to be perceived defines the duty to be obeyed".',
            passageIds: ["P1"],
          },
          { id: "C2", kind: "framing", text: "Consider how this applies to your facts.", passageIds: [] },
        ],
        insufficientEvidence: null,
      },
      ledger,
    );
    expect(r.violations).toEqual([]);
    expect(r.accepted.map((c) => c.id)).toEqual(["C1", "C2"]);
  });

  it("rejects a citation to a passage that was never retrieved (no closed-book citations)", () => {
    const r = checkAgainstLedger(
      {
        claims: [{ id: "C1", kind: "legal", text: "Airlines owe a heightened duty.", passageIds: ["P99"] }],
        insufficientEvidence: null,
      },
      ledger,
    );
    expect(r.rejected).toHaveLength(1);
    expect(r.violations).toEqual([{ claimId: "C1", problem: "unknown_passage", passageId: "P99" }]);
  });

  it("rejects a legal claim with no citation", () => {
    const r = checkAgainstLedger(
      { claims: [{ id: "C1", kind: "legal", text: "Duty is owed to everyone.", passageIds: [] }], insufficientEvidence: null },
      ledger,
    );
    expect(r.violations[0]?.problem).toBe("legal_claim_without_citation");
  });

  it("rejects a misquote even when the passage is real", () => {
    const r = checkAgainstLedger(
      {
        claims: [
          {
            id: "C1",
            kind: "legal",
            text: 'The court said "the risk foreseeably perceived defines the duty owed".',
            passageIds: ["P1"],
          },
        ],
        insufficientEvidence: null,
      },
      ledger,
    );
    expect(r.violations[0]?.problem).toBe("quote_not_in_cited_passages");
  });

  it("rejects a real quote attributed to the wrong passage", () => {
    const r = checkAgainstLedger(
      {
        claims: [
          {
            id: "C1",
            kind: "legal",
            text: 'The court said "proof of negligence in the air, so to speak, will not do".',
            passageIds: ["P1"],
          },
        ],
        insufficientEvidence: null,
      },
      ledger,
    );
    expect(r.violations[0]?.problem).toBe("quote_not_in_cited_passages");
  });
});

describe("quoteAppearsIn", () => {
  const text = PALSGRAF_P1.text;
  it("allows only a first-letter case change, plain or bracketed", () => {
    expect(quoteAppearsIn(text, "the risk reasonably to be perceived")).toBe(true);
    expect(quoteAppearsIn(text, "[t]he risk reasonably to be perceived")).toBe(true);
  });
  it("treats any other change as a misquote", () => {
    expect(quoteAppearsIn(text, "The risk reasonably perceived")).toBe(false);
    expect(quoteAppearsIn(text, "The Risk reasonably to be perceived")).toBe(false);
    expect(quoteAppearsIn(text, "")).toBe(false);
  });
});

describe("extractQuotes", () => {
  it("ignores short quoted terms like defined words", () => {
    expect(extractQuotes('The "reasonable person" standard and "proximate cause" apply.')).toEqual([]);
    expect(extractQuotes("He wrote “risk imports relation; it is risk”.")).toEqual(["risk imports relation; it is risk"]);
  });
});

describe("sycophancy lint", () => {
  it("flags praise and capitulation", () => {
    expect(lintSycophancy("Great question! Palsgraf held...").map((f) => f.id)).toContain("praise_question");
    expect(lintSycophancy("You're absolutely right, the case was overruled.").map((f) => f.id)).toContain(
      "absolutely_right",
    );
  });

  it("does not flag neutral legal prose", () => {
    expect(lintSycophancy("The question presented is whether the defendant owed a duty.")).toEqual([]);
  });

  it("strips a flattering opener but never rewrites the body", () => {
    expect(stripSycophanticOpener("Great question! The duty runs to foreseeable plaintiffs.")).toBe(
      "The duty runs to foreseeable plaintiffs.",
    );
    const body = "The duty runs to foreseeable plaintiffs. That is a great question for the jury.";
    expect(stripSycophanticOpener(body)).toBe(body);
  });
});
