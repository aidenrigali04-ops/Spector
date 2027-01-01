import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addDays, zonedParts, type MyWeekRead, type WeekPrepAnswer } from "@spector/core";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_LIMIT_COPY } from "../ai/run";

/**
 * My week (/api/calendar/week), against a local Postgres with the real migrations and the seeded firm: what's read of
 * somebody's own week, and what needs preparing in it, answering from recordings and never a paid call. Dana owns the
 * firm; Sam is an attorney in it; Priya is walled off Ridgeway. It's read on Monday morning of the seeded week. What's
 * worked out of a read is proven in packages/core/src/calendar/my-week.test.ts, and what's kept of an answer in
 * packages/brain/src/features/calendar/week.test.ts.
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
const { GET, POST } = await import("@/app/api/calendar/week/route");

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const NY = "America/New_York";
let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
/** The Monday of the seeded week, and the one after. */
let monday: string;
let next: string;
const as = (who: keyof typeof people) => {
  member = people[who];
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const week = async (date: string) => {
  const res = await GET(new Request(`${ORIGIN}/api/calendar/week?date=${date}`));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as MyWeekRead & { error?: string } };
};
const ask = async (body: unknown, headers: Record<string, string> = { origin: ORIGIN }, signal?: AbortSignal) => {
  const res = await POST(new Request(`${ORIGIN}/api/calendar/week`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body), ...(signal ? { signal } : {}) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as WeekPrepAnswer & { error?: string } };
};
const items = ({ body }: Awaited<ReturnType<typeof ask>>) => {
  if (body.prep?.status !== "answered") throw new Error(JSON.stringify(body));
  return body.prep.items;
};
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose = 'calendar_week'"))[0]!.n);
const task = async (title: string, over: { assignee?: string; matter?: string | null; client?: string; due: string; done?: boolean }) =>
  (
    await server<{ id: string }>(
      `insert into public.tasks (workspace_id, client_id, matter_id, title, due_at, assignee_id, created_by, completed_at, completed_by)
       values ($1, $2, $3, $4, $5, $6, $7, case when $8 then now() end, case when $8 then $7::uuid end) returning id`,
      [SEED.firmId, over.client ?? bellhaven, over.matter === undefined ? contractDispute : over.matter, title, over.due, over.assignee ?? dana, dana, over.done ?? false],
    )
  )[0]!.id;
