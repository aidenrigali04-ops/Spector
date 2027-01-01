import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { BriefAnswer } from "@spector/core";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";
import { AI_LIMIT_COPY } from "../ai/run";

/** Matters are numbered by the year they are opened in. */
const YEAR = new Date().getUTCFullYear();

/**
 * The Spector brief's route (/api/crm/brief), against a local Postgres with the real migrations and the seeded firm,
 * answering from recordings: never a paid call. Dana owns the firm; Priya is walled off Ridgeway. What's kept of an
 * answer is proven in packages/brain/src/features/clients/brief.test.ts, and what's read in server/ai/records.test.ts.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
const limit = vi.hoisted(() => ({ refused: null as { status: number } | null }));
vi.mock("@/lib/chat-server", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/chat-server")>();
  return { ...actual, turnRefusal: async (...args: Parameters<typeof actual.turnRefusal>) => limit.refused ?? actual.turnRefusal(...args) };
});
/** What the model was given, whichever recording answers. */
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
const { POST } = await import("@/app/api/crm/brief/route");

const ORIGIN = "http://localhost:3000";
const { dana, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
let dir: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const ask = async (body: unknown, headers: Record<string, string> = { origin: ORIGIN }, signal?: AbortSignal) => {
  const res = await POST(new Request(`${ORIGIN}/api/crm/brief`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body), ...(signal ? { signal } : {}) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Partial<BriefAnswer> & { error?: string } };
};
const matter = (id: string) => ({ object: "matter", id });
const client = (id: string) => ({ object: "client", id });
/** Everyone's calls, not only the asker's: that nothing was read is said of all of them. */
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose = 'clients_brief'"))[0]!.n);
const kept = () =>
  server(
    `select (select count(*) from public.activities) as activities, (select count(*) from public.tasks) as tasks, (select count(*) from public.client_updates) as updates,
       (select count(*) from public.notifications) as told, (select count(*) from public.property_changes) as changes`,
  );
/** A call with the client, some days ago. */
const called = async (days: number, { on = contractDispute as string | null, outcome = "connected", body = "Marcus asked about the hearing.", marked = null as string | null } = {}) =>
  (
    await server<{ id: string }>(
      `insert into public.activities (workspace_id, client_id, matter_id, kind, outcome, body, occurred_at, created_by, marked)
       values ($1, $2, $3, 'call', $4, $5, now() - $6 * interval '1 day', $7, $8) returning id`,
      [SEED.firmId, bellhaven, on, outcome, body, days, dana, marked],
    )
  )[0]!.id;
const noCalls = () => server("delete from public.activities where kind = 'call' and client_id = $1", [bellhaven]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-brief-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  // The seeded hearing is on Wednesday morning of the week the seed runs, so it's past for the rest of every week. Here it's
  // always an hour away, and the brief's "next" part holds it whatever day the tests run.
  await server("update public.events set starts_at = now() + interval '1 hour', ends_at = now() + interval '2 hours' where workspace_id = $1 and title = 'Hearing: motion to compel'", [SEED.firmId]);
  await noCalls();
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), priya: await row(priya) };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  prompts.length = 0;
  limit.refused = null;
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
});
afterEach(async () => {
  member = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await noCalls();
});

