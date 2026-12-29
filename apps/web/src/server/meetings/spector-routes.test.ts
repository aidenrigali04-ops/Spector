import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { MeetingAnswer, MeetingTasks, RecapDraft } from "@spector/core/meetings";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY, EARLIER_LEFT_OUT, namesDeclinedCopy } from "../ai/consent";
import { AI_LIMIT_COPY, AI_NO_RECORDING_COPY } from "../ai/run";

/**
 * AI from a meeting's typed notes, through its three routes (/api/meetings/[id]/spector, /tasks and /recap), against a
 * local Postgres with the real migrations and the seeded firm, answering from recordings: never a paid call. Dana ran the
 * meeting and Sam was there; Priya is walled off Ridgeway, where the other meeting is filed.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
/** What the model was given, whichever recording answers. */
const prompts: string[] = [];
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    meetingsFixtureModel: () => {
      const model = actual.meetingsFixtureModel();
      const generate = model.generate.bind(model);
      model.generate = (req) => {
        prompts.push(JSON.stringify(req.user));
        return generate(req);
      };
      return model;
    },
  };
});

const ROUTES = {
  spector: (await import("@/app/api/meetings/[id]/spector/route")).POST,
  tasks: (await import("@/app/api/meetings/[id]/tasks/route")).POST,
  recap: (await import("@/app/api/meetings/[id]/recap/route")).POST,
};
type Route = keyof typeof ROUTES;

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;
const SUMMARY = { kind: "summary" };
const question = (q: string, more: object = {}) => ({ kind: "question", question: q, ...more });
const LEFT = question("What do we still have to do?");
const RATE = question("What is our hourly rate for this client?");
/** What each is asked in the ordinary way. */
const EACH = [
  ["spector", SUMMARY],
  ["tasks", {}],
  ["recap", {}],
] as const;

let dir: string;
let people: Record<"dana" | "priya" | "sam", MemberRow>;
let meetings: Record<"conference" | "ridgeway" | "unfiled" | "blank", string>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);

const ask = async <T = Partial<MeetingAnswer>>(route: Route, id: string, body: unknown = {}, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await ROUTES[route](new Request(`${ORIGIN}/api/meetings/${id}/${route}`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  });
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as T & { error?: string } };
};
/** Everyone's calls, not only the asker's: that nothing was read is said of all of them. */
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose like 'meetings_%'"))[0]!.n);
/** All that asking may never change. */
const kept = () =>
  server(
    `select (select json_agg(n order by n.id) from public.meeting_notes n) as notes, (select count(*) from public.tasks) as tasks,
       (select count(*) from public.client_updates) as updates, (select count(*) from public.meeting_shares) as shares, (select count(*) from public.notifications) as told`,
  );

const line = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const meeting = async (title: string, filed: { client?: string; matter?: string } = {}) =>
  (
    await server<{ id: string }>(
      `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id, created_by)
       values ($1, $2, $3, $4, '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'America/New_York', $5, $5) returning id`,
      [SEED.firmId, title, filed.client ?? null, filed.matter ?? null, dana],
    )
  )[0]!.id;
