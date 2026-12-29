import { describe, expect, it } from "vitest";
import type { CustomProperty } from "../custom-properties";
import {
  choiceProblem,
  hubspotCell,
  hubspotClientsAtOnce,
  hubspotColumns,
  hubspotFile,
  newPropertyFor,
  stageStatus,
  suggestColumns,
  type CellReader,
  type HubspotProperty,
  type HubspotRecord,
  type SuggestedColumn,
} from "./hubspot";

const prop = (name: string, p: Partial<HubspotProperty> = {}): HubspotProperty => ({
  name,
  label: name,
  type: "string",
  fieldType: "text",
  options: [],
  own: false,
  calculated: false,
  readOnly: false,
  money: false,
  ...p,
});
const options = (...labels: string[]) => labels.map((label, i) => ({ value: `opt_${i}`, label, hidden: false }));
const def = (p: Partial<CustomProperty> & Pick<CustomProperty, "key" | "label">): CustomProperty => ({
  id: `def-${p.key}`,
  object: "client",
  type: "text",
  options: [],
  group: "Custom properties",
  description: null,
  position: 0,
  archived: false,
  ...p,
});
const record = (id: string, values: Record<string, string>): HubspotRecord => ({ id, values });
const reader = (properties: HubspotProperty[]): CellReader => ({
  properties: new Map(properties.map((p) => [p.name, p])),
  timeZone: "America/New_York",
  stages: { customer: "client", lead: "lead", "": "lead" },
});

const COMPANY = [
  prop("name", { label: "Company name" }),
  prop("domain", { label: "Company Domain Name" }),
  prop("website", { label: "Website URL" }),
  prop("phone", { label: "Phone Number", type: "phone_number" }),
  prop("city", { label: "City" }),
  prop("address", { label: "Street Address" }),
  prop("state", { label: "State/Region" }),
  prop("zip", { label: "Postal Code" }),
  prop("industry", { label: "Industry", type: "enumeration", fieldType: "select", options: [{ value: "MARITIME", label: "Maritime", hidden: false }] }),
  prop("lifecyclestage", { label: "Lifecycle Stage", type: "enumeration", fieldType: "radio", options: [{ value: "customer", label: "Customer", hidden: false }] }),
  prop("createdate", { label: "Create Date", type: "datetime", readOnly: true }),
  prop("hs_object_id", { label: "Record ID", type: "number", readOnly: true }),
  prop("annualrevenue", { label: "Annual Revenue", type: "number", money: true }),
  prop("fleet_size", { label: "Fleet size", type: "number", own: true }),
  prop("score", { label: "Score", type: "number", own: true, calculated: true }),
  prop("description", { label: "Description", fieldType: "textarea" }),
];
const read = (s: SuggestedColumn[], header: string) => s.find((x) => x.column.header === header);

describe("a property Spector would make", () => {
  it("takes HubSpot's name, type and choices", () => {
    expect(newPropertyFor(prop("a", { label: " Fleet  size ", type: "number" }))).toEqual({ label: "Fleet size", type: "number", options: [] });
    expect(newPropertyFor(prop("a", { type: "number", money: true })).type).toBe("money");
    expect(newPropertyFor(prop("a", { type: "datetime" })).type).toBe("date");
    expect(newPropertyFor(prop("a", { type: "bool" }))).toMatchObject({ type: "choice", options: ["Yes", "No"] });
    expect(newPropertyFor(prop("a", { type: "enumeration", fieldType: "select", options: options("Gold", "Silver") }))).toMatchObject({ type: "choice", options: ["Gold", "Silver"] });
  });

  it("is text where Spector has no such type, or the choices don't fit", () => {
    expect(newPropertyFor(prop("a", { type: "enumeration", fieldType: "checkbox", options: options("Gold") })).type).toBe("text");
    expect(newPropertyFor(prop("a", { type: "enumeration", fieldType: "select", options: options(...Array.from({ length: 101 }, (_, i) => `Option ${i}`)) })).type).toBe("text");
    expect(newPropertyFor(prop("a", { type: "enumeration", fieldType: "select", options: options("x".repeat(81)) })).type).toBe("text");
    expect(newPropertyFor(prop("a", { type: "enumeration", fieldType: "select" })).type).toBe("text");
  });
});

