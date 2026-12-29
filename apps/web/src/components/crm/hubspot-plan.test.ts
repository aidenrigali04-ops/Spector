import type { CustomProperty, HubspotProperty, HubspotRecord } from "@spector/core";
import { describe, expect, it } from "vitest";
import type { HubspotSetup } from "@/server/crm/hubspot-setup";
import { chooseFor, propertiesToRead, readyPart, startPlan, viewPlan, without } from "./hubspot-plan";

const prop = (name: string, label: string, p: Partial<HubspotProperty> = {}): HubspotProperty => ({ name, label, type: "string", fieldType: "text", options: [], own: false, calculated: false, readOnly: false, money: false, ...p });
const stages = [
  { value: "customer", label: "Customer", count: 2 },
  { value: "subscriber", label: "Subscriber", count: 1 },
];
const tier = prop("tier", "Tier", { own: true });
const setup = (o: Partial<HubspotSetup> = {}, counts = stages): HubspotSetup => ({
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
    const { part, names } = readyPart(s, some.companies, view, COMPANIES, true)!;
    expect(part).toMatchObject({ from: "companies", object: "client", headers: ["Company name", "Phone Number", "Lifecycle Stage", "Tier"], ids: ["71", "73"], companies: null });
    expect(part.rows.map((r) => r.cells)).toEqual([
      ["Harbor", "", "Former", "Gold"],
      ["Pier", "", "Former", ""],
    ]);
    expect(names.get(3)).toBe("Pier");
    expect(without(part, new Set([2]))).toMatchObject({ rows: [{ n: 3 }], ids: ["73"], companies: null });
  });

  it("aren't more than one import holds", () => {
    const s = setup({}, [{ value: "customer", label: "Customer", count: 12_000 }]);
    expect(viewPlan(s, startPlan(s)).companies.problem).toMatch(/^That's 12,000 companies, and 10,000 come in at a time/);
  });

  it("carry each contact's company, unless no companies come in", () => {
    const s = setup();
    const plan = startPlan(s);
    const records = [{ id: "1", values: { firstname: "Lena", associatedcompanyid: "71", lifecyclestage: "customer" } }];
    const view = viewPlan(s, plan).contacts;
    expect(readyPart(s, plan.contacts, view, records, true)!.part.companies).toEqual(["71"]);
    expect(readyPart(s, plan.contacts, view, records, false)!.part.companies).toBeNull();
    expect(readyPart(s, plan.contacts, view, [], true)).toBeNull();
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
