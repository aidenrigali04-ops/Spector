import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_CLIENT_QUERY, FILTER_WORDS_MAX, placeClientFilters, type FilterWords } from "@spector/core";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_LIMIT_COPY } from "../ai/run";

/**
 * Filters in words (M1, Slice 6): what a list's words are read against and who may ask (/api/crm/filters), with a local
 * Postgres, the real migrations and the seeded firm. Answers are recordings, never a paid call. What's kept of an answer
 * is proven in packages/brain/src/features/clients/filters.test.ts, and where it goes in core's filter-words.test.ts.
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
const { POST } = await import("@/app/api/crm/filters/route");
const { listClients } = await import("./clients");

const ORIGIN = "http://localhost:3000";
const { dana, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const WORDS = "clients with litigation in intake, quiet for a month, who pay late";
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const ask = async (over: Record<string, unknown> = {}, headers: Record<string, string> = { origin: ORIGIN }, signal?: AbortSignal) => {
  const res = await POST(new Request(`${ORIGIN}/api/crm/filters`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify({ object: "client", words: WORDS, ...over }), ...(signal ? { signal } : {}) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as FilterWords & { error?: string } };
};
const groupsOf = async (object: string, words: string) => {
  const { body } = await ask({ object, words });
  if (body.status !== "filters") throw new Error(JSON.stringify(body));
  return body.groups;
};
/** What the last prompt lists as a property's values. */
const options = (label: string) => {
  const its = prompts.at(-1)!.match(new RegExp(`<filter n="\\d+" label="${label}" type="\\w+">(.*)</filter>`));
  return its && [...its[1]!.matchAll(/<option>(.*?)<\/option>/g)].map((m) => m[1]);
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-filter-words-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  for (const [key, label, type, choices] of [["tier", "Tier", "choice", [{ value: "gold", label: "Gold" }]], ["handled_by", "Handled by", "person", []], ["old_fax", "Old fax", "text", []]] as const)
    await server("insert into public.property_definitions (workspace_id, object, key, label, type, options) values ($1, 'client', $2, $3, $4, $5::jsonb)", [SEED.firmId, key, label, type, JSON.stringify(choices)]);
  await server("update public.property_definitions set archived_at = now() where key = 'old_fax'");
  await server("insert into public.segments (workspace_id, object, name, kind, created_by) values ($1, 'client', 'Gala 2026', 'fixed', $2)", [SEED.firmId, dana]);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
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
});

describe("words for a list", () => {
  it("come back as the list's own filters, which the list then takes", async () => {
    await server("update public.matters set practice_area = 'Litigation' where client_id = $1", [bellhaven]);
    const { status, cache, body } = await ask();
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    expect(body).toEqual({
      status: "filters",
      groups: [[{ property: "matters", op: "has", value: { status: ["intake"], practice: ["Litigation"] } }, { property: "last_activity_at", op: "over_days", value: 30 }]],
      notUsed: ["who pay late"],
    });
    if (body.status !== "filters") return;
    const { query } = placeClientFilters(DEFAULT_CLIENT_QUERY, body.groups)!;
    const quiet = async (days: number) => {
      await server("update public.clients set last_activity_at = now() - $2 * interval '1 day' where id = $1", [bellhaven, days]);
      return (await listClients(query)).rows.map((r) => r.id);
    };
    expect(await quiet(5)).toEqual([]);
    expect(await quiet(60)).toEqual([bellhaven]);
  });

  it("are read against each list's own properties, with ids for its people", async () => {
    expect(await groupsOf("client", "my clients or leads from a referral")).toEqual([[{ property: "responsible_id", op: "any", value: ["me"] }], [{ property: "status", op: "any", value: ["lead"] }, { property: "source", op: "contains", value: "referral" }]]);
    expect(options("Responsible attorney")).toEqual(expect.arrayContaining(["Me", "Dana Okafor", "Sam Reyes"]));
    expect(options("Matters")!.slice(0, 3)).toEqual(["Intake", "Open", "Closed"]);
    expect(options("Segment")).toEqual(["Gala 2026"]);
    expect(options("Tier")).toEqual(["Gold"]);
    expect(options("Handled by")).toEqual(expect.arrayContaining(["Me", "Priya Natarajan"]));
    expect(prompts[0]).not.toContain("Old fax");
    expect(prompts[0]).toMatch(/<list of="clients" today="\w+, \w+ \d{1,2}, \d{4}" me="Dana Okafor">/);

    expect(await groupsOf("person", "billing contacts with no email")).toEqual([[{ property: "contact_roles", op: "any", value: ["billing_contact"] }, { property: "email", op: "unknown" }]]);
    // No segments of people here, so none to ask for.
    expect(options("Segment")).toBeNull();
    expect(await groupsOf("matter", "stalled matters Dana leads")).toEqual([[{ property: "stalled", op: "is", value: true }, { property: "lead_id", op: "any", value: [dana] }]]);
  });

  it("are read without any of the firm's records", async () => {
    await ask();
    expect(prompts[0]).not.toMatch(/Bellhaven|Marcus|2026-0001|[0-9a-f]{8}-[0-9a-f]{4}/);
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "clients_filters", memberId: dana, matterId: null, costUsd: 0, outcome: "ok" });
  });

  it("that nothing in the list says make no filters, and no words ask nothing", async () => {
    expect((await ask({ words: "the nice ones please" })).body).toEqual({ status: "none" });
    prompts.length = 0;
    expect((await ask({ words: "   " })).body).toEqual({ status: "none" });
    expect(prompts).toEqual([]);
  });
});

describe("who may ask, and with what", () => {
  it("is someone signed in, from Spector, in a few words", async () => {
    expect((await ask({}, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const wrong of [{ object: "task" }, { words: "x".repeat(FILTER_WORDS_MAX + 1) }, { words: 5 }, { groups: [] }]) expect((await ask(wrong)).status).toBe(400);
    member = null;
    expect((await ask()).status).toBe(401);
    as("dana");
    expect((await ask({}, undefined, AbortSignal.abort())).status).toBe(499);
    limit.refused = { status: 429 };
    expect(await ask()).toMatchObject({ status: 429, body: { error: AI_LIMIT_COPY } });
    limit.refused = null;
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    expect((await ask()).status).toBe(404);
    expect(prompts).toEqual([]);
  });

  it("isn't words that name a client who declined AI use, and nobody is told of one they can't open", async () => {
    await server("update public.clients set ai_consent = false where id = any($1::uuid[])", [[bellhaven, ridgeway]]);
    const name = (await server<{ name: string }>("select name from public.clients where id = $1", [ridgeway]))[0]!.name;
    const got = await ask({ words: "matters like Bellhaven Marine Supply's" });
    expect(got).toMatchObject({ status: 403, body: { error: expect.stringContaining("Search for their name instead") } });
    expect(prompts).toEqual([]);
    as("priya");
    const walled = await ask({ words: `everyone at ${name}` });
    expect(walled.status).toBe(200);
    expect(JSON.stringify(walled.body)).not.toContain(name);
  });
});
