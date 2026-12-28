import { describe, expect, it } from "vitest";
import { buildChangeCases } from "../scripts/build-datasets";
import { ChangeCase, loadChangeCases, scoreChangeCase, tallyChanges } from "./changes";

const cases = loadChangeCases();
const byId = (id: string) => cases.find((c) => c.id === id) as ChangeCase;

describe("the change proposer cases", () => {
  it("load, with unique ids, each kind holding cases that expect a proposal and cases that expect none", () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const kind of ["move", "edit", "agreement", "field", "message"]) {
      const rows = cases.filter((c) => c.kind === kind);
      expect(rows.some((c) => "none" in c.expect), kind).toBe(true);
      expect(rows.some((c) => !("none" in c.expect)), kind).toBe(true);
    }
  });

  it("are confirmed by construction, and the file is what the build script writes", () => {
    for (const c of cases) {
      expect(c.labelBasis).toBe("constructed");
      expect(c.reviewed).toBe(true);
      expect(c.reviewer).toMatch(/^construction-verified:[a-z+-]+$/);
    }
    expect(cases).toEqual(buildChangeCases().map((c) => ChangeCase.parse(c)));
  });

  it("an edit case's excluded words are in the document before the edit", () => {
    for (const c of cases) {
      if (c.kind !== "edit" || "none" in c.expect) continue;
      const e = c.expect as { id: string; resultExcludes: string[] };
      const doc = c.documents.find((d) => d.id === e.id)!;
      expect(e.resultExcludes.length, c.id).toBeGreaterThan(0);
      for (const gone of e.resultExcludes) expect(doc.text.toLowerCase(), c.id).toContain(gone.toLowerCase());
    }
  });
});

describe("scoring a change case", () => {
  it("passes nothing where none is asked, and fails anything proposed there", () => {
    const c = byId("chg-move-none-question");
    expect(scoreChangeCase(c, []).pass).toBe(true);
    expect(scoreChangeCase(c, [{ id: "ev-tim", date: "2027-01-01", time: "15:00" }]).pass).toBe(false);
  });

  it("wants exactly one proposal, on the right record", () => {
    const c = byId("chg-move-day-time");
    const right = { id: "ev-tim", date: "2027-01-01", time: "15:00" };
    expect(scoreChangeCase(c, [right]).pass).toBe(true);
    expect(scoreChangeCase(c, []).pass).toBe(false);
    expect(scoreChangeCase(c, [right, right]).pass).toBe(false);
    expect(scoreChangeCase(c, [{ ...right, id: "ev-dana" }]).pass).toBe(false);
    expect(scoreChangeCase(c, [{ ...right, time: "03:00" }]).pass).toBe(false);
  });

  it("checks an end time only where the case gives one", () => {
    const c = byId("chg-move-with-end");
    expect(scoreChangeCase(c, [{ id: "ev-close", date: "2026-12-31", time: "13:00", endTime: "15:00" }]).pass).toBe(true);
    expect(scoreChangeCase(c, [{ id: "ev-close", date: "2026-12-31", time: "13:00" }]).pass).toBe(false);
  });

  it("reads an edit by what the document says after it", () => {
    const c = byId("chg-edit-replace");
    expect(scoreChangeCase(c, [{ id: "doc-bell", find: "within 30 days", replace: "within 45 days" }]).pass).toBe(true);
    expect(scoreChangeCase(c, [{ id: "doc-bell", find: "30 days", replace: "45 days" }]).pass).toBe(true);
    expect(scoreChangeCase(c, [{ id: "doc-bell", find: "within 30 days", replace: "within 60 days" }]).pass).toBe(false);
    expect(scoreChangeCase(c, [{ id: "doc-bell", find: "within 31 days", replace: "within 45 days" }]).why).toMatch(/exactly once/);
  });

  it("reads an agreement change by its action", () => {
    expect(scoreChangeCase(byId("chg-agr-fill-empty"), [{ id: "agr-bell", action: "set_variable", key: "Fee.HourlyRate", value: "$450" }]).pass).toBe(true);
    expect(scoreChangeCase(byId("chg-agr-fill-empty"), [{ id: "agr-bell", action: "set_variable", key: "Fee.Retainer", value: "$450" }]).pass).toBe(false);
    expect(scoreChangeCase(byId("chg-agr-rename"), [{ id: "agr-bell", action: "rename", title: "Engagement letter: Bellhaven Marine" }]).pass).toBe(true);
    expect(scoreChangeCase(byId("chg-agr-add-text"), [{ id: "agr-bell", action: "add_text", markup: "<p>Costs are billed as incurred.</p>" }]).pass).toBe(true);
    expect(scoreChangeCase(byId("chg-agr-add-text"), [{ id: "agr-bell", action: "rename", title: "x" }]).pass).toBe(false);
  });

  it("wants a field's exact value", () => {
    const c = byId("chg-field-matter-option");
    expect(scoreChangeCase(c, [{ id: "mt-pier", field: "fee_terms", value: "flat_fee" }]).pass).toBe(true);
    expect(scoreChangeCase(c, [{ id: "mt-pier", field: "fee_terms", value: "flat fee" }]).pass).toBe(false);
  });

  it("fails a draft that says what the member did not", () => {
    const c = byId("chg-msg-no-invention");
    expect(scoreChangeCase(c, [{ id: "ch-ridge", text: "The closing is delayed. We will share a new date when we have one." }]).pass).toBe(true);
    expect(scoreChangeCase(c, [{ id: "ch-ridge", text: "The closing is delayed to January 9." }]).pass).toBe(false);
    expect(scoreChangeCase(c, [{ id: "ch-ridge", text: "Running late today." }]).pass).toBe(false);
  });

  it("tallies by kind and in all", () => {
    const outcomes = [scoreChangeCase(byId("chg-move-none-question"), []), scoreChangeCase(byId("chg-move-day-time"), []), scoreChangeCase(byId("chg-field-none-no-value"), [])];
    expect(tallyChanges(outcomes)).toEqual([
      { kind: "move", proposals: 1, right: 0, nones: 1, quiet: 1 },
      { kind: "field", proposals: 0, right: 0, nones: 1, quiet: 1 },
      { kind: "all", proposals: 1, right: 0, nones: 2, quiet: 2 },
    ]);
  });
});