const note = (id: string, by: string, visibility: "matter" | "private", lines: string[]) =>
  server<{ id: string }>("insert into public.meeting_notes (session_id, workspace_id, author_id, body, doc, visibility) values ($1, $2, $3, $4, $5::jsonb, $6) returning id", [
    id,
    SEED.firmId,
    by,
    lines.join("\n"),
    JSON.stringify({ type: "doc", content: lines.map(line) }),
    visibility,
  ]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-meetings-ai-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), priya: await row(priya), sam: await row(sam) };
  meetings = {
    conference: await meeting("Coastline: do we cave?", { client: SEED.clients.bellhaven, matter: SEED.matters.contractDispute }),
    ridgeway: await meeting("Diligence call", { matter: SEED.matters.ridgewayAcquisition, client: (await server<{ id: string }>("select client_id as id from public.matters where id = $1", [SEED.matters.ridgewayAcquisition]))[0]!.id }),
    unfiled: await meeting("Hallway chat"),
    blank: await meeting("Nothing typed", { client: SEED.clients.bellhaven, matter: SEED.matters.contractDispute }),
  };
  await note(meetings.conference, dana, "matter", ["Judge set the discovery cutoff for March 12.", "Marcus will send us the signed delivery receipts by Friday.", "Sam to serve the amended disclosures by January 15."]);
  await note(meetings.conference, sam, "matter", ["Coastline wants a mediator. We haven't answered.", "Internal: our delay claim is thin without the receipts."]);
  await note(meetings.conference, dana, "private", ["Our floor is $38,000."]);
  await note(meetings.conference, sam, "private", ["Dana looked worried about the carrier."]);
  await note(meetings.ridgeway, dana, "matter", ["Judge set the discovery cutoff for March 12."]);
  await note(meetings.unfiled, dana, "matter", ["Judge set the discovery cutoff for March 12."]);
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  prompts.length = 0;
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
});
afterEach(() => {
  member = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("summing a meeting up", () => {
  it("is from the shared notes, each point linked to its line, logged as the asker's, and changes nothing", async () => {
    as("dana");
    const [was, before] = [await kept(), await calls()];
    const { status, cache, body } = await ask("spector", meetings.conference, SUMMARY);
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    expect(body).toMatchObject({ keep: "matter", filed: false, notRead: [], reading: { status: "answered", dropped: 0 } });
    if (body.reading?.status !== "answered") throw new Error("no answer");
    expect(body.reading.points.map((p) => p.part)).toEqual(["decided", "next", "next", "open"]);
    expect(body.reading.points[0]!.from).toEqual([expect.objectContaining({ of: "mine", by: people.dana.name, index: 0, text: "Judge set the discovery cutoff for March 12." })]);
    expect(body.reading.points[3]!.from).toEqual([expect.objectContaining({ of: "team", by: people.sam.name, index: 0 })]);
    expect(body.reading.points.flatMap((p) => p.unsure)).toEqual([]);
    expect(prompts[0]).not.toContain("38,000");
    expect(await kept()).toEqual(was);
    expect(await calls()).toBe(before + 1);
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "meetings_summarize", memberId: dana, matterId: SEED.matters.contractDispute, costUsd: 0, outcome: "ok" });
  });
});

