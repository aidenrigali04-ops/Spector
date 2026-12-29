import { describe, expect, it } from "vitest";
import { ACTIVITY_CODES, billingCodeLabel, isActivityCode, isTaskCode, TASK_SETS } from "./codes";

describe("task and activity codes", () => {
  it("are the UTBMS sets, each code once, with a label", () => {
    expect(TASK_SETS.map((s) => [s.id, s.codes.length])).toEqual([
      ["litigation", 29],
      ["counseling", 4],
      ["project", 15],
      ["bankruptcy", 21],
    ]);
    const all = [...TASK_SETS.flatMap((s) => s.codes), ...ACTIVITY_CODES];
    expect(new Set(all.map((c) => c.code)).size).toBe(all.length);
    for (const c of all) {
      expect(c.code).toMatch(/^[LCPBA]\d{3}$/);
      expect(c.label).toMatch(/^[A-Z].+/);
    }
    for (const s of TASK_SETS) expect(s.codes.map((c) => c.code)).toEqual(s.codes.map((c) => c.code).toSorted());
  });

  it("don't offer a phase that has tasks under it", () => {
    for (const phase of ["L100", "L200", "L300", "L400", "L500", "P200", "B100", "B200", "B300", "B400"]) expect(isTaskCode(phase)).toBe(false);
    expect(isTaskCode("P300")).toBe(true);
  });

  it("tell a task from an activity, and name either", () => {
    expect(isTaskCode("L330")).toBe(true);
    expect(isTaskCode("A103")).toBe(false);
    expect(isActivityCode("A103")).toBe(true);
    expect(isActivityCode("L330")).toBe(false);
    expect(billingCodeLabel("L330")).toBe("L330 Depositions");
    expect(billingCodeLabel("A103")).toBe("A103 Draft and revise");
    expect(billingCodeLabel("L100")).toBe("L100");
  });
});
