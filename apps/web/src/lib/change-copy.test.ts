import { describe, expect, it } from "vitest";
import { changeLines } from "./change-copy";

const DOC = "22222222-2222-4222-8222-222222222222";

describe("what a document edit's card shows", () => {
  it("is the old words over the new, and each paragraph's on a line of its own for an edit of several", () => {
    const one = { kind: "edit_document" as const, documentId: DOC, title: "Letter", find: "within 30 days", replace: "within 45 days" };
    expect(changeLines(one)).toEqual([{ label: "Now", text: "within 30 days" }, { label: "Suggested", text: "within 45 days" }]);
    expect(changeLines({ ...one, replace: "" })[1]).toEqual({ label: "Suggested", text: "(taken out)" });
    const many = { ...one, find: "The Client pays\nCosts stay\nThe Client may", replace: "The Customer pays\nCosts stay\n" };
    expect(changeLines(many)).toEqual([{ label: "Now", text: "The Client pays\nThe Client may" }, { label: "Suggested", text: "The Customer pays\n(taken out)" }]);
  });

  it("counts the places of a word changed everywhere, in place of listing them", () => {
    const all = { kind: "edit_document" as const, documentId: DOC, title: "NDA", find: "Discloser", replace: "Disclosing Party", everywhere: true, places: 9 };
    expect(changeLines(all)).toEqual([{ label: "Now", text: "Discloser, in 9 places" }, { label: "Suggested", text: "Disclosing Party" }]);
  });
});
