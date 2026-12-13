import { describe, expect, it } from "vitest";
import type { CustomProperty } from "../custom-properties";
import { buildRows, guessMapping, importFields, mappingProblem, readCell, type ImportField, type ImportMember } from "./fields";

const def = (p: Partial<CustomProperty> & Pick<CustomProperty, "key" | "label" | "type">): CustomProperty => ({
  id: `def-${p.key}`,
  object: "client",
  options: [],
  group: "Firm details",
  description: null,
  position: 0,
  archived: false,
  ...p,
});
const DEFS: CustomProperty[] = [
  def({
    key: "tier",
    label: "Tier",
    type: "choice",
    options: [
      { value: "gold", label: "Gold" },
      { value: "silver", label: "Silver" },
      { value: "bronze", label: "Bronze", archived: true },
    ],
  }),
  def({ key: "retainer", label: "Retainer", type: "money" }),
  def({ key: "seats", label: "Seats", type: "number" }),
  def({ key: "renewal", label: "Renewal date", type: "date" }),
  def({ key: "partner", label: "Relationship partner", type: "person" }),
  def({ key: "fax", label: "Fax", type: "text", archived: true }),
  def({ key: "badge", label: "Badge", type: "text", object: "person" }),
];
const MEMBERS: ImportMember[] = [
  { id: "00000000-0000-4000-8000-0000000000a1", name: "Dana Okafor", email: "dana@firm.example" },
  { id: "00000000-0000-4000-8000-0000000000a2", name: "Priya Natarajan", email: "Priya@Firm.example" },
  { id: "00000000-0000-4000-8000-0000000000a3", name: "Sam Reyes", email: "sam@firm.example" },
  { id: "00000000-0000-4000-8000-0000000000a4", name: "Sam Reyes", email: "sam.r@firm.example" },
];
const CLIENT = importFields("client", DEFS);
const PERSON = importFields("person", DEFS);
const field = (fields: ImportField[], key: string) => fields.find((f) => f.key === key)!;
const read = (key: string, raw: string, fields = CLIENT) => readCell(field(fields, key), raw, MEMBERS);

describe("importFields", () => {
  it("offers Spector's own properties, then the firm's live ones of that kind, a choice with its live options", () => {
    expect(CLIENT.map((f) => f.key)).toEqual([
      "name",
      "kind",
      "status",
      "email",
      "phone",
      "domain",
      "industry",
      "address",
      "source",
      "practice_area",
      "client_since",
      "responsible_id",
      "originating_id",
      "properties.tier",
      "properties.retainer",
      "properties.seats",
      "properties.renewal",
      "properties.partner",
    ]);
    expect(field(CLIENT, "properties.tier").options?.map((o) => o.label)).toEqual(["Gold", "Silver"]);
    expect(PERSON.map((f) => f.key)).toEqual(["first_name", "last_name", "full_name", "email", "phone", "title", "company", "client", "properties.badge"]);
  });
});

describe("guessMapping", () => {
  it("guesses from each header's name, the property's key or a common name, each property once", () => {
    expect(guessMapping(["Company", "E-mail", "Website URL", "Phone Number", "TIER", "Notes"], CLIENT, null)).toEqual({
      Company: "name",
      "E-mail": "email",
      "Website URL": "domain",
      "Phone Number": "phone",
      TIER: "properties.tier",
      Notes: null,
    });
    // A property's own name comes before a common one.
    expect(guessMapping(["Company", "Name"], CLIENT, null)).toEqual({ Company: null, Name: "name" });
    expect(guessMapping(["First Name", "Surname", "Job Title", "client_since"], PERSON, null)).toEqual({
      "First Name": "first_name",
      Surname: "last_name",
      "Job Title": "title",
      client_since: null,
    });
  });

  it("lets the person's last import win, leaving out a property that's gone", () => {
    expect(guessMapping(["Company", "Notes", "Old fax"], CLIENT, { Company: "industry", Notes: "name", "Old fax": "properties.fax" })).toEqual({
      Company: "industry",
      Notes: "name",
      "Old fax": null,
    });
  });
});

