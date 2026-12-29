import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CLEANUP_MAX, type Cleanup, type CleanupItem } from "@spector/core";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_LIMIT_COPY } from "../ai/run";

/**
 * Cleanup (M1, Slice 6): which of the firm's records are read for it, as whom, and what comes back (/api/crm/cleanup),
 * with a local Postgres, the real migrations and the seeded firm. Answers are recordings, never a paid call. Which names
 * look alike is proven in core's cleanup.test.ts, and what's kept of an answer in brain's.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member, requireMember: async () => member }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: member!.userId, role: member!.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
const limit = vi.hoisted(() => ({ refused: null as { status: number } | null }));
vi.mock("@/lib/chat-server", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/chat-server")>();
  return { ...actual, turnRefusal: async (...args: Parameters<typeof actual.turnRefusal>) => limit.refused ?? actual.turnRefusal(...args) };
});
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
const { POST } = await import("@/app/api/crm/cleanup/route");
const { dismissDuplicate } = await import("@/app/(paper)/(app)/clients/merge-actions");
const { dismissIssue } = await import("@/app/(paper)/(app)/clients/data-quality-actions");
const { saveProperty } = await import("@/app/(paper)/(app)/clients/property-actions");

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;
const { bellhaven } = SEED.clients;
const NAME = "Bellhaven Marine Supply Inc.";
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const client = async (name: string, more: { domain?: string; status?: string; at?: string } = {}) =>
  (await server<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, domain, created_by, created_at) values ($1, 'organization', $2, $3, $4, $5, $6) returning id", [SEED.firmId, name, more.status ?? "client", more.domain ?? null, dana, more.at ?? "2026-12-01"]))[0]!.id;
const person = async (first: string, last: string, more: { client?: string; title?: string; company?: string; email?: string; roles?: string; at?: string } = {}) =>
  (await server<{ id: string }>(
    "insert into public.people (workspace_id, first_name, last_name, client_id, title, company, email, client_roles, created_by, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id",
    [SEED.firmId, first, last, more.client ?? null, more.title ?? null, more.company ?? null, more.email ?? null, more.roles ?? "{primary_contact}", dana, more.at ?? "2026-12-01"],
  ))[0]!.id;

const look = async (looked: string[] = [], { headers = { origin: ORIGIN }, signal, body }: { headers?: Record<string, string>; signal?: AbortSignal; body?: unknown } = {}) => {
  const res = await POST(new Request(`${ORIGIN}/api/crm/cleanup`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body ?? { looked }), ...(signal ? { signal } : {}) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Cleanup & { error?: string } };
};
const found = async (looked: string[] = []) => {
  const { status, body } = await look(looked);
  if (status !== 200) throw new Error(JSON.stringify(body));
  return body.items;
};
const said = (item: CleanupItem) => (item.kind === "duplicate" ? [item.a.name, item.b.name] : item.kind === "company" ? [item.person.name, item.from, item.client.name] : [item.person.name, item.role]);

let copy: string, robert: string, bob: string, lena: string, omar: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-cleanup-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, sam: (await memberOf(db, sam, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
  copy = await client("Bellhaven Marine Suply", { status: "lead", at: "2099-01-01" });
  bob = await person("Bob", "Ito", { client: bellhaven });
  robert = await person("Robert", "Ito", { client: bellhaven, email: "rito@bellhaven.example", at: "2026-06-01" });
  lena = await person("Lena", "Marsh", { client: bellhaven, company: "Bellhaven Marine" });
  omar = await person("Omar", "Reyes", { client: bellhaven, title: "Accounts payable", roles: "{}" });
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  as("dana");
  prompts.length = 0;
  limit.refused = null;
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await server("update public.clients set ai_consent = null");
  await server("delete from public.duplicate_dismissals");
  await server("delete from public.data_quality_dismissals");
});

describe("a look for more to clean up", () => {
  it("proposes the same client and person on file twice, a company as its client is named, and a role", async () => {
    const { status, cache, body } = await look();
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    expect(body.items.map((i) => [i.kind, ...said(i)])).toEqual([
      ["duplicate", NAME, "Bellhaven Marine Suply"],
      ["duplicate", "Robert Ito", "Bob Ito"],
      ["company", "Lena Marsh", "Bellhaven Marine", NAME],
      ["role", "Jordan Pike", "decision_maker"],
      ["role", "Omar Reyes", "billing_contact"],
    ]);
    // The older of two is the one a merge keeps.
    expect(body.items[1]).toMatchObject({ object: "person", a: { id: robert, detail: NAME }, b: { id: bob }, why: "Bob is short for Robert." });
    expect(body.items[4]).toMatchObject({ person: { id: omar }, client: { id: bellhaven, name: NAME }, title: "Accounts payable" });
    expect(body.more).toBe(false);
  });

  it("changes nothing, and is in the work log", async () => {
    const all = () => server("select (select json_agg(c order by c.id) from public.clients c) as clients, (select json_agg(p order by p.id) from public.people p) as people");
    const before = await all();
    await look();
    expect(await all()).toEqual(before);
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "clients_cleanup", memberId: dana, matterId: null, costUsd: 0, outcome: "ok" });
  });

  it("reads names with no ids, and job titles without whose they are", async () => {
    await look();
    expect(prompts[0]).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect(prompts[0]).toContain('title="Accounts payable"/>');
    expect(prompts[0]).not.toMatch(/Omar|Reyes/);
  });

  it("doesn't read again what this visit looked at, and calls nothing when that was all", async () => {
    const { body } = await look();
    expect(await found(body.looked.filter((k) => !k.startsWith("role:")))).toEqual([expect.objectContaining({ kind: "role" }), expect.objectContaining({ kind: "role" })]);
    prompts.length = 0;
    expect((await look(body.looked)).body).toEqual({ items: [], looked: [], more: false });
    expect(prompts).toEqual([]);
  });

  it("reads so many at once, and says there's more", async () => {
    const many = await Promise.all(Array.from({ length: CLEANUP_MAX + 3 }, (_, i) => person(`Temp${i}`, `Worker${i}x`, { client: bellhaven, title: `Clerk ${i}`, roles: "{}" })));
    try {
      const first = await look();
      expect(first.body.more).toBe(true);
      expect(prompts[0]!.match(/<job /g)).toHaveLength(CLEANUP_MAX);
      const next = await look(first.body.looked);
      expect(next.body.more).toBe(false);
      expect(next.body.looked.some((k) => first.body.looked.includes(k))).toBe(false);
    } finally {
      await server("delete from public.people where id = any($1::uuid[])", [many]);
    }
  });
});

describe("what's left out", () => {
  it("is what somebody accepted, or said is fine as it is", async () => {
    expect(await dismissDuplicate({ object: "client", a: bellhaven, b: copy })).toEqual({ ok: true });
    expect(await dismissIssue({ object: "person", id: lena, issue: "format:company", value: "Bellhaven Marine" })).toEqual({ ok: true });
    expect(await dismissIssue({ object: "person", id: omar, issue: "roles", value: [] })).toEqual({ ok: true });
    expect((await found()).map(said)).toEqual([["Robert Ito", "Bob Ito"], ["Jordan Pike", "decision_maker"]]);
    // One said of what was there then.
    await server("update public.people set company = 'bellhaven marine' where id = $1", [lena]);
    expect((await found()).map(said)).toContainEqual(["Lena Marsh", "bellhaven marine", NAME]);
    expect(await saveProperty({ object: "person", id: lena, property: "company", expected: "bellhaven marine", value: NAME })).toMatchObject({ ok: true });
    expect((await found()).some((i) => i.kind === "company")).toBe(false);
    await server("update public.people set company = 'Bellhaven Marine' where id = $1", [lena]);
  });

  it("is a pair Manage duplicates has already", async () => {
    await server("update public.people set email = 'rito@bellhaven.example' where id = $1", [bob]);
    expect((await found()).map(said)).not.toContainEqual(["Robert Ito", "Bob Ito"]);
    await server("update public.people set email = null where id = $1", [bob]);
  });

  it("is two people at two clients", async () => {
    await server("update public.people set client_id = $2 where id = $1", [bob, copy]);
    expect((await found()).map(said)).not.toContainEqual(["Robert Ito", "Bob Ito"]);
    await server("update public.people set client_id = $2 where id = $1", [bob, bellhaven]);
  });

  it("is a client who declined AI use, with everyone at theirs and on their matters", async () => {
    await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
    await look();
    expect(prompts.join()).not.toMatch(/Bellhaven Marine Supply|Ito|Marsh|Accounts payable/);
    // Somebody at no client, on a matter of theirs.
    const [ana, anna] = [await person("Ana", "Whitcombe"), await person("Anna", "Whitcombe")];
    prompts.length = 0;
    await look();
    expect(prompts.join()).toContain("Ana Whitcombe");
    await server("insert into public.matter_parties (workspace_id, matter_id, role, person_id, created_by) values ($1, $2, 'expert', $3, $4)", [SEED.firmId, SEED.matters.contractDispute, ana, dana]);
    prompts.length = 0;
    await look();
    expect(prompts.join()).not.toContain("Whitcombe");
    await server("delete from public.matter_parties where person_id = $1", [ana]);
    await server("delete from public.people where id = any($1::uuid[])", [[ana, anna]]);
  });

  it("is a record that names a client who declined AI use, whether or not whoever asks can open them", async () => {
    const other = await client("Fernwood Mills LLC", { domain: "fernwood.example" });
    await server("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Mill lease', 'team', $3, $3)", [SEED.firmId, other, dana]);
    const made = await Promise.all([
      person("Theodore", "Lowe", { client: bellhaven, company: "Fernwood Mills" }),
      person("Ted", "Lowe", { client: bellhaven }),
      person("Iris", "Vance", { client: bellhaven, title: "Buyer, Fernwood Mills", roles: "{}" }),
      person("Colm", "Drury", { client: bellhaven, title: "Yard foreman", email: "colm@fernwood.example", roles: "{}" }),
    ]);
    const twin = [await client("Quarry Lane Builders"), await client("Quary Lane Builders", { domain: "shop.fernwood.example" })];
    for (const who of ["dana", "priya"] as const) {
      as(who);
      await server("update public.clients set ai_consent = null");
      prompts.length = 0;
      await look();
      for (const read of ["Theodore Lowe", "Buyer, Fernwood Mills", "Yard foreman", "Quary Lane Builders"]) expect(prompts[0]).toContain(read);
      await server("update public.clients set ai_consent = false where id = $1", [other]);
      prompts.length = 0;
      await look();
      expect(prompts[0]).toContain("Robert Ito");
      expect(prompts.join()).not.toMatch(/fernwood|Lowe|Yard foreman|Quar/i);
    }
    await server("delete from public.people where id = any($1::uuid[])", [made]);
    await server("delete from public.matters where client_id = $1", [other]);
    await server("delete from public.clients where id = any($1::uuid[])", [[other, ...twin]]);
  });

  it("is a client whoever asks can only look at, with their people", async () => {
    const theirs = await client("Quarry Lane Builders");
    const [twin, clerk] = [await client("Quary Lane Builders"), await person("Wren", "Falk", { client: theirs, title: "Yard foreman", roles: "{}" })];
    await server("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Quarry lease', 'team', $3, $3)", [SEED.firmId, theirs, dana]);
    await look();
    expect(prompts[0]).toContain("Quarry Lane Builders");
    expect(prompts[0]).toContain("Yard foreman");
    as("sam");
    await server("insert into public.access_grants (workspace_id, grantee_id, client_id, level, granted_by) values ($1, $2, $3, 'viewer', $4)", [SEED.firmId, sam, theirs, dana]);
    expect(await db.asMember(sam, async (q) => (await q.query("select 1 from public.clients where id = $1", [theirs])).rows)).toHaveLength(1);
    prompts.length = 0;
    await look();
    expect(prompts.join()).not.toMatch(/Quarry Lane Builders|Yard foreman/);
    await server("delete from public.people where id = $1", [clerk]);
    await server("delete from public.matters where client_id = $1", [theirs]);
    await server("delete from public.clients where id = any($1::uuid[])", [[theirs, twin]]);
  });

  it("is a client whoever asks can't open", async () => {
    const other = await client("Ridgeway Holding LLC");
    await look();
    expect(prompts[0]).toContain("Ridgeway Holdings LLC");
    prompts.length = 0;
    as("priya");
    await look();
    expect(prompts.join()).not.toContain("Ridgeway Holdings LLC");
    await server("delete from public.clients where id = $1", [other]);
  });
});

describe("who may ask, and with what", () => {
  it("is someone signed in, from Spector", async () => {
    expect((await look([], { headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
    for (const body of [{}, { looked: ["x"] }, { looked: [`role:${omar}`], object: "client" }, { looked: Array(5001).fill(`role:${omar}`) }]) expect((await look([], { body })).status).toBe(400);
    member = null;
    expect((await look()).status).toBe(401);
    as("dana");
    expect((await look([], { signal: AbortSignal.abort() })).status).toBe(499);
    limit.refused = { status: 429 };
    expect(await look()).toMatchObject({ status: 429, body: { error: AI_LIMIT_COPY } });
    limit.refused = null;
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    expect((await look()).status).toBe(404);
    expect(prompts).toEqual([]);
  });
});
