import type { CustomProperty } from "@spector/core";
import { describe, expect, it } from "vitest";
import type { MergeEffect } from "@/server/crm/merge";
import { effectsText, isStop, mergeRows, movesText, stopText, takeFor } from "./merge-rows";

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

describe("what the sheet says will happen", () => {
  it("lists everything that moves, meetings held in Spector beside the ones people logged", () => {
    expect(movesText("client", { matters: 2, people: 1, activities: 1, meetings: 1, events: 1, invoices: 3, time: 1, expenses: 2, rates: 4 })).toBe(
      "2 matters, 1 person, 2 notes, calls and meetings, 1 calendar event, 3 invoices, 1 time entry and 2 expenses",
    );
    expect(movesText("client", { meetings: 1 })).toBe("1 note, call or meeting");
    expect(movesText("client", { matters: 0 })).toBeNull();
  });

  const nobody: MergeEffect = { opens: null, shared: 0, closes: [], portal: { sees: [], loses: [] } };

  it("says who will see more, and nothing when nobody will", () => {
    expect(effectsText("client", "Quarry Lane", nobody)).toEqual([]);
    expect(effectsText("client", "Quarry Lane", { ...nobody, opens: "team", shared: 1 })).toEqual([
      "Some people at the firm can open only one of these clients. Once merged, they'll see everything on either that isn't on a matter: notes, tasks, events, documents, messages, email and agreements.",
      "Quarry Lane is shared with one person, who will be able to open the matters that move.",
    ]);
    expect(effectsText("person", "Noor Haddad", { ...nobody, opens: "team" })).toEqual([
      "Some people at the firm can open only one of these records. Once merged, they'll see the notes, tasks and contact details of both.",
    ]);
    expect(effectsText("client", "Quarry Lane", { ...nobody, shared: 2 })).toEqual(["Quarry Lane is shared with 2 people, who will be able to open the matters that move."]);
  });

  it("says who won't be able to open it, and whose work goes with it", () => {
    const closes = [
      { name: "Sam Reyes", work: 2 },
      { name: "Priya Natarajan", work: 1 },
      { name: "Ada Moss", work: 0 },
    ];
    const own =
      "On matters of their own, this client and its people won't be named as parties any more, and calls, tasks and chats about them go out of sight.";
    expect(effectsText("client", "Quarry Lane", { ...nobody, closes })).toEqual([
      "Sam Reyes, Priya Natarajan, and Ada Moss won't be able to open the merged client, or what they have on it, unless they're on one of its matters. That takes open tasks, promises, deadlines or events out of their lists: 2 for Sam Reyes and 1 for Priya Natarajan. Reassign that work first, or add these people to one of its matters.",
      own,
    ]);
    expect(effectsText("client", "Quarry Lane", { ...nobody, closes: closes.slice(2) })).toEqual([
      "Ada Moss won't be able to open the merged client, or what they have on it, unless they're on one of its matters.",
      own,
    ]);
    expect(effectsText("person", "Noor Haddad", { ...nobody, closes: closes.slice(0, 1) })).toEqual([
      "Sam Reyes won't be able to open the merged record, or what they have on it, unless they're on one of its matters. That takes open tasks, promises, deadlines or events out of their lists: 2 for Sam Reyes. Reassign that work first, or add them to one of its matters.",
      "On matters of their own, this person won't be named as a party any more, and calls and tasks about them go out of sight.",
    ]);
    // A big firm: a few names, and how many more.
    expect(effectsText("client", "Quarry Lane", { ...nobody, closes: ["A", "B", "C", "D", "E"].map((name) => ({ name, work: 0 })) })[0]).toMatch(/^A, B, C, and 2 others won't/);
  });

  it("says who in the client portal will see what the firm shared with the other, and who won't see either", () => {
    const portal = (sees: string[], loses: string[] = []) => effectsText("client", "Quarry Lane", { ...nobody, portal: { sees, loses } });
    expect(portal(["Kay Ross"])).toEqual(["Kay Ross signs in to the client portal for one of these clients, and will see what the firm has shared with either."]);
    expect(portal(["Kay Ross", "Tom Vale"])).toEqual(["Kay Ross and Tom Vale sign in to the client portal for these clients. Each will see what the firm has shared with either."]);
    expect(portal([], ["Kay Ross"])).toEqual([
      "Kay Ross won't see anything in the client portal any more, unless whoever made their link is on one of the merged client's matters. Make them a new link after the merge.",
    ]);
    expect(portal(["Ada Moss"], ["Kay Ross", "Tom Vale"])[1]).toMatch(/^Kay Ross and Tom Vale won't see anything .* Make each of them a new link after the merge\.$/);
  });

  it("says why two records stay apart, and nothing of a matter the person can't open but that there is one", () => {
    expect(stopText("client", "restricted", "Bell Ltd")).toBe("Part of Bell Ltd is on a matter you can't open. Someone who can open that matter may be able to merge them.");
    expect(stopText("client", "restricted", "Bell Ltd", "Bell Ltd")).toMatch(/ You can merge them if you keep Bell Ltd instead\.$/);
    expect(stopText("client", "apart")).toBe("Part of one of these clients is on a matter you can't open, so these two stay apart.");
    expect(stopText("person", "apart")).toBe("Part of one of these records is on a matter you can't open, so these two stay apart.");
    expect(stopText("client", "walled")).toMatch(/^Some people at the firm are kept out of one of these clients\./);
    expect([...(["restricted", "apart", "walled"] as const), "team" as const, null, undefined].map(isStop)).toEqual([true, true, true, false, false, false]);
  });
});