describe("asking about a meeting", () => {
  it("is answered from the shared notes, and kept in the asker's private ones once the firm's records were given with them", async () => {
    as("dana");
    const { body } = await ask("spector", meetings.conference, LEFT);
    expect(body).toMatchObject({ keep: "private", filed: true, reading: { status: "answered", points: [{ from: [{ of: "mine" }] }, { from: [{ of: "team" }] }] } });
    // With none, everyone who opens the meeting could read all it rests on, unless it follows an answer that was given some.
    const cutoff = question("When is the cutoff?");
    expect((await ask("spector", meetings.unfiled, cutoff)).body).toMatchObject({ keep: "matter", filed: false });
    expect((await ask("spector", meetings.unfiled, { ...cutoff, earlier: [{ question: "And our rate?", answer: "$450 per hour." }] })).body).toMatchObject({ keep: "private", filed: false });
  });

  it("links the firm's records on the meeting's matter, and doesn't read this meeting as one of them", async () => {
    as("sam");
    const { body } = await ask("spector", meetings.conference, RATE);
    expect(body).toMatchObject({ filed: true, notRead: [], reading: { status: "answered", points: [{ from: [], unsure: [], records: [{ kind: "agreement", href: expect.stringMatching(/^\/agreements\//) }] }] } });
    expect(prompts[0]!.match(/do we cave/g)).toHaveLength(1);
  });

  it("says when neither has it, and can be asked before anything is typed", async () => {
    as("dana");
    expect((await ask("spector", meetings.conference, question("What did the judge say about sanctions?"))).body.reading).toEqual({ status: "not_noted" });
    expect((await ask("spector", meetings.blank, RATE)).body.reading).toMatchObject({ status: "answered" });
    expect((await ask("spector", meetings.blank, SUMMARY)).body.reading).toEqual({ status: "empty" });
  });
});

describe("a question that names a client who declined AI use", () => {
  const NAMES = question("Is this what Ridgeway Holdings LLC asked for?");
  beforeEach(async () => {
    await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.ridgeway]);
  });
  afterEach(async () => {
    await server("update public.clients set ai_consent = null where id = $1", [SEED.clients.ridgeway]);
  });

  it("isn't asked, and says whom, so the name can be taken out", async () => {
    as("dana");
    const before = await calls();
    expect(await ask("spector", meetings.conference, NAMES)).toMatchObject({ status: 403, body: { error: namesDeclinedCopy("Ridgeway Holdings LLC") } });
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
  });

  it("is left out of what goes with the next one, which says so", async () => {
    as("dana");
    const cutoff = { ...question("When is the cutoff?"), earlier: [{ question: NAMES.question, answer: "The notes don't say." }] };
    expect((await ask("spector", meetings.unfiled, cutoff)).body).toMatchObject({ keep: "matter", notRead: [EARLIER_LEFT_OUT] });
    expect(prompts[0]).not.toContain("Ridgeway");
  });
});

describe("a private note", () => {
  it("is in nothing that's asked for, by its own author or anyone else", async () => {
    for (const who of ["dana", "sam", "priya"] as const) {
      as(who);
      for (const [route, body] of [...EACH, ["spector", question("What would we settle for?")], ["spector", LEFT]] as const) await ask(route, meetings.conference, body);
    }
    expect(prompts).toHaveLength(15);
    expect(prompts.join()).toContain("Coastline wants a mediator.");
    for (const words of ["38,000", "carrier"]) expect(prompts.join()).not.toContain(words);
  });
});

describe("finding tasks", () => {
  it("offers each with its words, whose it is, the one colleague by that name and the day counted from the meeting's", async () => {
    as("dana");
    const was = await kept();
    const { body } = await ask<MeetingTasks>("tasks", meetings.conference);
    if (body.status !== "found") throw new Error("none found");
    expect(body).toMatchObject({
      dropped: 0,
      items: [
        { text: "Send the signed delivery receipts", words: "Marcus will send us the signed delivery receipts by Friday.", who: "Marcus", owner: null, whose: "client", due: { words: "by Friday", day: "2026-12-11" } },
        { text: "Serve the amended disclosures", words: "Sam to serve the amended disclosures by January 15.", who: "Sam", owner: { id: sam }, whose: "firm", due: { words: "by January 15", day: "2027-01-15" } },
      ],
    });
    expect(prompts[0]).not.toContain("38,000");
    expect(await kept()).toEqual(was);
  });

  it("names nobody at the firm when a guest at the meeting has that name too", async () => {
    as("dana");
    const guest = await server<{ id: string }>(
      "insert into public.meeting_participants (session_id, workspace_id, guest_name, added_by) values ($1, $2, 'Sam Lee', $3) returning id",
      [meetings.conference, SEED.firmId, dana],
    );
    try {
      const { body } = await ask<MeetingTasks>("tasks", meetings.conference);
      expect(body).toMatchObject({ items: [{ owner: null }, { text: "Serve the amended disclosures", who: "Sam", owner: null }] });
    } finally {
      await server("delete from public.meeting_participants where id = $1", [guest[0]!.id]);
    }
  });

  it("finds none in a meeting nobody has written about, without a call", async () => {
    as("dana");
    expect((await ask<MeetingTasks>("tasks", meetings.blank)).body).toEqual({ status: "empty" });
    expect(prompts).toEqual([]);
  });
});

describe("drafting the recap", () => {
  it("is given no private note, nor the firm's title or filing, says what it kept out, and saves nothing", async () => {
    as("dana");
    const was = await kept();
    const { body } = await ask<RecapDraft>("recap", meetings.conference);
    expect(body).toMatchObject({ status: "drafted", unsure: [], leftOut: ["Internal: our delay claim is thin without the receipts."] });
    expect((body as { text: string }).text).toContain("We will serve the amended disclosures by January 15.");
    for (const word of ["38,000", "do we cave", "Filed to"]) expect(prompts[0]).not.toContain(word);
    expect(await kept()).toEqual(was);
  });

  it("isn't written for a meeting that's filed with nobody", async () => {
    as("dana");
    expect(await ask("recap", meetings.unfiled)).toMatchObject({ status: 409, body: { error: expect.stringContaining("File the meeting first") } });
    expect(prompts).toEqual([]);
  });
});

describe("what stops all three", () => {
  it.each(EACH)("%s: a meeting behind a wall is as absent as one that isn't there", async (route, body) => {
    const before = await calls();
    as("priya");
    const walled = await ask(route, meetings.ridgeway, body);
    expect(walled.status).toBe(404);
    expect(await ask(route, randomUUID(), body)).toEqual(walled);
    expect(await ask(route, "conference", body)).toEqual(walled);
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
  });

  it.each(EACH)("%s: the client said no to AI use", async (route, body) => {
    const consent = (value: boolean | null) => server("update public.clients set ai_consent = $2 where id = $1", [SEED.clients.bellhaven, value]);
    const before = await calls();
    as("dana");
    try {
      await consent(false);
      expect(await ask(route, meetings.conference, body)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      expect(prompts).toEqual([]);
      expect(await calls()).toBe(before);
    } finally {
      await consent(null);
    }
  });

  it("someone at the meeting said no to AI use, until they take it back", async () => {
    const id = await meeting("With Marcus", { client: SEED.clients.bellhaven, matter: SEED.matters.contractDispute });
    await note(id, dana, "matter", ["Judge set the discovery cutoff for March 12."]);
    const [marcus] = await server<{ id: string }>("insert into public.meeting_participants (session_id, workspace_id, guest_name, added_by) values ($1, $2, 'Marcus Hale', $3) returning id", [id, SEED.firmId, dana]);
    const says = (decision: string, ago: string) =>
      db.asMember(dana, (q) =>
        q.query("insert into public.meeting_consents (participant_id, workspace_id, purpose, decision, decided_at, notice_version) values ($1, $2, 'ai_use', $3, now() - $4::interval, '2026-12')", [marcus!.id, SEED.firmId, decision, ago]),
      );
    as("sam");
    for (const [route, body] of EACH) expect((await ask(route, id, body)).status).toBe(200);
    prompts.length = 0;
    const before = await calls();
    await says("refused", "2 hours");
    for (const [route, body] of [...EACH, ["spector", RATE]] as const) expect(await ask(route, id, body)).toMatchObject({ status: 403, body: { error: expect.stringMatching(/^Marcus Hale said no to AI use/) } });
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
    await says("granted", "1 hour");
    expect((await ask("spector", id, SUMMARY)).status).toBe(200);
  });

  it.each(EACH)("%s: signed out, another site, the switch, the day's limit, or a body it can't read", async (route, body) => {
    const before = await calls();
    expect((await ask(route, meetings.conference, body)).status).toBe(401);
    as("dana");
    expect((await ask(route, meetings.conference, body, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await ask(route, meetings.conference, { ...body, as: "sam" })).status).toBe(400);
    vi.stubEnv("SPECTOR_CHAT_DAILY_LIMIT", "0");
    const limited = await ask(route, meetings.conference, body);
    if (limited.status !== 200) expect(limited.body.error).toBe(AI_LIMIT_COPY);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await ask(route, meetings.conference, body)).status).toBe(404);
    expect(await calls()).toBe(before + (limited.status === 200 ? 1 : 0));
  });

  it("refuses a question that's blank or too long, and says when there's no recording for one", async () => {
    as("dana");
    for (const q of [" ", "x".repeat(2_001)]) expect((await ask("spector", meetings.conference, question(q))).status).toBe(400);
    expect(await ask("spector", meetings.conference, question("What colour is it?"))).toMatchObject({ status: 422, body: { error: AI_NO_RECORDING_COPY } });
  });
});
