import { describe, expect, it } from "vitest";
import { OVERRULED_CURRENT_THROUGH, OVERRULED_RETRIEVED_ON, overruledBy } from "../src/index";

describe("overruledBy", () => {
  it("adds Brown beside the table's entry for Plessy, and nothing for a decision the table names as lawyers do", () => {
    expect(overruledBy("163 U.S. 537")?.seeAlso).toBe("Brown v. Board of Education, 347 U.S. 483 (1954)");
    expect(overruledBy("163 U.S. 537")?.overruledBy).toContain("Bob Jones");
    expect(overruledBy("478 U.S. 186")).not.toHaveProperty("seeAlso");
  });

  it("names the decision the Library of Congress table lists as overruling Plessy", () => {
    // The table lists Bob Jones University v. United States (1983), not Brown: see its methodology note on Plessy.
    expect(overruledBy("163 U.S. 537")).toMatchObject({
      overruledBy: "Bob Jones University v. United States, 461 U.S. 574 (1983)",
      year: 1983,
      inPart: false,
    });
  });

  it("returns null for a decision the table does not list", () => {
    expect(overruledBy("347 U.S. 483")).toBeNull(); // Brown
    expect(overruledBy("999 U.S. 1")).toBeNull();
  });

  it("finds Roe and Casey under Dobbs, whose citation is a docket number", () => {
    expect(overruledBy("410 U.S. 113")).toMatchObject({
      overruledBy: "Dobbs v. Jackson Women’s Health Organization, No. 19-1391 (U.S. June 24, 2022)",
      year: 2022,
      inPart: false,
    });
    expect(overruledBy("505 U.S. 833")?.year).toBe(2022);
  });

  it("matches early-reporter cites however they are written", () => {
    const hepburn = overruledBy("75 U.S. 603");
    expect(hepburn?.year).toBe(1871);
    expect(overruledBy("75 U.S. (8 Wall.) 603")).toEqual(hepburn);
    expect(overruledBy("75 U.S. 603 (1870)")).toEqual(hepburn);
    expect(overruledBy("  75   U.S.  603 ")).toEqual(hepburn);
  });

  it("matches a pin cite to the case's first page", () => {
    expect(overruledBy("163 U.S. 537, 551")).toEqual(overruledBy("163 U.S. 537"));
  });

  it("marks a decision overruled only in part", () => {
    // Ex parte Bain is overruled by Cotton (2002) and, in part, by Miller (1985); the later full overruling wins.
    expect(overruledBy("121 U.S. 1")).toMatchObject({ year: 2002, inPart: false });
    // Parden is overruled only in part, by Welch (1987) and then College Savings Bank (1999).
    expect(overruledBy("377 U.S. 184")).toMatchObject({ year: 1999, inPart: true });
  });

  it("ignores citations that are not U.S. Reports cites", () => {
    expect(overruledBy("925 F.3d 1339")).toBeNull();
    expect(overruledBy("Plessy v. Ferguson")).toBeNull();
    expect(overruledBy("")).toBeNull();
  });

  it("records when the table was built, separately from how current it is", () => {
    expect(OVERRULED_RETRIEVED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The data is the 2022 edition (newest entry: Dobbs, 2022-06-24). "As of" copy must use this date.
    expect(OVERRULED_CURRENT_THROUGH).toBe("2022-06-24");
    expect(OVERRULED_CURRENT_THROUGH < OVERRULED_RETRIEVED_ON).toBe(true);
  });

  it("does not know about decisions overruled after the table's edition (known gap)", () => {
    // Chevron v. NRDC was overruled by Loper Bright (2024), after OVERRULED_CURRENT_THROUGH. A null here is
    // the table's blind spot, not evidence that Chevron is good law.
    expect(overruledBy("467 U.S. 837")).toBeNull();
  });
});
