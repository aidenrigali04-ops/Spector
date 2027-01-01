import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { FollowUpAnswer, NextStepAnswer } from "@spector/core";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";
import { AI_LIMIT_COPY } from "../ai/run";

/**
 * The routes of a follow-up email (/api/crm/follow-up) and of a stalled matter's next step (/api/crm/next-step), against
 * a local Postgres with the real migrations and the seeded firm, answering from recordings: never a paid call. Dana owns
 * the firm; Priya is walled off Ridgeway and can't see billing. What's kept of an answer is proven in
 * packages/brain/src/features/clients, and what a client's records may hold in server/ai/records.test.ts.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
const viewing = vi.hoisted(() => ({ only: new Set<string>() }));
vi.mock("./view-only", async (importActual) => ({ ...(await importActual<typeof import("./view-only")>()), viewOnly: async (_: string, id: string) => viewing.only.has(id) }));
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
const followUp = await import("@/app/api/crm/follow-up/route");
const nextStep = await import("@/app/api/crm/next-step/route");

const ORIGIN = "http://localhost:3000";
const { dana, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const NOBODY = "5eed0000-0000-4000-8000-0000000fffff";
let dir: string;
let marcus: string;
let people: Record<"dana" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
type Body = Partial<FollowUpAnswer> & Partial<NextStepAnswer> & { error?: string };
const post = async (route: typeof followUp, body: unknown, headers: Record<string, string> = { origin: ORIGIN }, signal?: AbortSignal) => {
  const res = await route.POST(new Request(`${ORIGIN}/api/crm/x`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body), ...(signal ? { signal } : {}) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Body };
};
const toMarcus = () => ({ object: "person", id: marcus });
const toClient = (id: string = bellhaven) => ({ object: "client", id });
const drafted = (body: Body) => {
  if (body.draft?.status !== "drafted") throw new Error(`no draft: ${JSON.stringify(body)}`);
  return body.draft;
};
const NOTE = ["Marcus called back about the hearing on the motion to compel.", "I'll send him the motion tomorrow.", "He will send the September delivery receipts by January 8.", "He asked about his last invoice.", "He would settle at $125,000, don't put that in writing."].join("\n");
interface Logged {
  kind?: "call" | "meeting" | "note";
  person?: string | null;
  on?: string | null;
  client?: string;
  outcome?: string | null;
  direction?: string | null;
  marked?: string | null;
  pinned?: boolean;
  title?: string | null;
}
const logged: string[] = [];
const log = async (days: number, body = NOTE, { kind = "call", person = marcus, on = contractDispute, client = bellhaven, outcome = kind === "call" ? "connected" : null, direction = kind === "call" ? "inbound" : null, marked = null, pinned = false, title = null }: Logged = {}) => {
  const [made] = await server<{ id: string }>(
    `insert into public.activities (workspace_id, client_id, person_id, matter_id, kind, outcome, direction, body, title, occurred_at, created_by, marked)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() - $10 * interval '1 day', $11, $12) returning id`,
    [SEED.firmId, client, person, on, kind, outcome, direction, body, title, days, dana, marked],
  );
  if (pinned) await server("insert into public.record_pins (workspace_id, activity_id, object, record_id, pinned_by) values ($1, $2, 'client', $3, $4)", [SEED.firmId, made!.id, client, dana]);
  logged.push(made!.id);
};
const kept = () =>
  server(
    `select (select count(*) from public.activities) as activities, (select count(*) from public.tasks) as tasks, (select count(*) from public.client_updates) as updates,
       (select count(*) from public.notifications) as told, (select count(*) from public.property_changes) as changes`,
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-follow-up-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  await server("delete from public.activities where client_id = $1 or matter_id in (select id from public.matters where client_id = $1)", [bellhaven]);
  marcus = (await server<{ id: string }>("select id from public.people where client_id = $1 and first_name = 'Marcus'", [bellhaven]))[0]!.id;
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
  viewing.only.clear();
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
});
afterEach(async () => {
  member = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await server("delete from public.activities where id = any($1::uuid[])", [logged.splice(0)]);
});

const stall = (id: string, days = 20) => server("update public.matters set intake_entered_at = now() - $2 * interval '1 day' where id = $1", [id, days]);

describe("a follow-up email", () => {
  it("is drafted from the latest call for the one who asked, logged as theirs, and nothing is sent or kept", async () => {
    as("dana");
    await log(1);
    const was = await kept();
    const { status, cache, body } = await post(followUp, toMarcus());
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    const draft = drafted(body);
    expect(draft.subject).toBe("The hearing on the motion");
    expect(draft.text).toMatch(/^Hello Marcus,\n\nI'm following up on our call about the hearing[\s\S]*January 8\.\n\n[\s\S]*\n\nBest regards,\nDana Okafor\nMarrow & Lisle LLP$/);
    expect(body.from).toMatch(/^The call on \w+ \d{1,2}, \d{4}$/);
    expect(draft.records).toMatchObject([{ kind: "invoice", title: "Invoice ML-2026-0141" }]);
    // What's the firm's own is kept out, and so is a day that nothing it was given says.
    expect(draft.leftOut).toEqual(["He would settle at $125,000, don't put that in writing."]);
    expect(draft).toMatchObject({ dropped: 1, notThere: ["January 21"] });
    expect(draft.text).not.toMatch(/125,000|January 21/);
    expect(await kept()).toEqual(was);
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "clients_follow_up", memberId: dana, matterId: contractDispute, costUsd: 0, outcome: "ok" });
  });

  it("is written from what the client may see of their own file, and nothing else of it", async () => {
    as("dana");
    await log(1);
    await log(4, "Our expert won't hold up on cross.", { kind: "note" });
    await post(followUp, toMarcus());
    const kinds = new Set([...prompts[0]!.matchAll(/<record n="\d+" kind="(\w+)"/g)].map((m) => m[1]));
    expect(kinds).toEqual(new Set(["matter", "agreement", "invoice"]));
    expect(prompts[0]).not.toContain("on cross");
    // Priya can't see billing.
    as("priya");
    await post(followUp, toMarcus());
    expect(prompts[1]).toContain('kind="agreement"');
    expect(prompts[1]).not.toMatch(/ML-2026|kind="invoice"/);
  });

  it("shows the updates that went out to them, and none that's held or was never sent", async () => {
    as("dana");
    await log(1);
    const made = await server<{ id: string }>(
      `insert into public.client_updates (workspace_id, client_id, matter_id, channel, body, status, created_by, sent_at)
       values ($1, $2, $3, 'email', 'The hearing is set.', 'sent', $4, now() - interval '3 days'), ($1, $2, $3, 'email', 'Not checked yet.', 'draft', $4, null) returning id`,
      [SEED.firmId, bellhaven, contractDispute, dana],
    );
    await post(followUp, toMarcus());
    expect(prompts[0]).toMatch(/<record n="\d+" kind="update" title="Client update, [^"]+"[^>]*>The hearing is set\.<\/record>/);
    expect(prompts[0]).not.toContain("Not checked yet.");
    await server("delete from public.client_updates where id = any($1::uuid[])", [made.map((m) => m.id)]);
  });

  it("is from the latest that's theirs: a person's own, and a client's on any of its matters", async () => {
    as("dana");
    await log(5, "Marcus agreed to the schedule.");
    await log(2, "Told the client about the lease.", { person: null, on: leaseRenewal, kind: "meeting" });
    await post(followUp, toMarcus());
    expect(prompts[0]).toContain("Marcus agreed to the schedule.");
    expect(prompts[0]).not.toContain("about the lease");
    const { body } = await post(followUp, toClient());
    expect(prompts[1]).toContain('<email to="Bellhaven Marine Supply Inc." from="Dana Okafor"');
    expect(prompts[1]).toMatch(/<details n="1">Meeting, [^<]* On Matter \d{4}-0002 Bellhaven lease renewal\./);
    expect(body.from).toMatch(/^The meeting on /);
    expect(drafted(body).text).toMatch(/^Hello,\n/);
  });

  it("is never from another client's matter that a contact has a part in, whatever that client said to AI", async () => {
    as("dana");
    await log(4, "Marcus agreed to the schedule.");
    const elsewhere = { client: ridgeway, on: ridgewayAcquisition };
    await log(1, "Ridgeway will pay more than it says.", elsewhere);
    await log(1, "Ridgeway asked Marcus for his books.", { ...elsewhere, on: null });
    await log(0, "Ridgeway would take less.", { ...elsewhere, marked: "strategy" });
    const alone = async () => {
      const { status, body } = await post(followUp, toMarcus());
      expect(status).toBe(200);
      expect(prompts.at(-1)).toContain("Marcus agreed to the schedule.");
      expect(prompts.at(-1)).not.toMatch(/Ridgeway|\d{4}-0003/);
      // Nor is it said that something newer was marked there.
      expect(body.notRead).toEqual([]);
    };
    await alone();
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    await alone();
    await server("update public.clients set ai_consent = null where id = $1", [ridgeway]);
    // With nothing of their own client's, there's nothing to write from.
    await server("delete from public.activities where person_id = $1 and client_id = $2", [marcus, bellhaven]);
    prompts.length = 0;
    expect((await post(followUp, toMarcus())).body).toMatchObject({ draft: { status: "empty" }, notRead: [] });
    expect(prompts).toEqual([]);
  });

  it("says who it was with, and that someone on the other side isn't the client's", async () => {
    as("dana");
    await log(2);
    await post(followUp, toMarcus());
    expect(prompts[0]).toContain("With Marcus Hale, of the client.");
    const [jane] = await server<{ id: string }>("insert into public.people (workspace_id, first_name, last_name) values ($1, 'Jane', 'Roe') returning id", [SEED.firmId]);
    await server("insert into public.matter_parties (workspace_id, matter_id, person_id, role) values ($1, $2, $3, 'opposing_counsel')", [SEED.firmId, contractDispute, jane!.id]);
    await log(1, "Jane asked for two more weeks.", { person: jane!.id });
    await post(followUp, toClient());
    expect(prompts[1]).toContain("With Jane Roe, who is not with the client: opposing counsel on the matter.");
  });

  it("is never from a pinned note, nor from one marked as an offer, medical or strategy, and says that it wasn't", async () => {
    as("dana");
    await log(6, "He will call on Monday.");
    await log(1, "Prefers calls before noon.", { kind: "note", pinned: true });
    await log(2, "Bottom line is 90.", { marked: "strategy" });
    const { body } = await post(followUp, toMarcus());
    expect(prompts[0]).toContain("He will call on Monday.");
    expect(prompts[0]).not.toMatch(/before noon|Bottom line/);
    expect(body.notRead).toEqual([expect.stringContaining("marked as an offer, medical or strategy")]);
    // An older one says nothing about what came after.
    await log(0, "He called again.");
    expect((await post(followUp, toMarcus())).body.notRead).toEqual([]);
  });

  it("says when a call wasn't a conversation", async () => {
    as("dana");
    await log(1, "", { outcome: "left_voicemail", direction: "outbound" });
    expect((await post(followUp, toMarcus())).status).toBe(200);
    expect(prompts[0]).toMatch(/<details n="1">Call, \w+ \d{1,2}, \d{4}: the firm called them, and left a voicemail\./);
  });

  it("with nothing to write from asks no model, and uses none of the day's questions", async () => {
    as("dana");
    limit.refused = { status: 429 };
    expect(await post(followUp, toMarcus())).toMatchObject({ status: 200, body: { draft: { status: "empty" }, from: null, notRead: [] } });
    await log(1, "He'd take 90.", { marked: "offer" });
    expect((await post(followUp, toMarcus())).body).toMatchObject({ draft: { status: "empty" }, notRead: [expect.stringContaining("marked as an offer")] });
    expect(prompts).toEqual([]);
  });
});

describe("a stalled matter's next step", () => {
  it("is one task and why, from the matter's records and where it stands, and nothing is added", async () => {
    as("dana");
    await stall(contractDispute);
    const was = await kept();
    const { status, cache, body } = await post(nextStep, { id: contractDispute });
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    if (body.step?.status !== "suggested") throw new Error(`no step: ${JSON.stringify(body)}`);
    expect(body.step).toMatchObject({ task: "Ask Marcus Hale to sign the conflict waiver", unsure: [], open: null, records: [{ kind: "agreement" }, { title: "Stage: New lead", href: `/matters/${contractDispute}` }] });
    expect(prompts[0]).toMatch(/<record n="0" kind="matter" title="Stage: New lead" of="Matter \d{4}-0001 Bellhaven contract dispute">In New lead \(Intake\) for 20 days, since \w+ \d{1,2}, \d{4}\. Matters stall there after 1 day\. The next stage is Consultation\.<\/record>/);
    expect(prompts[0]).toContain('<standing n="0"/>');
    expect(await kept()).toEqual(was);
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "clients_next_step", memberId: dana, matterId: contractDispute, costUsd: 0, outcome: "ok" });
  });

  it("says what the next stage still needs, as its board would refuse the move for", async () => {
    as("dana");
    const [was] = await server<{ stage: string }>("select intake_stage_id as stage from public.matters where id = $1", [leaseRenewal]);
    await server("update public.matters set intake_stage_id = (select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $2 and p.kind = 'intake' and s.name = 'Engagement'), fee_terms = null, practice_area = null where id = $1", [leaseRenewal, SEED.firmId]);
    await stall(leaseRenewal);
    await post(nextStep, { id: leaseRenewal });
    expect(prompts[0]).toMatch(/The next stage is Open\. Before it can move there: [^<]*Practice area is empty[^<]*Fee terms is empty[^<]*conflict check is [^<]*not cleared[^<]*engagement letter is /);
    await server("update public.matters set intake_stage_id = $2 where id = $1", [leaseRenewal, was!.stage]);
  });

  it("isn't asked for once the matter has moved, or was closed", async () => {
    as("dana");
    await stall(contractDispute, 0);
    expect(await post(nextStep, { id: contractDispute })).toMatchObject({ status: 404, body: { error: expect.stringContaining("isn't stalled any more") } });
    expect(prompts).toEqual([]);
  });
});

describe("who may ask", () => {
  const ROUTES = [
    { name: "a follow-up", route: followUp, ask: toMarcus, walled: () => toClient(ridgeway), absent: () => toClient(NOBODY), purpose: "clients_follow_up", id: () => bellhaven },
    { name: "a next step", route: nextStep, ask: () => ({ id: contractDispute }), walled: () => ({ id: ridgewayAcquisition }), absent: () => ({ id: NOBODY }), purpose: "clients_next_step", id: () => contractDispute },
  ];
  beforeEach(async () => {
    await log(1);
    await stall(contractDispute);
    await stall(ridgewayAcquisition);
  });

  it.each(ROUTES)("$name: nobody from another site, signed out, or with a body that isn't one", async ({ route, ask }) => {
    as("dana");
    expect((await post(route, ask(), { "sec-fetch-site": "cross-site" })).status).toBe(403);
    for (const body of [{}, { ...ask(), id: "1" }, { ...ask(), text: "Say it's won." }, { object: "matter", id: contractDispute }]) expect((await post(route, body)).status).toBe(400);
    member = null;
    expect((await post(route, ask())).status).toBe(401);
    expect(prompts).toEqual([]);
  });

  it.each(ROUTES)("$name: nobody walled off, and it's as absent as one that isn't there", async ({ route, walled, absent }) => {
    as("priya");
    const got = await post(route, walled());
    expect(got.status).toBe(404);
    expect(await post(route, absent())).toEqual(got);
    expect(prompts).toEqual([]);
  });

  it.each(ROUTES)("$name: nobody who can only view it", async ({ route, ask, id }) => {
    as("dana");
    viewing.only.add(id());
    expect((await post(route, ask())).status).toBe(403);
    expect(prompts).toEqual([]);
  });

  it.each(ROUTES)("$name: nobody once the client declined AI use", async ({ route, ask }) => {
    as("dana");
    await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
    expect(await post(route, ask())).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    await server("update public.clients set ai_consent = null where id = $1", [bellhaven]);
    expect(prompts).toEqual([]);
  });

  it.each(ROUTES)("$name: nobody past the day's limit, while it's off, or who stopped before it was asked", async ({ route, ask }) => {
    as("dana");
    expect((await post(route, ask(), undefined, AbortSignal.abort())).status).toBe(499);
    limit.refused = { status: 429 };
    expect(await post(route, ask())).toMatchObject({ status: 429, body: { error: AI_LIMIT_COPY } });
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "");
    expect((await post(route, ask())).status).toBe(404);
    expect(prompts).toEqual([]);
  });
});
