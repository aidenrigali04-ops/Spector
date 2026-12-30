import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HubspotImportPart, HubspotImportRequest } from "@/server/crm/hubspot-import";

/**
 * HubSpot into Clients, against a local Postgres on disk with the seeded firm (Marrow & Lisle LLP): properties made and
 * restored, contacts joined to the client their company became, nothing Spector has written over, a check that leaves
 * nothing behind, Undo, and what the person bringing them in may not see or change.
 */

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
const ROLES: Record<string, string> = { [dana]: "owner", [sam]: "attorney", [priya]: "paralegal" };
let signedIn: string = dana;
/** Each test reads a HubSpot account of its own, so no id in one is an id in another. */
const account = { id: "0", host: "app.hubspot.com" };

// A few at a time, so the test of what waits needs only a few.
const { atOnce } = vi.hoisted(() => ({ atOnce: vi.fn<(names: number) => number>(() => 4) }));
vi.mock("@spector/core", async (original) => ({ ...(await original<typeof import("@spector/core")>()), hubspotClientsAtOnce: atOnce }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: signedIn, role: ROLES[signedIn], firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
vi.mock("@/lib/member", () => ({
  currentMember: async () => ({ userId: signedIn, firmId: SEED.firmId, firmName: "Marrow & Lisle LLP", name: "", email: "", role: ROLES[signedIn] }),
}));

const { importFromHubspot } = await import("@/server/crm/hubspot-import");
const { alreadyHere } = await import("@/server/crm/hubspot-setup");
const { importHistory } = await import("@/server/crm/imports");
const { undoImport } = await import("../import-actions");
const { POST } = await import("@/app/api/crm/imports/hubspot/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const one = async <T,>(sql: string, params: unknown[] = []) => (await q<{ v: T }>(sql, params))[0]?.v as T;

const part = (p: Partial<HubspotImportPart> & { cells: string[][] }): HubspotImportPart => {
  const { cells, ...rest } = p;
  const from = rest.from ?? "companies";
  return {
    from,
    object: from === "companies" ? "client" : "person",
    headers: ["Company name"],
    mapping: { "Company name": "name" },
    make: [],
    restore: [],
    companies: null,
    rows: cells.map((c, i) => ({ n: i + 2, cells: c })),
    ids: cells.map((_, i) => `${from}-${i}`),
    sources: (rest.headers ?? ["name"]).map((h) => h.toLowerCase().replace(/\W+/g, "_")),
    stages: {},
    ...rest,
  };
};
const bring = async (parts: HubspotImportPart[], extra: Partial<HubspotImportRequest> = {}) => {
  const done = await importFromHubspot({ account, readFrom: new Date().toISOString(), parts, onMatch: "fill", dry: false, ...extra }, { userId: signedIn, firmId: SEED.firmId });
  if (!done.ok) throw new Error(`${done.status} ${done.message}`);
  return done.result.parts;
};
const refused = (parts: HubspotImportPart[], extra: Partial<HubspotImportRequest> = {}) =>
  importFromHubspot({ account, readFrom: new Date().toISOString(), parts, onMatch: "fill", dry: false, ...extra }, { userId: signedIn, firmId: SEED.firmId });
const clientNamed = async (name: string) =>
  (await q<{ id: string; phone: string | null; industry: string | null; status: string; properties: Record<string, unknown> }>(
    "select id, phone, industry, status, properties from public.clients where workspace_id = $1 and name = $2 and deleted_at is null",
    [SEED.firmId, name],
  ))[0];
const counts = () =>
  one<string>(
    `select concat_ws(' ', (select count(*) from public.clients where deleted_at is null), (select count(*) from public.people where deleted_at is null),
       (select count(*) from public.property_definitions where archived_at is null), (select count(*) from public.import_runs), (select count(*) from public.audit_events)) as v`,
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-hubspot-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  signedIn = dana;
  account.id = String(Number(account.id) + 1);
});

describe("companies and their contacts", () => {
  const companies = part({
    headers: ["Company name", "Domain", "Fleet size", "Tier"],
    mapping: { "Company name": "name", Domain: "domain", "Fleet size": null, Tier: null },
    make: [
      { header: "Fleet size", label: "Fleet size", type: "number", options: [] },
      { header: "Tier", label: "Tier", type: "choice", options: ["Gold", "Silver"] },
    ],
    cells: [
      ["Harborview Shipping", "harborview.example", "14", "Gold"],
      ["Bellhaven Marine Supply Inc.", "", "3", ""],
      ["Harborview Shipping Co", "harborview.example", "", ""],
      ["Pier Nine Logistics", "", "", "Silver"],
    ],
  });
  const contacts = part({
    from: "contacts",
    headers: ["First name", "Last name", "Email"],
    mapping: { "First name": "first_name", "Last name": "last_name", Email: "email" },
    cells: [
      ["Lena", "Harbor", "lena@harborview.example"],
      ["Omar", "Bell", "omar@bellhaven.example"],
      ["Ines", "Copy", "ines@harborview.example"],
      ["Theo", "Alone", "theo@alone.example"],
      ["Mia", "Elsewhere", "mia@elsewhere.example"],
    ],
    companies: ["companies-0", "companies-1", "companies-2", null, "not-brought-in"],
  });

  it("are checked by the whole import, which leaves nothing behind", async () => {
    const before = await counts();
    const [c, p] = await bring([companies, contacts], { dry: true });
    expect(c).toMatchObject({ run: null, counts: { created: 2, updated: 1, skipped: 1, refused: 0 }, properties: ["Fleet size", "Tier"] });
    expect(p).toMatchObject({ run: null, counts: { created: 5, updated: 0, skipped: 0, refused: 0 }, joined: 3 });
    expect(await counts()).toBe(before);
  }, 60_000);

  it("come in as clients and people, each at their client, with the properties made", async () => {
    const [c, p] = await bring([companies, contacts]);
    expect(c!.counts).toEqual({ created: 2, updated: 1, skipped: 1, refused: 0 });
    expect(p).toMatchObject({ counts: { created: 5, updated: 0, skipped: 0, refused: 0 }, joined: 3 });
    expect((await clientNamed("Harborview Shipping"))!.properties).toEqual({ fleet_size: 14, tier: "gold" });
    expect((await clientNamed("Bellhaven Marine Supply Inc."))!.properties).toMatchObject({ fleet_size: 3 });
    const at = await q<{ who: string; client: string | null }>(
      "select p.first_name as who, c.name as client from public.people p left join public.clients c on c.id = p.client_id where p.first_name in ('Lena','Omar','Ines','Theo','Mia') and p.email like '%.example' and p.last_name in ('Harbor','Bell','Copy','Alone','Elsewhere') order by 1",
    );
    // Ines's company is a second record of Harborview's: she's at the client the first one became.
    expect(at).toEqual([
      { who: "Ines", client: "Harborview Shipping" },
      { who: "Lena", client: "Harborview Shipping" },
      { who: "Mia", client: null },
      { who: "Omar", client: "Bellhaven Marine Supply Inc." },
      { who: "Theo", client: null },
    ]);
    expect(await q("select label, type, group_name from public.property_definitions where group_name = 'From HubSpot' order by label")).toEqual([
      { label: "Fleet size", type: "number", group_name: "From HubSpot" },
      { label: "Tier", type: "choice", group_name: "From HubSpot" },
    ]);
    expect((await importHistory()).map((r) => r.fileName).sort()).toEqual(["HubSpot companies", "HubSpot contacts"]);
  }, 60_000);

  it("are taken back by Undo, and what was filled in goes back to empty", async () => {
    const runs = await importHistory();
    const run = (name: string) => runs.find((r) => r.fileName === name)!.id;
    expect(await undoImport(run("HubSpot contacts"))).toMatchObject({ ok: true, undone: { deleted: 5, kept: [] } });
    expect(await undoImport(run("HubSpot companies"))).toMatchObject({ ok: true, undone: { deleted: 2, kept: [], reverted: 1 } });
    expect(await clientNamed("Harborview Shipping")).toBeUndefined();
    expect((await clientNamed("Bellhaven Marine Supply Inc."))!.properties).toEqual({});
  }, 60_000);
});

describe("a client Spector already has", () => {
  const row = part({
    headers: ["Company name", "Phone", "Industry"],
    mapping: { "Company name": "name", Phone: "phone", Industry: "industry" },
    cells: [["Ridgeway Holdings LLC", "555-0190", "Real estate"]],
  });
  beforeEach(() => q("update public.clients set phone = '555-0111', industry = null where id = $1", [SEED.clients.ridgeway]));

  it("has what's empty filled in, keeps what someone typed, and the check shows both", async () => {
    const [checked] = await bring([row], { dry: true });
    expect(checked).toMatchObject({
      counts: { updated: 1 },
      differingCount: 1,
      differing: [{ n: 2, record: "Ridgeway Holdings LLC", header: "Phone", spector: "555-0111", hubspot: "555-0190" }],
    });
    await bring([row]);
    expect(await clientNamed("Ridgeway Holdings LLC")).toMatchObject({ phone: "555-0111", industry: "Real estate" });
  }, 60_000);

  it("is left alone, or takes HubSpot's values, when that's what they choose", async () => {
    const [left] = await bring([row], { onMatch: "skip" });
    expect(left).toMatchObject({ counts: { skipped: 1 }, notes: [{ n: 2, reason: "duplicate", record_name: "Ridgeway Holdings LLC" }] });
    expect(await clientNamed("Ridgeway Holdings LLC")).toMatchObject({ phone: "555-0111", industry: null });
    await bring([row], { onMatch: "update" });
    expect(await clientNamed("Ridgeway Holdings LLC")).toMatchObject({ phone: "555-0190", industry: "Real estate" });
  }, 60_000);

  it("is still one client when a third HubSpot record repeats only the second", async () => {
    await q("update public.clients set email = 'desk@ridgeway.example' where id = $1", [SEED.clients.ridgeway]);
    // The last shares nothing with Spector's Ridgeway, only a phone with the record that is Ridgeway by its email.
    const chain = part({
      headers: ["Company name", "Email", "Phone"],
      mapping: { "Company name": "name", Email: "email", Phone: "phone" },
      cells: [
        ["RH Group", "desk@ridgeway.example", "555-0193"],
        ["RH Holdings", "", "555-0193"],
      ],
    });
    const [done] = await bring([chain]);
    expect(done!.counts).toEqual({ created: 0, updated: 0, skipped: 2, refused: 0 });
    expect(await clientNamed("RH Holdings")).toBeUndefined();
    expect(await clientNamed("Ridgeway Holdings LLC")).toMatchObject({ phone: "555-0111" });
  }, 60_000);

  it("isn't written over by a second HubSpot record of the same client", async () => {
    await q("update public.clients set email = 'desk@ridgeway.example' where id = $1", [SEED.clients.ridgeway]);
    // Neither repeats the other, and both are Ridgeway: one by its name, one by its email.
    const two = part({
      headers: ["Company name", "Email", "Phone"],
      mapping: { "Company name": "name", Email: "email", Phone: "phone" },
      cells: [
        ["Ridgeway Holdings LLC", "", "555-0191"],
        ["RH Group", "desk@ridgeway.example", "555-0192"],
      ],
    });
    const [done] = await bring([two]);
    expect(done!.notes.map((n) => [n.n, n.outcome, n.reason])).toEqual([
      [2, "skipped", "unchanged"],
      [3, "skipped", "duplicate_in_file"],
    ]);
    expect(await clientNamed("Ridgeway Holdings LLC")).toMatchObject({ phone: "555-0111" });
  }, 60_000);
});

describe("the firm's properties", () => {
  const vessel = (p: Partial<HubspotImportPart> & { cells?: string[][] }) =>
    part({ headers: ["Company name", "Vessel"], mapping: { "Company name": "name", Vessel: null }, cells: [["Quayside Freight", "Anna"]], ...p });

  it("has an archived one back rather than a second of the same name", async () => {
    await q("insert into public.property_definitions (workspace_id, object, key, label, type, archived_at) values ($1, 'client', 'vessel', 'Vessel', 'text', now())", [SEED.firmId]);
    const [done] = await bring([vessel({ mapping: { "Company name": "name", Vessel: "properties.vessel" }, restore: ["vessel"] })]);
    expect(done!.properties).toEqual(["Vessel"]);
    expect((await clientNamed("Quayside Freight"))!.properties).toEqual({ vessel: "Anna" });
  }, 60_000);

  it("aren't added by an attorney, who can still bring clients in to the ones there are", async () => {
    signedIn = sam;
    const make = vessel({ make: [{ header: "Vessel", label: "Ship", type: "text", options: [] }], cells: [["Sam's Freight", "Anna"]] });
    const nothing = async (p: HubspotImportPart) => {
      const before = await counts();
      expect(await refused([p])).toMatchObject({ ok: false, message: expect.stringMatching(/Only the firm's owners and admins add properties/) });
      expect(await counts()).toBe(before);
    };
    await nothing(make);
    await q("update public.property_definitions set archived_at = now() where key = 'vessel'");
    await nothing(vessel({ mapping: { "Company name": "name", Vessel: "properties.vessel" }, restore: ["vessel"] }));
    await q("update public.property_definitions set archived_at = null where key = 'vessel'");
    const [done] = await bring([vessel({ mapping: { "Company name": "name", Vessel: "properties.vessel" }, cells: [["Sam's Freight", "Anna"]] })]);
    expect(done!.counts.created).toBe(1);
  }, 60_000);

  it("stop the whole import when one can't be made", async () => {
    const before = await counts();
    expect(await refused([vessel({ make: [{ header: "Vessel", label: "vessel", type: "number", options: [] }], cells: [["Never Made", "4"]] })])).toMatchObject({ ok: false, status: 400 });
    expect(await counts()).toBe(before);
  }, 60_000);
});

describe("what the person may not see or do", () => {
  it("a walled client is never named, matched or joined", async () => {
    const falcon = await one<string>("insert into public.clients (workspace_id, kind, name, domain, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'falcon.example', 'client', $2) returning id as v", [SEED.firmId, dana]);
    await q("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Falcon acquisition', 'walled', $3, $3)", [SEED.firmId, falcon, dana]);
    signedIn = sam;
    const companies = part({ headers: ["Company name", "Domain"], mapping: { "Company name": "name", Domain: "domain" }, cells: [["Falcon Aero", "falcon.example"]] });
    const contacts = part({ from: "contacts", headers: ["First name"], mapping: { "First name": "first_name" }, cells: [["Wren"]], companies: ["companies-0"] });
    const checked = await bring([companies, contacts], { dry: true });
    expect(JSON.stringify(checked)).not.toMatch(/Falcon Aerospace|acquisition/);
    expect(checked[0]!.counts).toEqual({ created: 1, updated: 0, skipped: 0, refused: 0 });
    await bring([companies, contacts]);
    expect(await one("select c.name as v from public.people p join public.clients c on c.id = p.client_id where p.first_name = 'Wren'")).toBe("Falcon Aero");
  }, 60_000);

  it("a client they may only look at isn't changed, and no one is added to it", async () => {
    const id = await one<string>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Marlowe Freight', 'client', $2) returning id as v", [SEED.firmId, dana]);
    await q("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Marlowe lease', 'team', $3, $3)", [SEED.firmId, id, dana]);
    await q("insert into public.access_grants (workspace_id, grantee_id, client_id, level, granted_by) values ($1, $2, $3, 'viewer', $4)", [SEED.firmId, sam, id, dana]);
    signedIn = sam;
    const [c, p] = await bring([
      part({ headers: ["Company name", "Phone"], mapping: { "Company name": "name", Phone: "phone" }, cells: [["Marlowe Freight", "555-0177"]] }),
      part({ from: "contacts", headers: ["First name"], mapping: { "First name": "first_name" }, cells: [["Juno"]], companies: ["companies-0"] }),
    ]);
    expect([c!.counts.refused, p!.counts.refused]).toEqual([1, 1]);
    expect((await clientNamed("Marlowe Freight"))!.phone).toBeNull();
    expect(await one("select count(*)::int as v from public.people where first_name = 'Juno'")).toBe(0);
  }, 60_000);

  it("a paralegal brings nothing in", async () => {
    signedIn = priya;
    expect(await refused([part({ cells: [["Anything"]] })])).toMatchObject({ ok: false, status: 403 });
  }, 60_000);
});

it("says when a new name is on the other side of a matter, in the check", async () => {
  await q("insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Calder Stevedoring', $3)", [SEED.firmId, SEED.matters.contractDispute, dana]);
  const [done] = await bring([part({ cells: [["Someone Else"], ["CALDER  stevedoring"]] })], { dry: true });
  expect(done!.adverse).toEqual([{ n: 3, matter: await one("select name as v from public.matters where id = $1", [SEED.matters.contractDispute]) }]);
}, 60_000);

it("fills in someone saved with stray spaces, and calls only a real difference one", async () => {
  await q("insert into public.people (workspace_id, first_name, last_name, email, phone, title, company, created_by) values ($1, 'Tess', 'Alder', 'tess@alder.example', '555-0144 ', ' Owner', '  ', $2)", [SEED.firmId, dana]);
  const contact = part({
    from: "contacts",
    headers: ["First name", "Last name", "Email", "Phone", "Title", "Company"],
    mapping: { "First name": "first_name", "Last name": "last_name", Email: "email", Phone: "phone", Title: "title", Company: "company" },
    cells: [["Tess", "Alder", "tess@alder.example", "555-0144", "Partner", "Alder Mills"]],
    companies: [null],
  });
  const [checked] = await bring([contact], { dry: true });
  expect(checked).toMatchObject({ counts: { updated: 1 }, differingCount: 1, differing: [{ spector: "Owner", hubspot: "Partner" }] });
  await bring([contact]);
  expect(await q("select email, phone, title, company from public.people where first_name = 'Tess'")).toEqual([
    { email: "tess@alder.example", phone: "555-0144", title: "Owner", company: "Alder Mills" },
  ]);
}, 60_000);

it("brings contacts in as clients, for a firm whose clients are individuals", async () => {
  const [done] = await bring([
    part({ from: "contacts", object: "client", headers: ["Full name", "Client type", "Email"], mapping: { "Full name": "name", "Client type": "kind", Email: "email" }, cells: [["Lena Marsh", "Person", "lena@marsh.example"]] }),
  ]);
  expect(done!.counts.created).toBe(1);
  expect(await one("select kind::text as v from public.clients where name = 'Lena Marsh'")).toBe("person");
}, 60_000);

describe("the route", () => {
  const post = () =>
    POST(
      new NextRequest("http://localhost/api/crm/imports/hubspot", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost" },
        body: JSON.stringify({ account, readFrom: new Date().toISOString(), parts: [part({ cells: [["Route Freight"]] })], onMatch: "fill", dry: true }),
      }),
    );
  it("is closed until HubSpot is turned on", async () => {
    vi.stubEnv("SPECTOR_INTEGRATIONS", "");
    expect((await post()).status).toBe(404);
    vi.stubEnv("SPECTOR_INTEGRATIONS", "hubspot");
    vi.stubEnv("WORKOS_API_KEY", "sk_test");
    const open = await post();
    vi.unstubAllEnvs();
    expect([open.status, (await open.json()).result.parts[0].counts.created]).toEqual([200, 1]);
  }, 60_000);

  it("refuses parts that don't hold together", async () => {
    const people = part({ from: "contacts", headers: ["First name"], mapping: { "First name": "first_name" }, cells: [["Wren"]] });
    expect(await refused([people, part({ cells: [["A"]] })])).toMatchObject({ ok: false, status: 400 });
    expect(await refused([{ ...part({ cells: [["A"]] }), ids: [] }])).toMatchObject({ ok: false, status: 400 });
    expect(await refused([{ ...part({ cells: [["A"], ["B"]] }), ids: ["7", "7"] }])).toMatchObject({ ok: false, status: 400 });
    expect(await refused([part({ cells: [["A"]] })], { account: { id: "1", host: "hubspot.example" } })).toMatchObject({ ok: false, status: 400 });
    expect(await refused([{ ...part({ cells: [["A"]] }), object: "person" }])).toMatchObject({ ok: false, status: 400 });
    expect(await refused([{ ...part({ cells: [["A"]] }), sources: [] }])).toMatchObject({ ok: false, status: 400 });
    expect(await refused([part({ cells: [["A"]] })], { readFrom: "yesterday" })).toMatchObject({ ok: false, status: 400 });
  });
});

it("keeps colleagues on one office line, and people of one name, apart", async () => {
  await q("insert into public.people (workspace_id, first_name, last_name, phone, created_by) values ($1, 'Cy', 'Linden', '617-555-0142', $2)", [SEED.firmId, dana]);
  const contacts = part({
    from: "contacts",
    headers: ["First name", "Last name", "Email", "Phone", "Job title"],
    mapping: { "First name": "first_name", "Last name": "last_name", Email: "email", Phone: "phone", "Job title": "title" },
    cells: [
      ["Di", "Linden-Office", "di@linden.example", "(617) 555-0142", "Paralegal"],
      ["Bo", "Linden-Office", "bo@linden.example", "(617) 555-0142", "Clerk"],
      ["Jo", "Linden-Name", "jo@one.example", "", ""],
      ["Jo", "Linden-Name", "jo@two.example", "", ""],
    ],
  });
  const [done] = await bring([contacts]);
  expect(done).toMatchObject({ counts: { created: 4, updated: 0, skipped: 0, refused: 0 }, namesakes: 0 });
  expect(await q("select email, title from public.people where first_name = 'Cy' and last_name = 'Linden'")).toEqual([{ email: null, title: null }]);
}, 60_000);

it("brings in two people who work at one place, and says two companies with one website are one", async () => {
  await q("insert into public.clients (workspace_id, kind, name, domain, email, status, created_by) values ($1, 'person', 'Ina Quill', 'quill.example', 'ina@home.example', 'client', $2)", [SEED.firmId, dana]);
  const headers = ["Full name", "Client type", "Email", "Website URL"];
  const mapping = { "Full name": "name", "Client type": "kind", Email: "email", "Website URL": "domain" };
  const people = part({
    from: "contacts",
    object: "client",
    headers,
    mapping,
    cells: [
      ["Bram Quill-Office", "Person", "bram@home.example", "quill.example"],
      ["Maud Quill-Office", "Person", "maud@home.example", "quill.example"],
    ],
  });
  const companies = part({
    headers: ["Name", "Email", "Website URL"],
    mapping: { Name: "name", Email: "email", "Website URL": "domain" },
    cells: [
      ["Quill Paper", "paper@quill.example", "quill.example"],
      ["Quill Ink", "ink@quill.example", "quill.example"],
    ],
  });
  for (const dry of [true, false]) {
    const [done] = await bring([people], { dry });
    expect(done).toMatchObject({ counts: { created: 2, updated: 0, skipped: 0, refused: 0 }, namesakes: 0 });
  }
  const [once] = await bring([companies], { dry: true });
  // It's the website they share, so nobody is told it's the name.
  expect(once).toMatchObject({ counts: { created: 1, skipped: 1 }, namesakes: 0 });
  expect(once!.notes.map((n) => [n.reason, n.namesake])).toEqual([["duplicate_in_file", false]]);
}, 60_000);

it("never fills in a client who is a person from someone else of that name, and says so", async () => {
  await q("insert into public.clients (workspace_id, kind, name, email, status, created_by) values ($1, 'person', 'Noa Birch', 'noa@home.example', 'client', $2)", [SEED.firmId, dana]);
  const contacts = part({
    from: "contacts",
    object: "client",
    headers: ["Full name", "Client type", "Email", "Phone"],
    mapping: { "Full name": "name", "Client type": "kind", Email: "email", Phone: "phone" },
    cells: [
      ["Noa Birch", "Person", "noa@work.example", "555-0144"],
      ["Wes Birch", "Person", "wes@one.example", ""],
      ["Wes Birch", "Person", "wes@two.example", ""],
    ],
  });
  for (const onMatch of ["fill", "update"] as const) {
    const [checked] = await bring([contacts], { dry: true, onMatch });
    expect(checked).toMatchObject({ counts: { created: 1, updated: 0, skipped: 2, refused: 0 }, namesakes: 2 });
    expect(checked!.notes.map((n) => [n.n, n.reason, n.namesake])).toEqual([
      [2, "ambiguous", true],
      [4, "duplicate_in_file", true],
    ]);
  }
  await bring([contacts]);
  expect((await clientNamed("Noa Birch"))!.phone).toBeNull();
}, 60_000);

it("brings in new clients some at a time, each with their people, and makes a property once", async () => {
  const names = ["Alder", "Beech", "Cedar", "Dogwood", "Elm", "Fir"].map((n) => `${n} Joinery`);
  await q("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Zelkova Joinery', 'client', $2)", [SEED.firmId, dana]);
  const companies = part({
    headers: ["Company name", "Timber"],
    mapping: { "Company name": "name", Timber: null },
    make: [{ header: "Timber", label: "Timber", type: "text", options: [] }],
    // One the firm has already doesn't take a place.
    cells: [...names, "Zelkova Joinery"].map((n) => [n, n.split(" ")[0]!]),
  });
  const contacts = part({
    from: "contacts",
    headers: ["First name", "Email"],
    mapping: { "First name": "first_name", Email: "email" },
    cells: [["Timber-A", "a@joinery.example"], ["Timber-F", "f@joinery.example"], ["Timber-Z", "z@joinery.example"]],
    companies: ["companies-0", "companies-5", "companies-6"],
  });
  const first = await bring([companies, contacts], { dry: true });
  expect(first.map((p) => [p.counts.created, p.counts.updated, p.waiting])).toEqual([
    [4, 1, [6, 7]],
    [2, 0, [3]],
  ]);
  // By everyone a conflict search reads, deleted ones too.
  const held = (t: string) => one<number>(`select count(*)::int as v from public.${t} where workspace_id = '${SEED.firmId}'`);
  expect(atOnce).toHaveBeenLastCalledWith((await held("clients")) + (await held("people")) + (await held("matter_parties")) + (await held("name_aliases")));
  const only = (p: HubspotImportPart, waiting: number[], wait: boolean): HubspotImportPart => {
    const at = p.rows.flatMap((r, i) => (waiting.includes(r.n) === wait ? [i] : []));
    return { ...p, rows: at.map((i) => p.rows[i]!), ids: at.map((i) => p.ids[i]!), companies: p.companies && at.map((i) => p.companies![i]!) };
  };
  const [w1, w2] = first.map((p) => p.waiting);
  const now = await bring([only(companies, w1!, false), only(contacts, w2!, false)]);
  expect(now.map((p) => [p.counts.created, p.waiting])).toEqual([[4, []], [2, []]]);
  const then = await bring([only(companies, w1!, true), only(contacts, w2!, true)]);
  expect(then.map((p) => [p.counts.created, p.joined, p.properties])).toEqual([[2, 0, []], [1, 1, []]]);
  expect(await one("select count(*)::int as v from public.property_definitions where label = 'Timber'")).toBe(1);
  expect((await clientNamed("Fir Joinery"))!.properties).toEqual({ timber: "Fir" });
  expect(await one("select c.name as v from public.people p join public.clients c on c.id = p.client_id where p.first_name = 'Timber-F'")).toBe("Fir Joinery");
}, 60_000);

describe("a go that follows one they checked", () => {
  const companies = (...names: string[]) => part({ cells: names.map((n) => [n]), ids: names.map((n) => n.toLowerCase().replace(/\W+/g, "-")) });
  const go = async (parts: HubspotImportPart[]) => {
    const done = await refused(parts, { onward: true });
    if (!done.ok) throw new Error(done.message);
    return done.result;
  };

  it("is saved, and says which wait", async () => {
    const names = ["Larch", "Maple", "Oak", "Pine", "Rowan"].map((n) => `${n} Rigging`);
    const result = await go([companies(...names)]);
    expect([result.saved, result.parts[0]!.counts.created, result.parts[0]!.waiting]).toEqual([true, 4, [6]]);
    expect(result.parts[0]!.run).not.toBeNull();
    expect([await clientNamed("Pine Rigging"), await clientNamed("Rowan Rigging")].map(Boolean)).toEqual([true, false]);
  }, 60_000);

  it("isn't saved when a name is on the other side of a matter: it comes back as a check, to ask", async () => {
    await q("insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Sallow Stevedoring', $3)", [SEED.firmId, SEED.matters.contractDispute, dana]);
    const [clear, asked] = [companies("Teak Stevedoring"), companies("Teak Stevedoring", "Sallow Stevedoring")];
    const before = await counts();
    const result = await go([asked]);
    expect(result).toMatchObject({ saved: false, parts: [{ run: null, counts: { created: 2 }, adverse: [{ n: 3 }] }] });
    expect(await counts()).toBe(before);
    // Once they've said, it's a go they've checked.
    const [said] = await bring([asked]);
    expect([said!.counts.created, said!.adverse]).toEqual([2, []]);
    // Somebody Spector has already isn't asked about again.
    expect(await go([asked])).toMatchObject({ saved: true });
    expect(await go([clear])).toMatchObject({ saved: true });
  }, 60_000);

  it("is refused once they may no longer import, and what came in before it stays", async () => {
    signedIn = sam;
    expect((await go([companies("Umber Rigging")])).saved).toBe(true);
    await q("update public.workspace_members set role = 'paralegal' where user_id = $1", [sam]);
    try {
      const before = await counts();
      expect(await refused([companies("Vetch Rigging")], { onward: true })).toMatchObject({ ok: false, status: 403 });
      expect(await counts()).toBe(before);
      expect([await clientNamed("Umber Rigging"), await clientNamed("Vetch Rigging")].map(Boolean)).toEqual([true, false]);
    } finally {
      await q("update public.workspace_members set role = 'attorney' where user_id = $1", [sam]);
    }
  }, 60_000);

  it("brings nobody in twice, from two tabs or by two members at once", async () => {
    const contacts = part({ from: "contacts", headers: ["First name", "Email"], mapping: { "First name": "first_name", Email: "email" }, cells: [["Willa", "willa@rigging.example"]], companies: ["willow-rigging"] });
    const parts = [companies("Willow Rigging", "Yew Rigging"), contacts];
    const as = (userId: string) => importFromHubspot({ account, readFrom: new Date().toISOString(), parts, onMatch: "fill", dry: false, onward: true }, { userId, firmId: SEED.firmId });
    const all = await Promise.all([as(dana), as(dana), as(sam)]);
    // Each is saved, or is told that someone is bringing these in just now.
    expect(all.reduce((n, done) => n + (done.ok ? done.result.parts[0]!.counts.created : 0), 0)).toBe(2);
    const n = (sql: string) => one<number>(`select count(*)::int as v from ${sql} and deleted_at is null`);
    expect([await n("public.clients where name in ('Willow Rigging', 'Yew Rigging')"), await n("public.people where email = 'willa@rigging.example'")]).toEqual([2, 1]);
  }, 60_000);

  it("is counted where they left off, without those they can't open or that were deleted", async () => {
    await go([companies("Aspen Rail", "Bamboo Rail", "Clover Rail"), part({ from: "contacts", headers: ["First name", "Email"], mapping: { "First name": "first_name", Email: "email" }, cells: [["Aspa", "aspa@rail.example"]], companies: ["aspen-rail"] })]);
    const here = (userId: string) => db!.asMember(userId, (x) => alreadyHere(x, SEED.firmId, account));
    expect(await here(sam)).toEqual({ companies: 3, contacts: 1 });
    await q("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Clover inquiry', 'walled', $3, $3)", [SEED.firmId, (await clientNamed("Clover Rail"))!.id, dana]);
    await q("update public.clients set deleted_at = now() where name = 'Bamboo Rail'");
    expect([await here(dana), await here(sam)]).toEqual([{ companies: 2, contacts: 1 }, { companies: 1, contacts: 1 }]);
    expect(await db!.asMember(dana, (x) => alreadyHere(x, SEED.firmId, null))).toEqual({ companies: 0, contacts: 0 });
  }, 60_000);

  // Looked up one by one, 200 took 38 seconds among 600 clients, and longer than the database allows among thousands.
  it("knows which it has among a thousand clients without looking through them for each", async () => {
    await q("insert into public.clients (workspace_id, kind, name, status, email, created_by) select $1, 'organization', 'Quarry ' || i || ' Stone', 'client', 'q' || i || '@quarry.example', $2 from generate_series(1, 1000) i", [SEED.firmId, dana]);
    const names = Array.from({ length: 300 }, (_, i) => `Quarry ${i + 1} Stone`);
    const started = performance.now();
    const [done] = await bring([companies(...names)], { dry: true });
    expect(done!.counts).toMatchObject({ created: 0, refused: 0 });
    expect(performance.now() - started).toBeLessThan(15_000);
  }, 120_000);

  it("finds the client of a contact whose company came in an earlier go", async () => {
    await go([companies("Ulmus Freight")]);
    const contacts = part({ from: "contacts", headers: ["First name", "Email"], mapping: { "First name": "first_name", Email: "email" }, cells: [["Ulma", "ulma@freight.example"]], companies: ["ulmus-freight"] });
    expect((await go([contacts])).parts[0]).toMatchObject({ counts: { created: 1 }, joined: 1, waiting: [] });
  }, 60_000);
});

describe("a record that came in before", () => {
  const linksOf = (object: "client" | "person", id: string) =>
    q<{ kind: string; outside_id: string; made: boolean }>(`select kind, outside_id, made from public.integration_links where ${object}_id = $1 and account = $2 order by kind, outside_id`, [id, account.id]);
  const company = (...cells: string[]) => part({ headers: ["Company name", "Phone"], mapping: { "Company name": "name", Phone: "phone" }, ids: ["71"], cells: [cells] });
  const contact = (...cells: string[]) =>
    part({ from: "contacts", headers: ["First name", "Last name", "Email"], mapping: { "First name": "first_name", "Last name": "last_name", Email: "email" }, ids: ["501"], companies: ["71"], cells: [cells] });

  it("is known by its id, whatever it's called now on either side", async () => {
    await bring([company("Osprey Rail", ""), contact("Ada", "Osprey", "ada@osprey.example")]);
    const [client, person] = [(await clientNamed("Osprey Rail"))!.id, await one<string>("select id as v from public.people where email = 'ada@osprey.example'")];
    expect([await linksOf("client", client), await linksOf("person", person)]).toEqual([[{ kind: "company", outside_id: "71", made: true }], [{ kind: "contact", outside_id: "501", made: true }]]);

    // Renamed here, and there; and she has married and changed her address.
    await q("update public.clients set name = 'Osprey Transit' where id = $1", [client]);
    const again = [company("Osprey Group", "555-0133"), contact("Ada", "Finch", "ada@finch.example")];
    const checked = await bring(again, { dry: true });
    expect(checked.map((p) => p.counts)).toEqual([{ created: 0, updated: 1, skipped: 0, refused: 0 }, { created: 0, updated: 0, skipped: 1, refused: 0 }]);
    expect(checked[0]!.differing).toEqual([{ n: 2, record: "Osprey Transit", header: "Name", spector: "Osprey Transit", hubspot: "Osprey Group" }]);
    expect(checked[1]!.differing.map((d) => [d.header, d.spector, d.hubspot])).toEqual([["Name", "Ada Osprey", "Ada Finch"], ["Email", "ada@osprey.example", "ada@finch.example"]]);
    await bring(again);
    expect(await clientNamed("Osprey Transit")).toMatchObject({ id: client, phone: "555-0133" });
    expect(await clientNamed("Osprey Group")).toBeUndefined();
    expect(await one("select count(*)::int as v from public.people where client_id = $1", [client])).toBe(1);
    expect(await linksOf("client", client)).toHaveLength(1);
  }, 60_000);

  it("is there twice when HubSpot has them twice, the one it was made from first", async () => {
    const twice = part({ headers: ["Company name", "Domain"], mapping: { "Company name": "name", Domain: "domain" }, ids: ["82", "81"], cells: [["Avocet Rail", "avocet.example"], ["Avocet Rail Co", "avocet.example"]] });
    expect((await bring([twice]))[0]!.counts).toMatchObject({ created: 1, skipped: 1 });
    expect(await linksOf("client", (await clientNamed("Avocet Rail"))!.id)).toEqual([{ kind: "company", outside_id: "81", made: false }, { kind: "company", outside_id: "82", made: true }]);
    expect((await bring([twice]))[0]!.counts).toMatchObject({ created: 0, skipped: 2 });
  }, 60_000);

  it("isn't taken for another account's of the same id", async () => {
    await bring([company("Merlin Rail", "")]);
    account.id = String(Number(account.id) + 1);
    expect((await bring([company("Kestrel Rail", "")]))[0]!.counts).toMatchObject({ created: 1 });
  }, 60_000);

  it("says a client Spector had is theirs too, and brings contacts to it later", async () => {
    await bring([company("Bellhaven Marine Supply Inc.", "")]);
    expect(await linksOf("client", SEED.clients.bellhaven)).toEqual([{ kind: "company", outside_id: "71", made: false }]);
    // No companies this time.
    const [late] = await bring([contact("Late", "Comer", "late@bellhaven.example")]);
    expect(late!.joined).toBe(1);
    expect(await one("select client_id as v from public.people where email = 'late@bellhaven.example'")).toBe(SEED.clients.bellhaven);
  }, 60_000);

  it("is brought in again after Undo, under the same name, and is the new one from then on", async () => {
    await bring([company("Plover Rail", "")]);
    const first = (await clientNamed("Plover Rail"))!.id;
    await undoImport((await importHistory())[0]!.id);
    expect((await bring([company("Plover Rail", "")]))[0]!.counts).toMatchObject({ created: 1, refused: 0 });
    const second = await one("select id as v from public.clients where name = 'Plover Rail' and deleted_at is null");
    expect(second).not.toBe(first);
    expect((await bring([company("Plover Group", "555-0101")]))[0]!.counts).toMatchObject({ created: 0, updated: 1 });
    expect(await one("select phone as v from public.clients where id = $1", [second])).toBe("555-0101");
  }, 60_000);

  it("behind a wall is brought in as if it had never been, and nothing says why", async () => {
    await bring([company("Heron Defence", "")]);
    const walled = (await clientNamed("Heron Defence"))!.id;
    await q("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Heron inquiry', 'walled', $3, $3)", [SEED.firmId, walled, dana]);
    signedIn = sam;
    const checked = await bring([company("Heron Holdings", "")], { dry: true });
    expect(checked[0]).toMatchObject({ counts: { created: 1, updated: 0, skipped: 0, refused: 0 }, notes: [], differing: [] });
    expect(JSON.stringify(checked)).not.toMatch(/Heron Defence|inquiry/);
    await bring([company("Heron Holdings", "")]);
    const his = (await clientNamed("Heron Holdings"))!.id;
    // His is linked like any other, so he finds it again.
    expect(await linksOf("client", his)).toEqual([{ kind: "company", outside_id: "71", made: true }]);
    expect((await bring([company("Heron Partners", "")]))[0]!.counts).toMatchObject({ created: 0, skipped: 1 });
    const seen = await db!.asMember(sam, async (x) => (await x.query("select client_id from public.integration_links where account = $1", [account.id])).rows);
    expect(seen).toEqual([{ client_id: his }]);
  }, 60_000);

  it("isn't written on a client they may only look at", async () => {
    const id = await one<string>("insert into public.clients (workspace_id, kind, name, phone, status, created_by) values ($1, 'organization', 'Tern Ferries', '555-0100', 'client', $2) returning id as v", [SEED.firmId, dana]);
    await q("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Tern lease', 'team', $3, $3)", [SEED.firmId, id, dana]);
    await q("insert into public.access_grants (workspace_id, grantee_id, client_id, level, granted_by) values ($1, $2, $3, 'viewer', $4)", [SEED.firmId, sam, id, dana]);
    signedIn = sam;
    // Nothing to fill in, so nothing is refused: the link alone would have been.
    const [done] = await bring([{ ...company("Tern Ferries", "555-0100"), ids: ["71", "72"], rows: [{ n: 2, cells: ["Tern Ferries", "555-0100"] }, { n: 3, cells: ["Skua Ferries", ""] }] }]);
    expect(done!.counts).toEqual({ created: 1, updated: 0, skipped: 1, refused: 0 });
    expect(await linksOf("client", id)).toEqual([]);
    expect(await linksOf("client", (await clientNamed("Skua Ferries"))!.id)).toHaveLength(1);
  }, 60_000);

  it("can be both the client and the person", async () => {
    const as = (object: "client" | "person") =>
      object === "client"
        ? part({ from: "contacts", object, headers: ["Full name", "Type"], mapping: { "Full name": "name", Type: "kind" }, ids: ["501"], cells: [["Ivo Dunlin", "Person"]] })
        : part({ from: "contacts", headers: ["First name", "Last name"], mapping: { "First name": "first_name", "Last name": "last_name" }, ids: ["501"], cells: [["Ivo", "Dunlin"]] });
    expect((await bring([as("person")]))[0]!.counts).toMatchObject({ created: 1 });
    expect((await bring([as("client")]))[0]!.counts).toMatchObject({ created: 1 });
    expect((await bring([as("client")]))[0]!.counts).toMatchObject({ created: 0, skipped: 1 });
  }, 60_000);

  it("comes in without a link when HubSpot won't say whose it is", async () => {
    const [done] = await bring([company("Dunlin Rail", "")], { account: null });
    expect(done!.counts).toMatchObject({ created: 1 });
    expect(await one("select count(*)::int as v from public.integration_links where client_id = $1", [(await clientNamed("Dunlin Rail"))!.id])).toBe(0);
  }, 60_000);
});