describe("what a company has", () => {
  const columns = hubspotColumns("companies", "client", COMPANY);
  const cell = (header: string, values: Record<string, string>) => hubspotCell(columns.find((c) => c.header === header)!, record("1", values), reader(COMPANY));

  it("goes to Spector's own properties where it has them, once each", () => {
    expect(columns.filter((c) => c.to).map((c) => [c.header, c.to])).toEqual([
      ["Company name", "name"],
      ["Company Domain Name", "domain"],
      ["Phone Number", "phone"],
      ["Industry", "industry"],
      ["Lifecycle Stage", "status"],
      ["Address", "address"],
    ]);
    expect(columns.some((c) => ["City", "Website URL"].includes(c.header))).toBe(false);
  });

  it("reads each value as a person would write it", () => {
    expect(cell("Address", { address: "120 Harbor St", city: "Salem", state: "MA", zip: "01970" })).toBe("120 Harbor St, Salem, MA 01970");
    expect(cell("Company Domain Name", { website: "https://harbor.example" })).toBe("https://harbor.example");
    expect(cell("Company name", { domain: "harbor.example" })).toBe("harbor.example");
    expect(cell("Industry", { industry: "MARITIME" })).toBe("Maritime");
    expect(cell("Lifecycle Stage", { lifecyclestage: "customer" })).toBe("Client");
    expect(cell("Lifecycle Stage", {})).toBe("Lead");
    expect(cell("Annual Revenue", { annualrevenue: "1.2E7" })).toBe("12000000");
    // 2am in London on March 1 was still February in New York.
    expect(cell("Create Date", { createdate: "2024-03-01T02:00:00Z" })).toBe("2024-02-29");
  });

  it("tells two properties of one name apart", () => {
    const two = hubspotColumns("companies", "client", [prop("tier", { label: "Tier" }), prop("tier_2", { label: "tier" })]);
    expect(two.map((c) => [c.header, c.make?.label])).toEqual([
      ["Tier", "Tier"],
      ["tier (tier_2)", "tier (tier_2)"],
    ]);
  });
});

describe("what a contact has", () => {
  const CONTACT = [prop("firstname"), prop("lastname"), prop("email"), prop("phone"), prop("mobilephone"), prop("associatedcompanyid"), prop("lifecyclestage")];
  const cells = (object: "client" | "person", values: Record<string, string>) =>
    Object.fromEntries(hubspotColumns("contacts", object, CONTACT).map((c) => [c.to ?? c.header, hubspotCell(c, record("1", values), reader(CONTACT))]));

  it("names a person by what there is", () => {
    expect(cells("person", { firstname: "Lena", lastname: "Marsh" })).toMatchObject({ first_name: "Lena", last_name: "Marsh" });
    expect(cells("person", { lastname: "Marsh" })).toMatchObject({ first_name: "Marsh", last_name: "" });
    expect(cells("person", { email: "lena@harbor.example", mobilephone: "555-0101" })).toMatchObject({ first_name: "lena@harbor.example", last_name: "", phone: "555-0101" });
  });

  it("is a client of their own in a firm whose clients are individuals", () => {
    expect(cells("client", { firstname: "Lena", lastname: "Marsh", email: "lena@harbor.example" })).toMatchObject({ name: "Lena Marsh", kind: "Person", email: "lena@harbor.example", status: "Lead" });
  });

  it("keeps HubSpot's company id out of the choices", () => {
    expect(hubspotColumns("contacts", "person", CONTACT).some((c) => c.header === "associatedcompanyid")).toBe(false);
  });
});

describe("where each column starts", () => {
  const columns = hubspotColumns("companies", "client", COMPANY);
  const looked = Array.from({ length: 20 }, (_, i) =>
    record(String(i), { name: `Harbor ${i}`, createdate: "2024-03-01", score: "3", annualrevenue: "10", ...(i === 0 ? { fleet_size: "4", description: "Boats" } : {}) }),
  );
  const suggest = (defs: CustomProperty[] = [], extra: { canMake?: boolean; remembered?: Record<string, string> } = {}) =>
    suggestColumns("client", { columns, looked, reader: reader(COMPANY), defs, remembered: extra.remembered ?? null, canMake: extra.canMake ?? true });

  it("ticks what the firm made and what's often filled in, and says why the rest isn't", () => {
    const s = suggest();
    expect(Object.fromEntries(s.map((x) => [x.column.header, x.leftOut]))).toMatchObject({
      "Company name": null,
      "Phone Number": "empty",
      "Annual Revenue": null,
      "Fleet size": null,
      Description: "rare",
      Score: "calculated",
      "Create Date": "bookkeeping",
    });
    expect(read(s, "Fleet size")).toMatchObject({ filled: 1, samples: ["4"], choice: { to: "new", make: { label: "Fleet size", type: "number" } } });
  });

  it("uses the firm's property of the same name, and offers an archived one back", () => {
    expect(read(suggest([def({ key: "fleet", label: "Fleet Size", type: "number" })]), "Fleet size")!.choice).toEqual({ to: "property", key: "properties.fleet" });
    const archived = [def({ key: "fleet", label: "Fleet Size", type: "number", archived: true })];
    expect(read(suggest(archived), "Fleet size")).toMatchObject({ choice: { to: "property", key: "properties.fleet" }, leftOut: null });
    expect(read(suggest(archived, { canMake: false }), "Fleet size")!.leftOut).toBe("no_permission");
  });

  it("goes where it went last time, even after a rename", () => {
    const renamed = [def({ key: "fleet", label: "Vessels", type: "number" })];
    expect(read(suggest(renamed, { remembered: { "Fleet size": "properties.fleet" } }), "Fleet size")!.choice).toEqual({ to: "property", key: "properties.fleet" });
    expect(read(suggest(renamed, { remembered: { "Fleet size": "properties.gone" } }), "Fleet size")!.choice.to).toBe("new");
  });

  it("ticks no new property for someone who can't make one, or past the firm's 100", () => {
    expect(read(suggest([], { canMake: false }), "Fleet size")!.leftOut).toBe("no_permission");
    const full = Array.from({ length: 99 }, (_, i) => def({ key: `p${i}`, label: `P${i}` }));
    const s = suggest(full);
    expect(s.filter((x) => x.leftOut === null && x.choice.to === "new")).toHaveLength(1);
    expect(s.filter((x) => x.leftOut === "no_room")).toHaveLength(1);
  });

  it("says what stops the choice before anything is sent", () => {
    const fleet = columns.find((c) => c.header === "Fleet size")!;
    const revenue = columns.find((c) => c.header === "Annual Revenue")!;
    const make = (label: string) => ({ to: "new" as const, make: { label, type: "text" as const, options: [] } });
    expect(choiceProblem("client", [{ column: fleet, choice: make("Fleet") }, { column: revenue, choice: make("Revenue") }], [])).toBeNull();
    expect(choiceProblem("client", [{ column: fleet, choice: make(" ") }], [])).toBe("Name the new property for “Fleet size”.");
    expect(choiceProblem("client", [{ column: fleet, choice: make("A") }, { column: revenue, choice: make("a") }], [])).toMatch(/already a property called a/);
    expect(choiceProblem("client", [{ column: fleet, choice: make("Tier") }], [def({ key: "tier", label: "Tier" })])).toMatch(/already a property called Tier/);
    const full = Array.from({ length: 100 }, (_, i) => def({ key: `p${i}`, label: `P${i}` }));
    expect(choiceProblem("client", [{ column: fleet, choice: make("Fleet") }], full)).toMatch(/room for 0 more. Untick 1/);
  });
});

