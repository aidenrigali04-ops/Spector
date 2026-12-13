import { describe, expect, it } from "vitest";
import { evaluateTreatmentGates, loadTreatmentCases, runTreatmentEvals, treatmentRunFails, type TreatmentOutcome } from "./treatment";

describe("the treatment set", () => {
  it("loads with no errors, every case reviewed and with a source and label basis", () => {
    const { cases, errors } = loadTreatmentCases();
    expect(errors).toEqual([]);
    expect(cases.length).toBeGreaterThan(100);
    for (const c of cases) {
      expect(c.reviewed, c.id).toBe(true);
      expect(c.reviewer, c.id).toMatch(/^construction-verified:/);
    }
    const bases = new Set(cases.map((c) => c.labelBasis));
    expect([...bases].sort()).toEqual(["constructed", "official_table", "source_record"]);
  });
});

describe("the treatment gates on fixtures", () => {
  it("pass every measured gate; the reader's gates await a live run", async () => {
    const outcomes: TreatmentOutcome[] = [];
    const gates = await runTreatmentEvals({ outcomes });
    const byId = Object.fromEntries(gates.map((g) => [g.id, g]));
    expect(byId["treatment.table_recall"]).toMatchObject({ status: "passed", value: 1 });
    expect(byId["treatment.no_treatment_flagged"]).toMatchObject({ status: "passed", value: 0 });
    expect(byId["treatment.flag_recall"]).toMatchObject({ status: "passed", value: 1 });
    expect(byId["treatment.false_flags"]).toMatchObject({ status: "passed", value: 0 });
    expect(byId["treatment.reader_recall"]!.status).toBe("awaiting live run");
    expect(treatmentRunFails(gates)).toBe(false);
  });

  it("fails when an overruled case is missed or a clean case is flagged", () => {
    const { cases } = loadTreatmentCases();
    const table = cases.find((c) => c.labelBasis === "official_table")!;
    const clean = cases.find((c) => c.expectedStatus === "none_found")!;
    const gates = evaluateTreatmentGates(
      [
        { caseId: table.id, kind: "case", counted: true, actual: "none_found", expected: "overruled" },
        { caseId: clean.id, kind: "case", counted: true, actual: "caution", expected: "none_found" },
      ],
      cases,
    );
    expect(gates.find((g) => g.id === "treatment.table_recall")!.status).toBe("failed");
    expect(gates.find((g) => g.id === "treatment.no_treatment_flagged")!.status).toBe("failed");
    expect(treatmentRunFails(gates)).toBe(true);
  });
});
