// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { toConflictHit, type ConflictRow } from "@/server/crm/conflicts";
import { ConflictHitItem } from "./conflict-hits";

const ROW: ConflictRow = { kind: "person", record_id: "p1", name: "Marla Quill", matter_name: "Harbor v. Quill", matter_number: "2026-0004", role: "adverse_party", status: null };

const said = (row: ConflictRow) => {
  const host = document.createElement("ul");
  host.innerHTML = renderToStaticMarkup(<ConflictHitItem hit={toConflictHit(row)} />);
  return [...host.querySelectorAll("p")].map((p) => p.textContent);
};

describe("one name a conflict search found", () => {
  it("says the other name it was found by, and what they are to the firm", () => {
    expect(said({ ...ROW, alias: "Marla Pellworth" })).toEqual(["Marla Quill", "Also known as Marla Pellworth", "Adverse party on Harbor v. Quill (2026-0004)"]);
  });

  it("says nothing of other names when its own was found, or the database doesn't look for them yet", () => {
    for (const row of [{ ...ROW, alias: null }, ROW]) expect(said(row)).toEqual(["Marla Quill", "Adverse party on Harbor v. Quill (2026-0004)"]);
  });
});
