import { describe, expect, it } from "vitest";
import { findMentions, scanForTreatment, shortNames, treatmentSignals } from "../src/index";

const BOWERS = { cites: ["478 U.S. 186"], names: ["Bowers"] };

describe("treatmentSignals", () => {
  it("finds negative words before caution words, each once", () => {
    expect(treatmentSignals("We question its reasoning, and Bowers is overruled. Overruled again.")).toEqual([
      { word: "overruled", tier: "negative" },
      { word: "questioned", tier: "caution" },
    ]);
  });

  it("reads superseded, called into doubt, limited to its facts and declined to follow", () => {
    const words = treatmentSignals(
      "superseded by statute; later called into question; limited to its facts; we decline to follow it",
    ).map((s) => s.word);
    expect(words).toEqual(["superseded", "called into doubt", "limited to its facts", "declined to follow"]);
  });

  it("reads a name between 'called' and 'into doubt', and 'cast doubt on'", () => {
    expect(treatmentSignals("Later cases called Bowers v. Hardwick into doubt.").map((s) => s.word)).toEqual(["called into doubt"]);
    expect(treatmentSignals("This casts serious doubt on Bowers.").map((s) => s.word)).toEqual(["called into doubt"]);
  });

  it("finds nothing in a neutral sentence", () => {
    expect(treatmentSignals("We follow Bowers, as the district court did.")).toEqual([]);
  });
});

describe("findMentions", () => {
  it("matches a citation with loose spacing and the short name", () => {
    const text = "See Bowers v. Hardwick, 478 U. S. 186 (1986); Bowers controls.";
    expect(findMentions(text, BOWERS).map((m) => text.slice(m.start, m.end))).toEqual(["Bowers", "478 U. S. 186", "Bowers"]);
  });

  it("does not match a longer page number", () => {
    expect(findMentions("478 U.S. 1860", { cites: ["478 U.S. 186"], names: [] })).toEqual([]);
  });
});

describe("scanForTreatment", () => {
  it("flags the passage around a mention that carries a signal", () => {
    const text = `${"Filler words here. ".repeat(40)}Bowers v. Hardwick, 478 U.S. 186, should be and now is overruled.${" More filler.".repeat(40)}`;
    const [p, ...rest] = scanForTreatment(text, BOWERS);
    expect(rest).toEqual([]);
    expect(p!.text).toContain("now is overruled");
    expect(text.slice(p!.start, p!.end)).toBe(p!.text);
    expect(p!.signals[0]).toEqual({ word: "overruled", tier: "negative" });
  });

  it("drops a mention whose window has no signal, even when the words appear far away", () => {
    const text = `Bowers is cited for the standard.${" Filler.".repeat(120)} The earlier statute was superseded.`;
    expect(scanForTreatment(text, BOWERS)).toEqual([]);
  });

  it("merges overlapping windows and caps the count", () => {
    const text = "Bowers was overruled. Bowers was overruled. Bowers was overruled.";
    expect(scanForTreatment(text, BOWERS)).toHaveLength(1);
    const far = Array.from({ length: 4 }, () => `Bowers was questioned.${" Filler.".repeat(100)}`).join(" ");
    expect(scanForTreatment(far, BOWERS, 2)).toHaveLength(2);
  });

  it("keeps the passage where the court does it over the earlier ones that only ask or question", () => {
    const gap = " Filler.".repeat(100);
    const text = [
      "The question is whether Bowers should be overruled or clarified.",
      "Bowers deferred to the questioned statute.",
      "Bowers has been criticized.",
      "Bowers is overruled.",
    ].join(gap);
    const got = scanForTreatment(text, BOWERS, 2);
    // The holding, and the earliest of the rest that carries a negative word; in the order they appear.
    expect(got.map((p) => /should be overruled|is overruled/.exec(p.text)?.[0])).toEqual(["should be overruled", "is overruled"]);
    expect(scanForTreatment(text, BOWERS, 1)[0]!.text).toContain("Bowers is overruled.");
  });
});

describe("shortNames", () => {
  it("takes each party's distinctive word", () => {
    expect(shortNames("Bowers v. Hardwick")).toEqual(["Bowers", "Hardwick"]);
    expect(shortNames("United States v. Lopez")).toEqual(["Lopez"]);
    expect(shortNames("Chevron U.S.A. Inc. v. Natural Resources Defense Council, Inc.")).toEqual(["Chevron", "Natural"]);
  });
});