describe("readCell", () => {
  it("sets nothing from an empty cell", () => {
    expect(read("email", "   ")).toEqual({ ok: true, value: null });
    expect(read("properties.tier", "")).toEqual({ ok: true, value: null });
  });

  it("reads text, an email and a website as the records keep them", () => {
    expect(read("industry", "  Shipping ")).toEqual({ ok: true, value: "Shipping" });
    expect(read("industry", "x".repeat(81))).toEqual({ ok: false, message: "Keep the industry under 80 characters." });
    expect(read("email", "not-an-email")).toEqual({ ok: false, message: "Enter an email address like name@example.com." });
    expect(read("domain", "https://www.Acme.example/about")).toEqual({ ok: true, value: "www.acme.example" });
  });

  it("reads a date written as Spector, a US spreadsheet, a sentence or Excel writes it", () => {
    for (const raw of ["2026-12-05", "12/5/2026", "12-05-26", "Dec 5, 2026", "December 5 2026", "5 Dec 2026", "5-Dec-26", "46361", "2026-12-05T09:30:00Z"]) {
      expect([raw, read("client_since", raw)]).toEqual([raw, { ok: true, value: "2026-12-05" }]);
    }
    expect(read("properties.renewal", "1/2/2027")).toEqual({ ok: true, value: "2027-01-02" });
    for (const raw of ["2026-02-30", "13/5/2026", "next Tuesday", "2026"]) {
      expect([raw, read("client_since", raw)]).toEqual([raw, { ok: false, message: "Enter a date like 2026-12-05 or 12/5/2026." }]);
    }
  });

  it("reads numbers and money with dollar signs, thousands commas and an accountant's parentheses", () => {
    expect(read("properties.seats", "1,250")).toEqual({ ok: true, value: 1250 });
    expect(read("properties.retainer", "$1,250.50")).toEqual({ ok: true, value: 1250.5 });
    expect(read("properties.retainer", "($1,250.00)")).toEqual({ ok: true, value: -1250 });
    expect(read("properties.retainer", "USD 900")).toEqual({ ok: true, value: 900 });
    expect(read("properties.seats", "a dozen")).toEqual({ ok: false, message: "Enter a number, like 42 or 3.5." });
    expect(read("properties.retainer", "$12.345")).toEqual({ ok: false, message: "Enter an amount to the cent, like 1,250.50." });
  });

  it("reads a choice by its name or key, whatever its case, and never as an archived option", () => {
    expect(read("status", "Former")).toEqual({ ok: true, value: "former" });
    expect(read("status", "former client")).toEqual({ ok: true, value: "former" });
    expect(read("kind", "Company")).toEqual({ ok: true, value: "organization" });
    expect(read("kind", "individual")).toEqual({ ok: true, value: "person" });
    expect(read("properties.tier", " GOLD ")).toEqual({ ok: true, value: "gold" });
    expect(read("properties.tier", "Bronze")).toEqual({ ok: false, message: "Choose Gold or Silver." });
    expect(read("status", "Archived")).toEqual({ ok: false, message: "Choose Lead, Client or Former." });
  });

  it("reads a person at the firm by their name or email", () => {
    expect(read("responsible_id", "dana okafor")).toEqual({ ok: true, value: MEMBERS[0]!.id });
    expect(read("properties.partner", "PRIYA@firm.example")).toEqual({ ok: true, value: MEMBERS[1]!.id });
    expect(read("originating_id", "Lee Chen")).toEqual({ ok: false, message: "No one at the firm is named Lee Chen. Use their name or email as Spector has it." });
    expect(read("originating_id", "Sam Reyes")).toEqual({ ok: false, message: "2 people at the firm are named Sam Reyes. Use their email instead." });
  });
});

describe("mappingProblem", () => {
  it("asks for the column that names each record", () => {
    expect(mappingProblem("client", { Company: null, Email: "email" })).toBe("Choose the column that holds each client's name.");
    expect(mappingProblem("client", { Company: "name" })).toBeNull();
    expect(mappingProblem("person", { Email: "email" })).toBe("Choose the column that holds each person's first name, or their full name.");
    expect(mappingProblem("person", { Name: "full_name", First: "first_name" })).toBe("Import either Full name, or First name and Last name.");
    expect(mappingProblem("person", { Name: "full_name" })).toBeNull();
  });
});

describe("buildRows", () => {
  const file = {
    headers: ["Company", "Tier", "Since", "Notes"],
    rows: [
      { n: 2, cells: ["Acme Supply", "gold", "Dec 5, 2026", "first"] },
      { n: 3, cells: ["Birch Co", "", "", ""] },
      { n: 5, cells: ["Cobalt Labs", "Platinum", "someday", ""] },
    ],
  };

  it("sends each row's read values with its cells, and a row with a cell it can't read as refused, naming the first such column", () => {
    expect(buildRows(file, { Company: "name", Tier: "properties.tier", Since: "client_since", Notes: null }, CLIENT, MEMBERS)).toEqual([
      { n: 2, values: { name: "Acme Supply", "properties.tier": "gold", client_since: "2026-12-05" }, cells: ["Acme Supply", "gold", "Dec 5, 2026", "first"] },
      { n: 3, values: { name: "Birch Co" }, cells: ["Birch Co", "", "", ""] },
      { n: 5, refused: { column: "Tier", detail: "Choose Gold or Silver." }, cells: ["Cobalt Labs", "Platinum", "someday", ""] },
    ]);
  });

  it("splits a full name into first and last", () => {
    const people = {
      headers: ["Name", "Email"],
      rows: [
        { n: 2, cells: ["Lena Marsh", "lena@acme.example"] },
        { n: 3, cells: ["Marsh, Owen", ""] },
        { n: 4, cells: ["Mary Ann Smith", ""] },
        { n: 5, cells: ["Cher", ""] },
      ],
    };
    expect(buildRows(people, { Name: "full_name", Email: "email" }, PERSON, MEMBERS).map((r) => ("values" in r ? r.values : r))).toEqual([
      { first_name: "Lena", last_name: "Marsh", email: "lena@acme.example" },
      { first_name: "Owen", last_name: "Marsh" },
      { first_name: "Mary Ann", last_name: "Smith" },
      { first_name: "Cher" },
    ]);
  });
});
