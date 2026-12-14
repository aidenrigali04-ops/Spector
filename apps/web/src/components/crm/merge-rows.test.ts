import type { CustomProperty } from "@spector/core";
import { describe, expect, it } from "vitest";
import { mergeRows, takeFor } from "./merge-rows";

const tier: CustomProperty = {
  id: "00000000-0000-4000-8000-00000000a001",
  position: 0,
  key: "tier",
  label: "Tier",
  object: "client",
  type: "choice",
  group: "Custom properties",
  description: null,
  options: [
    { value: "gold", label: "Gold" },
    { value: "bronze", label: "Bronze", archived: true },
  ],
  archived: false,
};
const retired: CustomProperty = { ...tier, id: "00000000-0000-4000-8000-00000000a002", key: "region", label: "Region", type: "text", options: [], archived: true };

const client = (name: string, values: Record<string, unknown>, custom: Record<string, unknown> = {}) => ({ name, values: { name, ...values }, custom });

describe("mergeRows", () => {
  const kept = client("Ridgeway Holdings LLC", { domain: "ridgeway.example", phone: "555-0110", email: null, status: "lead", industry: null });
  const other = client("Ridgeway Holdings", { domain: "ridgeway.example", phone: null, email: "legal@ridgeway.example", status: "client", industry: "Shipping" }, { tier: "gold" });

  it("lists each value the other holds differently, picking the other's where the kept record has none", () => {
    const rows = mergeRows("client", kept, other, [tier]);
    expect(rows.map((r) => [r.key, r.pick, r.pickable])).toEqual([
      ["name", "kept", false],
      ["status", "kept", true],
      ["email", "other", true],
      ["industry", "other", true],
      ["properties.tier", "other", true],
    ]);
  });

  it("says why a client's name can't be picked", () => {
    const name = mergeRows("client", kept, other, [])[0]!;
    expect(name.note).toBe("A client keeps its own name. To use this one, keep this record instead.");
  });

  it("leaves out an archived property, and won't pick an archived option", () => {
    const rows = mergeRows("client", client("A", {}), client("B", {}, { tier: "bronze", region: "West" }), [tier, retired]);
    expect(rows.map((r) => r.key)).toEqual(["name", "properties.tier"]);
    expect(rows[1]).toMatchObject({ pick: "kept", pickable: false, note: "Bronze is an archived option, so it stays with B." });
  });

  it("treats a person's name as one row and their roles in any order as the same", () => {
    const rows = mergeRows(
      "person",
      { name: "Noor Haddad", values: { first_name: "Noor", last_name: "Haddad", client_roles: ["billing_contact", "decision_maker"], title: null }, custom: {} },
      { name: "Noor H. Haddad", values: { first_name: "Noor H.", last_name: "Haddad", client_roles: ["decision_maker", "billing_contact"], title: "Controller" }, custom: {} },
      [],
    );
    expect(rows.map((r) => [r.key, r.kept, r.other, r.pick])).toEqual([
      ["name", "Noor Haddad", "Noor H. Haddad", "kept"],
      ["title", null, "Controller", "other"],
    ]);
  });
});

describe("takeFor", () => {
  it("names the keys picked from the other record, a person's name as both its parts", () => {
    const rows = mergeRows(
      "person",
      { name: "Noor Haddad", values: { first_name: "Noor", last_name: "Haddad", email: "noor@old.example" }, custom: {} },
      { name: "Noor Haddad-Lane", values: { first_name: "Noor", last_name: "Haddad-Lane", email: "noor@acme.example" }, custom: {} },
      [],
    );
    expect(takeFor(rows, {})).toEqual([]);
    expect(takeFor(rows, { name: "other", email: "other" })).toEqual(["first_name", "last_name", "email"]);
  });

  it("never takes a value that can't be picked", () => {
    const rows = mergeRows("client", client("A", {}), client("B", {}), []);
    expect(takeFor(rows, { name: "other" })).toEqual([]);
  });
});