describe("the records as a file", () => {
  const PROPS = [...COMPANY, prop("tier", { label: "Tier", type: "enumeration", fieldType: "select", options: options("Gold", "Silver") })];
  const columns = hubspotColumns("companies", "client", PROPS);
  const at = (header: string) => columns.find((c) => c.header === header)!;

  it("has a row for each record, and what to make and restore first", () => {
    const file = hubspotFile(
      "client",
      [
        { column: at("Company name"), choice: { to: "property", key: "name" } },
        { column: at("Fleet size"), choice: { to: "property", key: "properties.fleet" } },
        { column: at("Tier"), choice: { to: "new", make: newPropertyFor(PROPS.at(-1)!) } },
        { column: at("Description"), choice: { to: "nothing" } },
      ],
      [record("71", { name: "Harbor", fleet_size: "4", tier: "opt_1" }), record("72", { name: "Quay" })],
      reader(PROPS),
      [def({ key: "fleet", label: "Fleet", type: "number", archived: true })],
    );
    expect(file).toEqual({
      headers: ["Company name", "Fleet size", "Tier"],
      sources: ["name", "fleet_size", "tier"],
      rows: [
        { n: 2, cells: ["Harbor", "4", "Silver"] },
        { n: 3, cells: ["Quay", "", ""] },
      ],
      mapping: { "Company name": "name", "Fleet size": "properties.fleet", Tier: null },
      make: [{ header: "Tier", label: "Tier", type: "choice", options: ["Gold", "Silver"] }],
      restore: ["fleet"],
      ids: ["71", "72"],
      misfits: [],
    });
  });

  it("brings a record in without the value that doesn't fit, and says which", () => {
    const file = hubspotFile(
      "client",
      [
        { column: at("Company name"), choice: { to: "property", key: "name" } },
        { column: at("Tier"), choice: { to: "new", make: newPropertyFor(PROPS.at(-1)!) } },
        { column: at("Description"), choice: { to: "new", make: { label: "Description", type: "text", options: [] } } },
        { column: at("Company Domain Name"), choice: { to: "property", key: "domain" } },
      ],
      [record("71", { name: "Harbor", tier: "gone", description: `Boats\nand ${"x".repeat(600)}`, domain: "not a site" })],
      reader(PROPS),
      [],
    );
    const [name, tier, description, domain] = file.rows[0]!.cells;
    expect([name, tier, domain]).toEqual(["Harbor", "", ""]);
    expect(description).toMatch(/^Boats and x+…$/);
    expect([...description!].length).toBe(500);
    expect(file.misfits.map((m) => [m.n, m.header, m.kept])).toEqual([
      [2, "Tier", "none"],
      [2, "Description", "cut"],
      [2, "Company Domain Name", "none"],
    ]);
  });
});

it("reads HubSpot's stages as Lead, Client and Former", () => {
  const of = (value: string, label: string) => stageStatus({ value, label });
  expect(["subscriber", "opportunity", "customer", "evangelist"].map((v) => of(v, v))).toEqual(["lead", "lead", "client", "client"]);
  expect([of("81", "Past client"), of("82", "Active client"), of("83", "Consult booked")]).toEqual(["former", "client", "lead"]);
});

it("brings in fewer new clients at once the more names a firm has", () => {
  expect([0, 4_000, 12_000, 20_000, 40_000, 2_000_000].map(hubspotClientsAtOnce)).toEqual([2000, 2000, 2000, 1250, 620, 20]);
});
