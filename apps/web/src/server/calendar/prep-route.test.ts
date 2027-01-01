import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { PrepAnswer } from "@spector/core";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";
import { AI_LIMIT_COPY } from "../ai/run";

/** Matters are numbered by the year they are opened in. */
const YEAR = new Date().getUTCFullYear();

/**
 * The prep brief's route (/api/calendar/prep), against a local Postgres with the real migrations and the seeded firm,
 * answering from recordings: never a paid call. Dana owns the firm; Sam is an attorney in it; Priya is walled off
 * Ridgeway. What's kept of an answer is proven in packages/brain/src/features/calendar/prep.test.ts.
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
    calendarFixtureModel: () => {
      const model = actual.calendarFixtureModel();
      const generate = model.generate.bind(model);
      model.generate = (req) => {
        prompts.push(actual.userText(req.user));
        return generate(req);
      };
      return model;
    },
  };
});
const { POST } = await import("@/app/api/calendar/prep/route");

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute } = SEED.matters;
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const ask = async (body: unknown, headers: Record<string, string> = { origin: ORIGIN }, signal?: AbortSignal) => {
  const res = await POST(new Request(`${ORIGIN}/api/calendar/prep`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body), ...(signal ? { signal } : {}) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Partial<PrepAnswer> & { error?: string } };
};
const idOf = async (title: string) => (await server<{ id: string }>("select id from public.events where title = $1 and series_id is null order by starts_at limit 1", [title]))[0]!.id;
const prep = async (title: string, at: string | null = null) => ask({ id: await idOf(title), at });
/** Everyone's calls, not only the asker's: that nothing was read is said of all of them. */
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose = 'calendar_prep'"))[0]!.n);
const HEARING = "Hearing: summary judgment";
const change = async (title: string, set: string, value: unknown, run: () => Promise<void>) => {
  const id = await idOf(title);
  const [was] = await server<{ was: unknown }>(`select ${set} as was from public.events where id = $1`, [id]);
  await server(`update public.events set ${set} = $2 where id = $1`, [id, value]);
  try {
    await run();
  } finally {
    await server(`update public.events set ${set} = $2 where id = $1`, [id, was!.was]);
  }
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-prep-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), sam: await row(sam), priya: await row(priya) };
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
  await server("update public.clients set ai_consent = null where workspace_id = $1", [SEED.firmId]);
});