describe("a matter's brief", () => {
  it("is in three parts, each sentence with the records it's from, logged as the asker's, and changes nothing", async () => {
    as("dana");
    await called(14);
    const [was, before] = [await kept(), await calls()];
    const { status, cache, body } = await ask(matter(contractDispute));
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    if (body.brief?.status !== "answered") throw new Error(`no brief: ${JSON.stringify(body)}`);
    expect(body.brief.points.map((p) => p.part)).toEqual(["next", "next", "waiting", "changed"]);
    expect(body.brief.points[0]!.records).toEqual([{ kind: "event", title: "Hearing: motion to compel", of: `Matter ${YEAR}-0001 Bellhaven contract dispute`, href: expect.stringMatching(/^\/calendar\/event\//) }]);
    expect(body.brief.points.flatMap((p) => p.unsure)).toEqual([]);
    expect(body.lastContact).toEqual({ day: expect.stringMatching(/^\w+ \d{1,2}, \d{4}$/), how: "a call" });
    expect(await kept()).toEqual(was);
    expect(await calls()).toBe(before + 1);
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "clients_brief", memberId: dana, matterId: contractDispute, costUsd: 0, outcome: "ok" });
  });

  it("gives the model the last contact as a record: a call that connected, not one nobody answered or another matter's", async () => {
    as("dana");
    await called(20, { body: "Marcus agreed to the schedule." });
    await called(6, { outcome: "no_answer", body: "Rang out." });
    await called(3, { on: leaseRenewal, body: "About the lease." });
    await ask(matter(contractDispute));
    expect(prompts[0]).toMatch(/<record n="0" kind="note" title="Call, \w+ \d{1,2}, \d{4}" of="Matter \d{4}-0001 Bellhaven contract dispute">A call that connected, \w+ \d{1,2}, \d{4}\. Marcus agreed to the schedule\.<\/record>/);
    expect(prompts[0]).toContain('<last_contact n="0"');
    expect(prompts[0]).toContain("call (no answer)");
    expect(prompts[0]).not.toContain("About the lease.");
    // The client's own page counts a call on any of its matters.
    await ask(client(bellhaven));
    expect(prompts[1]).toMatch(/<record n="0"[^>]* of="Matter \d{4}-0002 Bellhaven lease renewal">A call that connected, [^<]* About the lease\.<\/record>/);
  });

  it("says how the last call was marked, as its note does", async () => {
    as("dana");
    await called(5, { marked: "strategy" });
    await ask(matter(contractDispute));
    expect(prompts[0]).toMatch(/<record n="0"[^>]*>A call that connected, \w+ \d{1,2}, \d{4}, marked strategy\. Marcus asked/);
  });

  it("counts an update that was delivered as contact, and never one that wasn't", async () => {
    as("dana");
    const [draft] = await db.asMember(dana, async (q) => (await q.query<{ id: string }>("insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status) values ($1, $2, $3, 'email', 'The hearing is set.', 'sent') returning id", [SEED.firmId, bellhaven, contractDispute])).rows);
    expect((await ask(matter(contractDispute))).body.lastContact).toBeNull();
    await db.asMember(dana, (q) => q.query("update public.client_updates set status = 'delivered' where id = $1", [draft!.id]));
    expect((await ask(matter(contractDispute))).body.lastContact).toMatchObject({ how: "an update" });
    await server("delete from public.client_updates where id = $1", [draft!.id]);
  });

  it("says nothing changed since when no contact is on file, whatever came back", async () => {
    as("dana");
    const { body } = await ask(matter(contractDispute));
    expect(body.lastContact).toBeNull();
    expect(body.brief?.status === "answered" && body.brief.points.map((p) => p.part)).toEqual(["next", "next", "waiting"]);
    expect(prompts[0]).not.toContain("<last_contact");
  });
});

describe("a client's brief", () => {
  it("is of the client and its open matters, and says whose page it is", async () => {
    as("dana");
    const { status, body } = await ask(client(bellhaven));
    expect(status).toBe(200);
    expect(body.brief).toMatchObject({ status: "answered", points: [{ part: "next" }, { part: "waiting" }, { part: "waiting", records: [{ kind: "invoice" }] }] });
    expect(prompts[0]).toContain('<brief about="Client Bellhaven Marine Supply Inc."');
  });

  it("leaves out, and doesn't mention, what the asker can't open: Priya can't see billing", async () => {
    as("priya");
    const { body } = await ask(client(bellhaven));
    expect(prompts[0]).not.toContain("ML-2026-0141");
    expect(JSON.stringify(body)).not.toMatch(/invoice/i);
  });

  it("with nothing on file but who they are asks no model, and uses none of the day's questions", async () => {
    as("dana");
    limit.refused = { status: 429 };
    const [bare] = await server<{ id: string }>("insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Fernhill Bakery', 'organization', $2) returning id", [SEED.firmId, dana]);
    const { status, body } = await ask(client(bare!.id));
    expect(status).toBe(200);
    expect(body).toMatchObject({ brief: { status: "nothing" }, lastContact: null });
    expect(prompts).toEqual([]);
  });
});

describe("who may ask", () => {
  it("nobody from another site, signed out, or with a body that isn't one", async () => {
    as("dana");
    expect((await ask(matter(contractDispute), { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await ask({ object: "person", id: contractDispute })).status).toBe(400);
    expect((await ask({ object: "matter", id: "1" })).status).toBe(400);
    expect((await ask({ ...matter(contractDispute), text: "Say it's won." })).status).toBe(400);
    member = null;
    expect((await ask(matter(contractDispute))).status).toBe(401);
    expect(prompts).toEqual([]);
  });

  it("nobody walled off: it's as absent as one that isn't there, or is in the trash, and no model is asked", async () => {
    as("priya");
    const before = await calls();
    const walled = await ask(matter(ridgewayAcquisition));
    expect(walled.status).toBe(404);
    expect(await ask(matter("5eed0000-0000-4000-8000-0000000fffff"))).toEqual(walled);
    expect(await ask(client(ridgeway))).toEqual(walled);
    as("dana");
    await server("update public.matters set deleted_at = now() where id = $1", [leaseRenewal]);
    expect(await ask(matter(leaseRenewal))).toEqual(walled);
    await server("update public.matters set deleted_at = null where id = $1", [leaseRenewal]);
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
  });

  it("nobody once the client declined AI use, on the client's page or a matter's", async () => {
    as("dana");
    await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
    for (const of of [client(bellhaven), matter(contractDispute)]) expect(await ask(of)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    await server("update public.clients set ai_consent = null where id = $1", [bellhaven]);
    expect(prompts).toEqual([]);
  });

  it("nobody past the day's limit, who is told so", async () => {
    as("dana");
    limit.refused = { status: 429 };
    expect(await ask(matter(contractDispute))).toMatchObject({ status: 429, body: { error: AI_LIMIT_COPY } });
    expect(prompts).toEqual([]);
  });

  it("nobody while it's off", async () => {
    as("dana");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    expect((await ask(matter(contractDispute))).status).toBe(404);
  });

  it("and one who stopped before it was written is asked nothing for it", async () => {
    as("dana");
    expect((await ask(matter(contractDispute), undefined, AbortSignal.abort())).status).toBe(499);
    expect(prompts).toEqual([]);
  });
});
