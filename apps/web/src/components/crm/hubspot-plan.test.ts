import type { CustomProperty, HubspotProperty, HubspotRecord } from "@spector/core";
import { describe, expect, it } from "vitest";
import type { HubspotSetup } from "@/server/crm/hubspot-setup";
import { chooseFor, leftAfter, nextGo, propertiesToRead, readyPart, rowsIn, startPlan, viewPlan, without, type ReadyPart } from "./hubspot-plan";

const prop = (name: string, label: string, p: Partial<HubspotProperty> = {}): HubspotProperty => ({ name, label, type: "string", fieldType: "text", options: [], own: false, calculated: false, readOnly: false, money: false, ...p });
const stages = [
  { value: "customer", label: "Customer", count: 2 },
  { value: "subscriber", label: "Subscriber", count: 1 },
];
const tier = prop("tier", "Tier", { own: true });
const setup = (o: Partial<HubspotSetup> = {}, counts = stages): HubspotSetup => ({
  at: "2026-12-29T12:00:00+00:00",
  account: null,
  looks: {
    companies: {
      total: 3,
      stages: counts,
      properties: [prop("name", "Company name"), prop("phone", "Phone Number"), tier, prop("lifecyclestage", "Lifecycle Stage")],
      looked: [{ id: "71", values: { name: "Harbor", phone: "555-0101", tier: "Gold", lifecyclestage: "customer" } }],
    },
    contacts: {
      total: 3,
      stages: counts,
      properties: [prop("firstname", "First Name"), prop("lastname", "Last Name"), prop("email", "Email"), tier],
      looked: [{ id: "1", values: { firstname: "Lena", lastname: "Marsh", email: "lena@harbor.example", tier: "Gold" } }],
    },
  },
  here: { companies: 0, contacts: 0 },
  defs: { client: [], person: [] },
  remembered: { companies: null, contacts: null },
  canMake: true,
  timeZone: "America/New_York",
  ...o,
});
const COMPANIES: HubspotRecord[] = [
  { id: "71", values: { name: "Harbor", tier: "Gold", lifecyclestage: "customer" } },
  { id: "72", values: { name: "Quay", lifecyclestage: "subscriber" } },
  { id: "73", values: { name: "Pier", lifecyclestage: "customer" } },
];
const row = (view: ReturnType<typeof viewPlan>["companies"], header: string) => view.rows.find((r) => r.suggested.column.header === header)!;

describe("what's chosen before anyone chooses", () => {
  it("is both kinds, everyone in them, and the likely details", () => {
    const s = setup();
    const { companies, contacts } = viewPlan(s, startPlan(s));
    expect([companies.on, companies.count, contacts.on, contacts.count, companies.problem, contacts.problem]).toEqual([true, 3, true, 3, null, null]);
    expect(companies.rows.map((r) => [r.suggested.column.header, r.on, r.needed])).toEqual([
      ["Company name", true, true],
      ["Phone Number", true, false],
      ["Lifecycle Stage", true, false],
      ["Tier", true, false],
    ]);
    expect(propertiesToRead(contacts)).toEqual(["firstname", "lastname", "email", "tier", "lifecyclestage", "associatedcompanyid"]);
  });
});