/** An event's columns while `run` runs. */
const changed = async (title: string, set: Record<string, unknown>, run: () => Promise<void>) => {
  const [{ id }] = (await server<{ id: string }>("select id from public.events where title = $1 and series_id is null order by abs(extract(epoch from (coalesce(starts_at, start_date::timestamptz) - $2::timestamptz))) limit 1", [title, `${next}T15:00:00Z`])) as [{ id: string }];
  const keys = Object.keys(set);
  const [was] = await server<Record<string, unknown>>(`select ${keys.join(", ")} from public.events where id = $1`, [id]);
  const put = (values: Record<string, unknown>) => server(`update public.events set ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1`, [id, ...keys.map((k) => values[k])]);
  await put(set);
  try {
    await run();
  } finally {
    await put(was!);
  }
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-my-week-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), sam: await row(sam), priya: await row(priya) };
  const [first] = await server<{ at: string }>("select min(starts_at) as at from public.events where title = 'Lease amendment review'");
  monday = zonedParts(new Date(first!.at), NY).date;
  next = addDays(monday, 7);
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  prompts.length = 0;
  limit.refused = null;
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${monday}T12:00:00Z`) });
  as("dana");
});
afterEach(async () => {
  vi.useRealTimers();
  member = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await server("delete from public.tasks where workspace_id = $1", [SEED.firmId]);
  await server("delete from public.calendar_list where workspace_id = $1", [SEED.firmId]);
  await server("update public.clients set ai_consent = null where workspace_id = $1", [SEED.firmId]);
});

describe("somebody's own week", () => {
  it("has their deadlines, where they're booked twice and what they haven't answered, and nobody else's", async () => {
    const { status, cache, body } = await week(monday);
    expect([status, cache]).toEqual([200, "private, no-store"]);
    expect(body.week.days).toHaveLength(7);
    expect(body.week.deadlines.map((d) => [d.title, d.day, d.backup, d.overdue])).toEqual([["Reply papers due: motion to compel", monday, true, false]]);
    // Tuesday's deposition is Sam's: Dana isn't at it, so lunch over it is no clash of hers.
    expect(body.week.clashes.map((c) => c.events.map((e) => [e.title, e.unanswered]))).toEqual([
      [["Ridgeway diligence review", false], ["Bellhaven: insurance coverage", false]],
      [["Lease negotiation with Harbor Point Properties", true], ["Ridgeway board call", false]],
    ]);
    as("sam");
    const his = (await week(monday)).body.week;
    expect(his.deadlines.map((d) => [d.title, d.backup])).toEqual([["Reply papers due: motion to compel", false]]);
    expect(JSON.stringify(his)).not.toContain("Ridgeway diligence review");
  });

  it("is theirs whichever calendars they show, and has no colleague's private event in it", async () => {
    const all = (await week(monday)).body;
    for (const calendar of ["me", "deadlines", "tasks"]) await server("insert into public.calendar_list (user_id, workspace_id, calendar, shown) values ($1, $2, $3, false)", [dana, SEED.firmId, calendar]);
    await server("insert into public.calendar_list (user_id, workspace_id, calendar, shown) values ($1, $2, $3, true)", [dana, SEED.firmId, `member:${sam}`]);
    const hidden = (await week(monday)).body;
    expect(hidden).toEqual(all);
    expect(JSON.stringify(hidden)).not.toContain("settlement authority");
  });

  it("has what's late of theirs in this week alone, and their open tasks", async () => {
    await task("Send the deposition notice", { due: `${addDays(monday, -4)}T17:00:00Z` });
    await task("Mark the exhibits", { due: `${addDays(monday, 2)}T17:00:00Z` });
    await task("Done already", { due: `${addDays(monday, 2)}T17:00:00Z`, done: true });
    await task("Sam's own", { due: `${addDays(monday, 2)}T17:00:00Z`, assignee: sam });
    await changed("Expert disclosure due", { start_date: addDays(monday, -3), end_date: addDays(monday, -2) }, async () => {
      const { week: now } = (await week(monday)).body;
      expect(now.tasks.map((t) => [t.title, t.overdue, t.matter?.name])).toEqual([
        ["Send the deposition notice", true, "Bellhaven contract dispute"],
        ["Mark the exhibits", false, "Bellhaven contract dispute"],
      ]);
      expect(now.deadlines.map((d) => [d.title, d.overdue])).toEqual([
        ["Expert disclosure due", true],
        ["Reply papers due: motion to compel", false],
      ]);
      const { week: later } = (await week(next)).body;
      expect(later.tasks).toEqual([]);
      expect(later.deadlines.map((d) => d.title)).toEqual(["Ridgeway: HSR filing due"]);
    });
  });

  it("says when a deadline's date isn't confirmed, in the week and late, and lists one that runs on once", async () => {
    const of = async (date: string) => (await week(date)).body.week.deadlines.map((d) => [d.title, d.unverified]);
    const [title, reply] = ["Expert disclosure due", ["Reply papers due: motion to compel", "pending"]];
    await changed(title, { critical: true }, async () => expect(await of(next)).toContainEqual([title, "pending"]));
    await changed(title, { critical: true, start_date: addDays(monday, -3), end_date: addDays(monday, -2) }, async () => expect(await of(monday)).toEqual([[title, "pending"], reply]));
    // From before this week into it, and from this week into the next.
    await changed(title, { start_date: addDays(monday, -3), end_date: addDays(monday, 2) }, async () => expect((await of(monday)).map(([t]) => t)).toEqual([title, reply[0]]));
    await changed(title, { start_date: addDays(monday, 3), end_date: addDays(next, 2) }, async () => {
      expect((await of(monday)).map(([t]) => t)).toEqual([reply[0], title]);
      expect((await of(next)).map(([t]) => t)).toEqual(["Ridgeway: HSR filing due"]);
    });
    // Typed, and nobody ticked it critical.
    await changed(title, { critical: false }, async () => expect(await of(next)).toContainEqual([title, null]));
  });

  it("counts an all-day event as the whole of its day", async () => {
    await changed("Mediation: Bellhaven and Coastline", { all_day: true, starts_at: null, ends_at: null, start_date: addDays(next, 1), end_date: addDays(next, 2) }, async () => {
      const { clashes, full } = (await week(next)).body.week;
      const day = clashes.filter((c) => c.events.some((e) => e.title.startsWith("Mediation")));
      expect(day.map((c) => [c.day, c.to])).toEqual([[addDays(next, 1), addDays(next, 1)]]);
      expect(day[0]!.events.map((e) => e.title)).toContain("Deposition of Coastline's CFO");
      expect(full.map((f) => f.day)).toContain(addDays(next, 1));
    });
  });

  it("says nothing of a walled matter to someone outside it", async () => {
    // Hers from before the wall went up: on her list, and not hers to read.
    await task("Ridgeway: call the seller's counsel", { due: `${addDays(next, 1)}T17:00:00Z`, assignee: priya, matter: ridgewayAcquisition, client: ridgeway });
    await task("Check the lease dates", { due: `${addDays(next, 1)}T17:00:00Z`, assignee: priya, matter: leaseRenewal });
    as("priya");
    const { body } = await week(next);
    expect(body.week.tasks.map((t) => t.title)).toEqual(["Check the lease dates"]);
    expect(JSON.stringify(body)).not.toContain("Ridgeway");
  });

  it("names what's ahead only where Spector can be asked, once for a series, without what's over or declined", async () => {
    const { ahead } = (await week(next)).body;
    expect(ahead!.map((e) => [e.title, e.day])).toEqual([
      ["Bellhaven dispute: weekly check-in", next],
      ["Deposition of Coastline's CFO", addDays(next, 1)],
      ["Ridgeway: signing prep", addDays(next, 2)],
      ["Lease amendment: execution call", addDays(next, 3)],
      ["Mediation: Bellhaven and Coastline", addDays(next, 4)],
      ["Bellhaven: week in review", addDays(next, 4)],
    ]);
    expect(ahead!.at(-1)!.at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(ahead![0]!.at).toBeNull();
    vi.setSystemTime(new Date(`${addDays(monday, 3)}T17:00:00Z`));
    expect((await week(monday)).body.ahead!.map((e) => e.title)).toEqual(["Settlement conference", "Bellhaven: week in review"]);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    vi.stubEnv("SPECTOR_AI_FEATURES", "");
    const off = (await week(next)).body;
    expect(off.ahead).toBeNull();
    expect(off.week.deadlines.length).toBeGreaterThan(0);
  });

  it("names a series that meets every day once, by its next time", async () => {
    await changed("Bellhaven: week in review", { recurrence: "FREQ=DAILY" }, async () => {
      const { ahead } = (await week(next)).body;
      const reviews = ahead!.filter((e) => e.title === "Bellhaven: week in review");
      expect(reviews.map((e) => e.day)).toEqual([addDays(next, -1)]);
      expect(reviews[0]!.at!.slice(0, 10)).toBe(addDays(next, -1));
    });
  });

  it("is for someone signed in, and a day that is one", async () => {
    expect((await week("2026-02-30")).status).toBe(400);
    expect((await week("")).status).toBe(400);
    member = null;
    expect((await week(monday)).status).toBe(401);
  });
});

describe("what needs preparing in it", () => {
  it("says what's open before each event from its own client's records, and is logged as the asker's", async () => {
    await task("Print the exhibit binders", { due: `${next}T17:00:00Z` });
    const before = await calls();
    const got = await ask({ date: next });
    expect([got.status, got.cache]).toEqual([200, "private, no-store"]);
    expect(items(got).map((i) => [i.event.title, i.records.map((r) => r.title), i.unsure])).toEqual([
      ["Bellhaven dispute: weekly check-in", ["Print the exhibit binders"], []],
      ["Deposition of Coastline's CFO", ["Print the exhibit binders"], []],
      ["Ridgeway: signing prep", ["Ridgeway: HSR filing due"], []],
      ["Mediation: Bellhaven and Coastline", ["Expert disclosure due"], []],
      ["Bellhaven: week in review", ["Print the exhibit binders"], []],
    ]);
    expect(await calls()).toBe(before + 1);
    // Several matters were read, so the log names none.
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "calendar_week", memberId: dana, matterId: null, costUsd: 0, outcome: "ok" });
  });

  it("gives the model the events ahead first, once each, and only what may be open", async () => {
    await ask({ date: next });
    const given = prompts[0]!;
    expect(given.match(/<ahead n="\d+"\/>/g)).toHaveLength(6);
    expect(given).toMatch(/<record n="1" kind="event" title="Deposition of Coastline's CFO" of="Matter 2026-0001 Bellhaven contract dispute">Kind: deposition\./);
    expect(given.match(/title="Mediation: Bellhaven and Coastline"/g)).toHaveLength(1);
    const kinds = new Set([...given.matchAll(/ kind="(\w+)"/g)].map((m) => m[1]));
    expect([...kinds].filter((k) => !["event", "task", "waiting", "promise", "offer"].includes(k!))).toEqual([]);
    for (const id of [bellhaven, ridgeway, contractDispute, leaseRenewal, ridgewayAcquisition]) expect(given).not.toContain(id);
  });

  it("keeps each client's own when two have a task word for word the same", async () => {
    await task("Confirm the time", { due: `${next}T17:00:00Z` });
    await task("Confirm the time", { due: `${next}T17:00:00Z`, matter: ridgewayAcquisition, client: ridgeway });
    const got = await ask({ date: next });
    expect([...prompts[0]!.matchAll(/kind="task" title="Confirm the time" of="([^"]*)"/g)].map((m) => m[1]).toSorted()).toEqual(["Matter 2026-0001 Bellhaven contract dispute", "Matter 2026-0003 Ridgeway acquisition review"]);
    for (const { records, event } of items(got)) if (event.title.startsWith("Bellhaven")) expect(records.map((r) => r.of)).toEqual(["Matter 2026-0001 Bellhaven contract dispute"]);
  });

  it("keeps each matter's own when one client has the same task on two", async () => {
    await task("Print the exhibits", { due: `${next}T17:00:00Z` });
    await task("Print the exhibits", { due: `${next}T17:00:00Z`, matter: leaseRenewal });
    const got = await ask({ date: next });
    expect([...prompts[0]!.matchAll(/kind="task" title="Print the exhibits" of="Matter (\S+)/g)].map((m) => m[1]).toSorted()).toEqual(["2026-0001", "2026-0002"]);
    expect(items(got).filter((i) => i.records.some((x) => x.title === "Print the exhibits")).map((i) => i.event.title)).toContain("Lease amendment: execution call");
  });

  it("reads hearings and depositions first when there are more than it reads at once, and says which it left", async () => {
    const { status, body } = await ask({ date: monday });
    expect(status).toBe(200);
    const read = [...prompts[0]!.matchAll(/<ahead n="(\d+)"\/>/g)].map((m) => prompts[0]!.match(new RegExp(`<record n="${m[1]}" kind="event" title="([^"]*)"`))![1]);
    expect(read).toHaveLength(6);
    expect(read).toEqual(expect.arrayContaining(["Hearing: motion to compel", "Settlement conference"]));
    expect(body.notRead.join(" ")).toMatch(/Spector reads for 6 events at once, so it didn't look at “/);
  });

  it("reads no wall's other side, and nobody else's private event", async () => {
    as("priya");
    const { status } = await ask({ date: monday });
    expect(status).toBe(200);
    expect(prompts[0]).not.toContain("Ridgeway");
    expect(prompts[0]).not.toContain("settlement authority");
  });

  it("leaves out a client who said no, and an event that names one, and says so", async () => {
    await server("update public.clients set ai_consent = false where id = $1", [ridgeway]);
    await changed("Mediation: Bellhaven and Coastline", { description: "Ask about the Ridgeway purchase first." }, async () => {
      const { status, body } = await ask({ date: next });
      expect(status).toBe(200);
      expect(body.notRead).toEqual(
        expect.arrayContaining(["Ridgeway Holdings LLC declined AI use, so Spector didn't read what's on for them.", "“Mediation: Bellhaven and Coastline” names Ridgeway Holdings LLC, a client who declined AI use, so Spector didn't read it."]),
      );
      expect(prompts[0]).not.toContain("Ridgeway");
      expect(prompts[0]!.match(/<ahead /g)).toHaveLength(4);
    });
    // With everyone's no, nothing is asked at all.
    await server("update public.clients set ai_consent = false where workspace_id = $1", [SEED.firmId]);
    prompts.length = 0;
    const before = await calls();
    const none = await ask({ date: next });
    expect([none.status, none.body.prep]).toEqual([200, { status: "unread" }]);
    expect(none.body.notRead).toHaveLength(2);
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
  });

  it("reads long notes in their first part, and says so", async () => {
    await changed("Mediation: Bellhaven and Coastline", { description: `${"Go through the shipping records again. ".repeat(60)}Bring the signed delivery log.` }, async () => {
      const { body } = await ask({ date: next });
      expect(body.notRead).toContain("Long notes were read only in their first part: “Mediation: Bellhaven and Coastline”.");
      expect(prompts[0]).toContain("Go through the shipping records again.");
      expect(prompts[0]).not.toContain("Bring the signed delivery log.");
    });
  });

  it("is off, foreign, signed out, badly asked, over the limit or stopped without reading anything", async () => {
    const before = await calls();
    expect((await ask({ date: next }, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await ask({ date: "soon" })).status).toBe(400);
    expect((await ask({ date: next, view: "month" })).status).toBe(400);
    limit.refused = { status: 429 };
    const over = await ask({ date: next });
    expect([over.status, over.body.error]).toEqual([429, AI_LIMIT_COPY]);
    limit.refused = null;
    const stopped = new AbortController();
    stopped.abort();
    expect((await ask({ date: next }, { origin: ORIGIN }, stopped.signal)).status).toBe(499);
    member = null;
    expect((await ask({ date: next })).status).toBe(401);
    as("dana");
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    vi.stubEnv("SPECTOR_AI_FEATURES", "");
    expect((await ask({ date: next })).status).toBe(404);
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
  });

  it("changes nothing", async () => {
    const kept = () => server("select (select count(*) from public.events) as events, (select max(updated_at)::text from public.events) as changed, (select count(*) from public.tasks) as tasks, (select count(*) from public.activities) as activities");
    const was = await kept();
    await ask({ date: next });
    await week(next);
    expect(await kept()).toEqual(was);
  });
});