describe("a hearing's prep brief", () => {
  it("says what's at stake, what's open and what to bring, each from a record, and is logged as the asker's", async () => {
    as("dana");
    const before = await calls();
    const { status, cache, body } = await prep(HEARING);
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    if (body.prep?.status !== "answered") throw new Error(`no brief: ${JSON.stringify(body)}`);
    expect(body.prep.points.map((p) => p.part)).toEqual(["stake", "issues", "issues", "bring", "bring"]);
    expect(body.prep.points.every((p) => p.records.length > 0)).toBe(true);
    expect(body.prep.points.flatMap((p) => p.unsure)).toEqual([]);
    expect(body.prep.points[0]!.records).toEqual([{ kind: "document", title: "Demand letter to Coastline Freight", of: `Matter ${YEAR}-0001 Bellhaven contract dispute`, href: expect.stringMatching(/^\/docs\//) }]);
    expect(await calls()).toBe(before + 1);
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "calendar_prep", memberId: dana, matterId: contractDispute, costUsd: 0, outcome: "ok" });
  });

  it("gives the model the event once, first and whole, with its court, and not what's owed", async () => {
    as("dana");
    await prep(HEARING);
    const given = prompts[0]!;
    expect(given).toMatch(/<record n="0" kind="event" title="Hearing: summary judgment"[^>]*>Kind: hearing\. When: [^<]*Date: \w+ \d{1,2}, \d{4}\. Where: Courthouse, Room 412\. Court: [^<]*Judge: [^<]*Organized by: Dana Okafor\./);
    expect(given.match(/title="Hearing: summary judgment"/g)).toHaveLength(1);
    expect(given).toContain('<this_event n="0"/>');
    expect(given).toContain("the March emails likely satisfy it");
    expect(given).not.toContain('kind="invoice"');
    // Another matter of the same client is no part of it.
    expect(given).not.toContain("Lease amendment: execution call");
    // A meeting's has what the client owes.
    await prep("Mediation: Bellhaven and Coastline");
    expect(prompts[1]).toContain('kind="invoice"');
  });

  it("brings in nobody else a title names", async () => {
    as("dana");
    await change(HEARING, "description", "Compare with what we did for Ridgeway Holdings.", async () => {
      await prep(HEARING);
    });
    expect(prompts[0]).toContain("Compare with what we did for Ridgeway Holdings.");
    expect(prompts[0]).not.toMatch(/of="(?:Client Ridgeway|Matter \d{4}-0003)/);
  });

  it("is one meeting's of a series", async () => {
    as("dana");
    const id = await idOf("Bellhaven: week in review");
    const [, second] = await server<{ at: string }>("select to_char(generate_series(starts_at, starts_at + interval '21 days', interval '7 days') at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as at from public.events where id = $1 order by 1 offset 1", [id]);
    const { status } = await ask({ id, at: second!.at });
    expect(status).toBe(200);
    expect(prompts[0]).toMatch(/<record n="0" kind="event" title="Bellhaven: week in review"/);
    // The one that was pressed, by its own date.
    const day = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "America/New_York" }).format(new Date(second!.at));
    expect(prompts[0]).toContain(`Date: ${day}.`);
    expect((await ask({ id, at: "2020-01-01T00:00:00.000Z" })).status).toBe(404);
  });

  it("says when the client was last spoken to, and gives the model what was said", async () => {
    as("dana");
    const [call] = await server<{ id: string }>(
      `insert into public.activities (workspace_id, client_id, matter_id, kind, outcome, body, occurred_at, created_by)
       values ($1, $2, $3, 'call', 'connected', 'Marcus asked who will testify.', now() - interval '1 hour', $4) returning id`,
      [SEED.firmId, bellhaven, contractDispute, dana],
    );
    try {
      const { body } = await prep(HEARING);
      expect(body.lastContact).toMatchObject({ how: "a call", day: expect.stringMatching(/^\w+ \d{1,2}, \d{4}$/) });
      expect(prompts[0]).toContain("<last_contact");
      expect(prompts[0]).toContain("Marcus asked who will testify.");
    } finally {
      await server("delete from public.activities where id = $1", [call!.id]);
    }
  });

  it("reads its notes to the end, however long they are", async () => {
    as("dana");
    await change(HEARING, "description", `${"Go through the shipping records again. ".repeat(240)}Bring the signed delivery log.`, async () => {
      await prep(HEARING);
    });
    expect(prompts[0]).toContain("Bring the signed delivery log.");
  });

  it("reads a client's own records when it's on no matter", async () => {
    as("dana");
    const { status } = await prep("Bellhaven: new vessel supply contract");
    expect(status).toBe(200);
    expect(prompts[0]).toContain('of="Client Bellhaven Marine Supply Inc."');
  });
});

describe("what it doesn't do", () => {
  it("is off, foreign, signed out or badly asked without reading anything", async () => {
    const id = await idOf(HEARING);
    as("dana");
    expect((await ask({ id, at: null }, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await ask({ id: "x", at: null })).status).toBe(400);
    expect((await ask({ id })).status).toBe(400);
    member = null;
    expect((await ask({ id, at: null })).status).toBe(401);
    as("dana");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    vi.stubEnv("SPECTOR_AI_FEATURES", "");
    expect((await ask({ id, at: null })).status).toBe(404);
    expect(prompts).toEqual([]);
  });

  it("says the same of an event behind a wall, somebody's private one, a deadline and one that isn't there", async () => {
    const before = await calls();
    as("priya");
    const walled = await prep("Ridgeway closing call");
    as("dana");
    const others = [await prep("Bellhaven: settlement authority"), await prep("Expert disclosure due"), await ask({ id: "5eed0000-0000-4000-8000-00000000ffff", at: null })];
    for (const { status, body } of [walled, ...others]) expect([status, body]).toEqual([404, { error: "That event can't be found." }]);
    as("sam");
    expect((await prep("Bellhaven: settlement authority")).status).toBe(200);
    expect(prompts).toHaveLength(1);
    expect(await calls()).toBe(before + 1);
  });

  it("says so of an event on no client or matter", async () => {
    as("dana");
    const id = await idOf("Bellhaven: new vessel supply contract");
    await server("update public.events set client_id = null where id = $1", [id]);
    try {
      const { status, body } = await ask({ id, at: null });
      expect([status, body.error]).toEqual([422, expect.stringContaining("isn't on a client or a matter")]);
    } finally {
      await server("update public.events set client_id = $2 where id = $1", [id, bellhaven]);
    }
    expect(prompts).toEqual([]);
  });

  it("reads nothing of a client who said no, nor an event that names one", async () => {
    as("dana");
    const before = await calls();
    await server("update public.clients set ai_consent = false where id = $1", [bellhaven]);
    const no = await prep(HEARING);
    expect([no.status, no.body.error]).toEqual([403, AI_DECLINED_COPY]);
    await server("update public.clients set ai_consent = null where id = $1", [bellhaven]);
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    await change(HEARING, "description", "Ask about the Ridgeway Holdings LLC purchase too.", async () => {
      const { status, body } = await prep(HEARING);
      expect([status, body.error]).toEqual([403, expect.stringContaining("Ridgeway Holdings LLC, a client who declined AI use")]);
    });
    // By the name people say, too.
    await change(HEARING, "description", "Call with Ridgeway about the lease first.", async () => {
      expect((await prep(HEARING)).status).toBe(403);
    });
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
  });

  it("stops at the person's daily limit, and when they stop it", async () => {
    as("dana");
    limit.refused = { status: 429 };
    const over = await prep(HEARING);
    expect([over.status, over.body.error]).toEqual([429, AI_LIMIT_COPY]);
    limit.refused = null;
    const stopped = new AbortController();
    stopped.abort();
    expect((await ask({ id: await idOf(HEARING), at: null }, { origin: ORIGIN }, stopped.signal)).status).toBe(499);
    expect(prompts).toEqual([]);
  });

  it("changes nothing", async () => {
    as("dana");
    const kept = () => server("select (select count(*) from public.events) as events, (select max(updated_at)::text from public.events) as changed, (select count(*) from public.tasks) as tasks, (select count(*) from public.activities) as activities, (select count(*) from public.meeting_sessions) as meetings");
    const was = await kept();
    await prep(HEARING);
    expect(await kept()).toEqual(was);
  });
});