describe("the records that come in", () => {
  it("are those in the stages chosen, as what each stage is here", () => {
    const s = setup();
    const plan = startPlan(s);
    const some = { ...plan, companies: { ...plan.companies, stages: { customer: "former", subscriber: "out" } as const } };
    const view = viewPlan(s, some).companies;
    expect(view.count).toBe(2);
    const { part, names } = readyPart(s, some.companies, view, COMPANIES)!;
    expect(part).toMatchObject({ from: "companies", object: "client", headers: ["Company name", "Phone Number", "Lifecycle Stage", "Tier"], ids: ["71", "73"], companies: null });
    expect(part.rows.map((r) => r.cells)).toEqual([
      ["Harbor", "", "Former", "Gold"],
      ["Pier", "", "Former", ""],
    ]);
    expect(names.get(3)).toBe("Pier");
    expect(without(part, new Set([2]))).toMatchObject({ rows: [{ n: 3 }], ids: ["73"], companies: null });
  });

  it("aren't more than one import holds, unless HubSpot says whose they are", () => {
    const many = [{ value: "customer", label: "Customer", count: 12_000 }];
    const s = setup({}, many);
    expect(viewPlan(s, startPlan(s)).companies.problem).toMatch(/^That's 12,000 companies, and 10,000 come in at a time/);
    const known = setup({ account: { id: "248", host: "app.hubspot.com" } }, many);
    expect(viewPlan(known, startPlan(known)).companies.problem).toBeNull();
  });

  it("carry each contact's company, which may have come in before", () => {
    const s = setup();
    const plan = startPlan(s);
    const records = [{ id: "1", values: { firstname: "Lena", associatedcompanyid: "71", lifecyclestage: "customer" } }];
    const view = viewPlan(s, plan).contacts;
    expect(readyPart(s, plan.contacts, view, records)!.part.companies).toEqual(["71"]);
    expect(readyPart(s, plan.contacts, view, [])).toBeNull();
  });
});

describe("one go after another", () => {
  const ready = (from: "companies" | "contacts", ids: string[], companies: (string | null)[] | null = null): ReadyPart => ({
    part: { from, object: from === "companies" ? "client" : "person", headers: ["Name"], rows: ids.map((id, i) => ({ n: i + 2, cells: [id] })), mapping: {}, make: [], restore: [], ids, companies, sources: ["name"], stages: {} },
    names: new Map(),
    misfits: ids.map((_, i) => ({ n: i + 2, header: "Name", value: "x", kept: "none" as const })),
  });
  const ids = (parts: readonly ReadyPart[]) => parts.map((r) => [r.part.from, r.part.ids]);
  const said = (...waiting: number[][]) => ({ atOnce: 1, saved: true, parts: waiting.map((w) => ({ waiting: w })) }) as unknown as Parameters<typeof leftAfter>[2];

  it("takes as many of each as an import holds, and no contact before its company", () => {
    const all = [ready("companies", ["a", "b", "c"]), ready("contacts", ["1", "2", "3", "4"], ["c", "a", null, "b"])];
    const first = nextGo(all, 2);
    // The first is at a company that isn't sent yet.
    expect(ids(first)).toEqual([["companies", ["a", "b"]], ["contacts", ["2", "3"]]]);
    expect(first[1]!.misfits.map((m) => m.n)).toEqual([3, 4]);
    // One company waited, so it's still to come, as is what wasn't sent.
    const left = leftAfter(all, first, said([3], []));
    expect([ids(left), rowsIn(left)]).toEqual([[["companies", ["b", "c"]], ["contacts", ["1", "4"]]], 4]);
    const second = nextGo(left, 2);
    expect(ids(second)).toEqual([["companies", ["b", "c"]], ["contacts", ["1", "4"]]]);
    expect(leftAfter(left, second, said([], []))).toEqual([]);
  });

  it("goes on with the contacts once the companies are in", () => {
    const all = [ready("contacts", ["1", "2", "3"], ["a", "a", "a"])];
    const first = nextGo(all, 2);
    expect(ids(first)).toEqual([["contacts", ["1", "2"]]]);
    expect(ids(leftAfter(all, first, said([])))).toEqual([["contacts", ["3"]]]);
  });
});

describe("changing where a detail goes", () => {
  it("takes the property from the one that had it", () => {
    const own: CustomProperty = { id: "d", object: "client", key: "level", label: "Level", type: "text", options: [], group: "", description: null, position: 0, archived: false };
    const s = setup({ defs: { client: [own], person: [] } });
    const plan = startPlan(s);
    const first = chooseFor(viewPlan(s, plan).companies, plan.companies, "Tier", { to: "property", key: "phone" });
    const view = viewPlan(s, { ...plan, companies: first }).companies;
    expect(row(view, "Tier")).toMatchObject({ on: true, choice: { to: "property", key: "phone" } });
    expect(row(view, "Phone Number").on).toBe(false);
  });

  it("names a contact's new property apart from a company's, when both become clients", () => {
    const s = setup();
    const plan = startPlan(s);
    const both = { ...plan, contacts: { ...plan.contacts, object: "client" as const } };
    const { contacts } = viewPlan(s, both);
    expect(row(contacts, "Tier").choice).toMatchObject({ to: "new", make: { label: "Tier (contact)" } });
    expect(contacts.problem).toBeNull();
    // Unless they name it the same themselves.
    const same = chooseFor(contacts, both.contacts, "Tier", { to: "new", make: { label: "tier", type: "text", options: [] } });
    expect(viewPlan(s, { ...both, contacts: same }).contacts.problem).toMatch(/already a property called tier/);
  });
});
