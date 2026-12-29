import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PASTE_TEXT_MAX, type PasteDraft } from "@spector/core";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * Smart fill (M1, Slice 6): what something pasted is read against (/api/crm/paste), who it's never read for, and saving
 * what the form has no box for (`createClient`, `addPerson`), against a local Postgres with the real migrations and the
 * seeded firm. Answers are recordings, never a paid call. Dana owns the firm; Priya is walled off Ridgeway. What's kept
 * of an answer is proven in packages/brain/src/features/clients/paste.test.ts.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member, requireMember: async () => member }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: member!.userId, role: member!.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
const prompts: string[] = [];
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    clientsFixtureModel: () => {
      const model = actual.clientsFixtureModel();
      const generate = model.generate.bind(model);
      model.generate = (req) => {
        prompts.push(actual.userText(req.user));
        return generate(req);
      };
      return model;
    },
  };
});
const { POST } = await import("@/app/api/crm/paste/route");
const { createClient } = await import("@/app/(paper)/(app)/clients/actions");
const { addPerson } = await import("@/app/(paper)/(app)/clients/connect-actions");

const ORIGIN = "http://localhost:3000";
const { dana, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const SIGNATURE = `Ines Calloway
Director of Operations
o: (206) 555-0150 | m: (206) 555-0163
ines@northlakecold.example

Northlake Cold Storage, Inc.
2210 Harbor Avenue SW
Seattle, WA 98126
www.northlakecold.example`;
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const ask = async (over: Record<string, unknown> = {}, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(new Request(`${ORIGIN}/api/crm/paste`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify({ object: "client", clientId: null, text: SIGNATURE, ...over }) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as PasteDraft & { error?: string } };
};
const read = async (over: Record<string, unknown> = {}) => {
  const { body } = await ask(over);
  if (body.status !== "read") throw new Error(JSON.stringify(body));
  return body.records.map((r) => Object.fromEntries(r.map((f) => [f.property, f.others ? [f.value, ...f.others.map((o) => o.value)] : f.value])));
};
const labels = () => [...prompts.at(-1)!.matchAll(/<field n="\d+" of="[^"]*" label="([^"]*)"/g)].map((m) => m[1]);
const counts = async () => (await server<Record<string, string>>("select (select count(*) from public.clients) as clients, (select count(*) from public.people) as people, (select count(*) from public.property_changes) as changes"))[0]!;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-paste-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  for (const [object, key, label, type] of [["client", "policy_number", "Policy number", "text"], ["client", "handled_by", "Handled by", "person"], ["client", "flat_fee", "Flat fee", "money"], ["client", "old_fax", "Old fax", "text"], ["person", "bar_number", "Bar number", "text"]])
    await server("insert into public.property_definitions (workspace_id, object, key, label, type, options) values ($1, $2, $3, $4, $5, '[]')", [SEED.firmId, object, key, label, type]);
  await server("update public.property_definitions set archived_at = now() where key = 'old_fax'");
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  as("dana");
  prompts.length = 0;
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await server("update public.clients set ai_consent = null");
});

describe("what a signature comes back as", () => {
  it("is the organization, as a client, and nothing is saved", async () => {
    const before = await counts();
    const { status, cache, body } = await ask();
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    if (body.status !== "read") throw new Error(JSON.stringify(body));
    expect(body.records[0]!.find((f) => f.property === "address")).toEqual({ key: "address", property: "address", label: "Address", type: "text", was: null, value: "2210 Harbor Avenue SW, Seattle, WA 98126", words: "2210 Harbor Avenue SW\nSeattle, WA 98126", from: 2 });
    expect(await read()).toEqual([{ kind: "organization", name: "Northlake Cold Storage, Inc.", email: "ines@northlakecold.example", phone: ["(206) 555-0150", "(206) 555-0163"], address: "2210 Harbor Avenue SW, Seattle, WA 98126", domain: "www.northlakecold.example" }]);
    expect(await counts()).toEqual(before);
  });

  it("is the person, as a person: with their company for an import, and without it at a client", async () => {
    const ines = { first_name: "Ines", last_name: "Calloway", email: "ines@northlakecold.example", phone: "(206) 555-0163", title: "Director of Operations" };
    expect(await read({ object: "person" })).toEqual([{ ...ines, company: "Northlake Cold Storage, Inc." }]);
    expect(labels()).toEqual(["First name", "Last name", "Email", "Phone", "Job title", "Company", "Bar number"]);
    expect(await read({ object: "person", clientId: bellhaven })).toEqual([ines]);
    expect(labels()).not.toContain("Company");
  });

  it("is read against facts: never who's responsible, a status, AI use or an amount of money, nor an archived property or one that's a person", async () => {
    await read();
    expect(labels()).toEqual(["Type", "Name", "Email", "Phone", "Address", "Website", "Industry", "Policy number"]);
    // And told who the firm is, so nobody there is added.
    expect(prompts[0]).toMatch(/<firm name="[^"]+">[^<]*Dana Okafor[^<]*<\/firm>/);
  });
});

describe("who may ask", () => {
  it("is someone signed in, from Spector, about a client they can open", async () => {
    expect((await ask({}, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await ask({ object: "matter" })).status).toBe(400);
    expect((await ask({ text: "x".repeat(PASTE_TEXT_MAX + 1) })).status).toBe(400);
    member = null;
    expect((await ask()).status).toBe(401);
    as("priya");
    const walled = await ask({ object: "person", clientId: ridgeway });
    expect(walled).toEqual(await ask({ object: "person", clientId: crypto.randomUUID() }));
    expect(walled.status).toBe(404);
    expect(prompts).toEqual([]);
  });

  it("is told it isn't here when the switch is off, and nothing pasted asks nothing", async () => {
    expect((await ask({ text: "  \n " })).body).toEqual({ status: "empty" });
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    expect((await ask()).status).toBe(404);
    expect(prompts).toEqual([]);
  });

  it("isn't anyone, for a client who declined AI use, by the page it's on or by who the text is about", async () => {
    await server("update public.clients set ai_consent = false, domain = 'bellhaven.example', email = 'office@bellhaven-marine.example' where id = $1", [bellhaven]);
    await server("update public.people set email = 'marcus.hale@personal.example' where client_id = $1 and first_name = 'Marcus'", [bellhaven]);
    const { name } = (await server<{ name: string }>("select name from public.clients where id = $1", [bellhaven]))[0]!;
    expect(await ask({ object: "person", clientId: bellhaven })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    for (const text of [`Regards,\n${name.toUpperCase()}`, "BELLHAVEN MARINE SUPPLY\nPier 4", "ops@mail.bellhaven.example", "see https://www.bellhaven.example/team.", "Office@Bellhaven-Marine.example", "Marcus Hale <marcus.hale@personal.example>"])
      expect(await ask({ text }), text).toMatchObject({ status: 403, body: { error: `This names ${name}, a client who declined AI use, so Spector didn't read it.` } });
    expect(prompts).toEqual([]);
    // A name of one word, without its ending, only as a line of its own.
    await server("insert into public.name_aliases (workspace_id, client_id, alias, created_by) select workspace_id, id, 'Bluewater LLC', $2 from public.clients where id = $1", [bellhaven, dana]);
    for (const text of ["BLUEWATER\nPier 4", "Dana Lee | Bluewater | Seattle", "We act for Bluewater, LLC."]) expect((await ask({ text })).status, text).toBe(403);
    expect(prompts).toEqual([]);
    expect((await ask({ text: "Bluewater views from the office" })).status).toBe(200);
    // Part of its name, or an address that only ends like its own, is someone else.
    for (const text of ["Bellhaven Bakery", "hello@notbellhaven.example"]) expect((await ask({ text })).status, text).toBe(200);
  });

  it("never says that a client behind a wall is in it", async () => {
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    const { name } = (await server<{ name: string }>("select name from public.clients where id = $1", [ridgeway]))[0]!;
    expect((await ask({ text: name })).status).toBe(403);
    as("priya");
    expect(await ask({ text: name })).toEqual(await ask({ text: "Nobody In Particular" }));
  });
});

describe("saving what the form has no box for", () => {
  const input = (over = {}) => ({ id: crypto.randomUUID(), kind: "organization" as const, name: `Northlake Cold Storage ${crypto.randomUUID().slice(0, 8)}`, status: "lead" as const, responsibleId: null, ...over });
  const extras = [{ property: "address", value: "2210 Harbor Avenue SW, Seattle, WA 98126" }, { property: "domain", value: "https://www.northlakecold.example/about" }, { property: "properties.policy_number", value: "NW-2041" }];
  const saved = async (id: string) => (await server<Record<string, unknown>>("select name, address, domain, properties from public.clients where id = $1", [id]))[0];

  it("saves it with a new client, as it would be if it were typed, and once when the form is sent twice", async () => {
    const client = input({ extras });
    expect(await createClient(client)).toEqual({ id: client.id });
    const has = { name: client.name, address: extras[0]!.value, domain: "www.northlakecold.example", properties: { policy_number: "NW-2041" } };
    expect(await saved(client.id)).toEqual(has);
    expect(await createClient(client)).toEqual({ id: client.id });
    expect(await saved(client.id)).toEqual(has);
  });

  it("saves it with a new person at a client", async () => {
    const got = await addPerson({ clientId: bellhaven, firstName: "Ines", lastName: "Calloway", roles: [], extras: [{ property: "properties.bar_number", value: "WSBA 30118" }] });
    if (!got.ok) throw new Error(got.message);
    expect((await server("select first_name, properties, client_id::text as client from public.people where id = $1", [got.id]))[0]).toEqual({ first_name: "Ines", properties: { bar_number: "WSBA 30118" }, client: bellhaven });
  });

  it("makes nobody when one can't be saved, and takes only what a text may fill in, whatever is sent", async () => {
    const before = await counts();
    const refused = async (property: string, value: string | number, says: RegExp) => expect(await createClient(input({ extras: [...extras, { property, value }] }))).toEqual({ error: expect.stringMatching(says) });
    await refused("industry", "x".repeat(81), /^Industry: Keep the industry under 80 characters\.$/);
    for (const property of ["ai_consent", "status", "responsible_id", "name", "properties.handled_by", "properties.flat_fee", "properties.old_fax", "properties.nothing"]) await refused(property, "x", /^A property you filled in was removed/);
    expect(await addPerson({ clientId: bellhaven, firstName: "Ines", roles: [], extras: [{ property: "company", value: "Northlake" }] })).toMatchObject({ ok: false });
    expect(await counts()).toEqual(before);
  });
});
