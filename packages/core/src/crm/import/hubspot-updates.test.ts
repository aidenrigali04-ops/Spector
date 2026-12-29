import { describe, expect, it } from "vitest";
import { hubspotFile, type CellReader, type HubspotProperty } from "./hubspot";
import { chosenColumns, toRemember, updatesFor, type HubspotChosen } from "./hubspot-updates";

const prop = (name: string, p: Partial<HubspotProperty> = {}): HubspotProperty => ({ name, label: name, type: "string", fieldType: "text", options: [], own: false, calculated: false, readOnly: false, money: false, ...p });

describe("what a change in HubSpot does here", () => {
  const phone = (theirs: unknown, seen: unknown, ours: unknown) => {
    const got = updatesFor({ theirs: theirs === undefined ? {} : { phone: theirs }, seen: seen === undefined ? {} : { phone: seen }, ours: { phone: ours } });
    return [got.set.phone, got.seen.phone];
  };

  it("takes a new value where Spector has the one HubSpot gave before", () => {
    expect(phone("2", "1", "1")).toEqual(["2", "2"]);
    expect(phone("2", " 1 ", "1")).toEqual(["2", "2"]);
  });

  it("leaves what somebody changed or cleared here, now and the next time it changes there", () => {
    expect(phone("2", "1", "9")).toEqual([undefined, "2"]);
    expect(phone("2", "1", null)).toEqual([undefined, "2"]);
    expect(phone("3", "2", "9")).toEqual([undefined, "3"]);
    // Undo put 1 back after 2 was taken: HubSpot still says 2, and it stays undone.
    expect(phone("2", "2", "1")).toEqual([undefined, "2"]);
  });

  it("fills in what HubSpot never had, only where it's empty here", () => {
    expect(phone("2", undefined, null)).toEqual(["2", "2"]);
    expect(phone("2", undefined, "")).toEqual(["2", "2"]);
    expect(phone("2", undefined, "9")).toEqual([undefined, "2"]);
  });

  it("does nothing for one that's the same, or emptied in HubSpot", () => {
    expect(phone("1", "1", "1")).toEqual([undefined, "1"]);
    expect(phone("2", "1", "2")).toEqual([undefined, "2"]);
    expect(phone(undefined, "1", "1")).toEqual([undefined, "1"]);
    expect(phone("  ", "1", "1")).toEqual([undefined, "1"]);
  });

  it("never renames anyone, or moves a person to another client, and keeps no copy of either", () => {
    const theirs = { name: "New name", kind: "person", first_name: "Kit", last_name: "Yarrow", client: "Yarrow", email: "kit@yarrow.example" };
    expect(updatesFor({ theirs, seen: {}, ours: { name: "Old name", client: null } })).toEqual({ set: { email: "kit@yarrow.example" }, seen: { email: "kit@yarrow.example" } });
    expect(toRemember({ ...theirs, phone: " " })).toEqual({ email: "kit@yarrow.example" });
  });

  it("still takes a change where Spector's was only written another way", () => {
    // What accepting a formatting fix leaves: the same number, address and words.
    const seen = { phone: "617-555-0100", email: "Ada@Tern.example", title: "General  Counsel" };
    const ours = { phone: "(617) 555-0100", email: "ada@tern.example", title: "General Counsel" };
    const theirs = { phone: "617-555-0199", email: "ada@new.example", title: "Partner" };
    expect(updatesFor({ theirs, seen, ours }).set).toEqual(theirs);
    // Written another way there, it's no change; another number here is somebody's own.
    expect(updatesFor({ theirs: { ...seen, phone: "617.555.0100" }, seen, ours }).set).toEqual({});
    expect(updatesFor({ theirs, seen, ours: { ...ours, phone: "(617) 555-0101" } }).set).toEqual({ email: theirs.email, title: theirs.title });
  });

  it("tells numbers, choices and websites apart as the database keeps them", () => {
    const got = updatesFor({
      theirs: { "properties.value": 12, "properties.score": 0, "properties.tags": ["a", "b"], domain: "Yarrow.example", status: "client" },
      seen: { "properties.value": 10, "properties.score": 1, "properties.tags": ["a"], domain: "yarrow.example", status: "lead" },
      ours: { "properties.value": 10, "properties.score": 1, "properties.tags": ["a"], domain: "yarrow.example", status: "lead" },
    });
    expect(got.set).toEqual({ "properties.value": 12, "properties.score": 0, "properties.tags": ["a", "b"], status: "client" });
    expect(updatesFor({ theirs: { n: 0 }, seen: {}, ours: { n: null } }).set).toEqual({ n: 0 });
  });
});

describe("the columns somebody chose", () => {
  const reader = (properties: HubspotProperty[]): CellReader => ({ properties: new Map(properties.map((p) => [p.name, p])), timeZone: "America/New_York", stages: { customer: "client" } });
  const chosen: HubspotChosen = { object: "client", columns: [{ source: "name", key: "name" }, { source: "address", key: "address" }, { source: "tier", key: "properties.tier" }, { source: "gone", key: "industry" }], stages: { customer: "client" } };
  const before = [prop("name"), prop("address"), prop("city"), prop("tier", { own: true }), prop("gone", { own: true })];

  it("are found by HubSpot's own names, whatever they're labelled now, without those it no longer has", () => {
    const now = [prop("tier", { own: true, label: "Level" }), prop("name", { label: "Company name" }), prop("address"), prop("city")];
    expect(chosenColumns("companies", chosen, now).map((c) => [c.column.header, c.choice])).toEqual([
      ["Company name", { to: "property", key: "name" }],
      ["Address", { to: "property", key: "address" }],
      ["Level", { to: "property", key: "properties.tier" }],
    ]);
  });

  it("are kept from an import's file, and read the same record the same way", () => {
    const columns = chosenColumns("companies", chosen, before);
    const def = { id: "d", object: "client" as const, key: "tier", label: "Tier", type: "text" as const, options: [], group: "", description: null, position: 0, archived: false };
    const file = hubspotFile("client", columns, [{ id: "1", values: { name: "Yarrow", address: "1 Elm", city: "Salem", tier: "Gold" } }], reader(before), [def]);
    expect(file.sources).toEqual(["name", "address", "tier", "gone"]);
    expect(file.rows[0]!.cells.slice(0, 3)).toEqual(["Yarrow", "1 Elm, Salem", "Gold"]);
  });

  it("have a name of their own each, for a contact who becomes a client too", () => {
    const contact = chosenColumns("contacts", { object: "client", columns: [{ source: "firstname", key: "name" }, { source: "", key: "kind" }, { source: "email", key: "email" }], stages: {} }, [prop("firstname"), prop("lastname"), prop("email")]);
    expect(contact.map((c) => c.column.header)).toEqual(["Full name", "Client type", "email"]);
  });
});
