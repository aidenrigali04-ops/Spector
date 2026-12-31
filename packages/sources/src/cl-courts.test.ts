import { describe, expect, it } from "vitest";
import { COURTS_ABOVE, courtsForState } from "./cl-courts";

describe("COURTS_ABOVE", () => {
  it("puts a district court under its circuit and a circuit under the Supreme Court", () => {
    expect(COURTS_ABOVE.nysd).toEqual(["ca2", "scotus"]);
    expect(COURTS_ABOVE.ca2).toEqual(["scotus"]);
    expect(COURTS_ABOVE.dcd).toEqual(["cadc", "scotus"]);
  });

  it("puts a state's appellate courts under its highest, and its trial courts under both", () => {
    expect(COURTS_ABOVE.ny).toEqual(["scotus"]);
    expect(COURTS_ABOVE.nyappdiv).toEqual(["ny", "scotus"]);
    expect(COURTS_ABOVE.nyappterm).toEqual(["nyappdiv", "ny", "scotus"]);
    expect(COURTS_ABOVE.delch).toEqual(["del", "scotus"]);
    expect(COURTS_ABOVE.calappdeptsuper?.slice(-3)).toEqual(["calctapp6d", "cal", "scotus"]);
  });

  it("knows the states with two courts of last resort", () => {
    expect(COURTS_ABOVE.texapp).toEqual(["tex", "texcrimapp", "scotus"]);
    expect(COURTS_ABOVE.texcrimapp).toEqual(["scotus"]);
    expect(COURTS_ABOVE.oklacivapp).toEqual(["okla", "oklacrimapp", "scotus"]);
    // Kentucky's old Court of Appeals was its highest until 1976; its Supreme Court overrules it now.
    expect(COURTS_ABOVE.kyctapphigh).toEqual(["ky", "scotus"]);
    expect(COURTS_ABOVE.kyctapp).toEqual(["ky", "scotus"]);
  });

  it("lists every court of every state, never above itself, and leaves the Supreme Court out", () => {
    expect(COURTS_ABOVE.scotus).toBeUndefined();
    for (const [court, above] of Object.entries(COURTS_ABOVE)) {
      expect(above.at(-1)).toBe("scotus");
      expect(above).not.toContain(court);
    }
    for (const state of ["Texas", "New York", "California", "Kentucky", "District of Columbia", "Wyoming"])
      for (const c of courtsForState(state)!.filter((c) => c !== "scotus")) expect(COURTS_ABOVE[c]).toBeDefined();
  });
});
