import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { addDays, NO_SEARCH, timedAt, type EventSearch } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Searching the calendar, against a local Postgres with the seeded firm and its month of events. Dana owns the firm;
 * Sam is an attorney; Priya, a paralegal, is walled off the Ridgeway acquisition. What someone can't open is never a
 * result, whatever they type.
 */

vi.setConfig({ testTimeout: 20_000 });

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
let who: string = dana;
let visitor = false;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => (visitor ? null : { id: who }) }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({
    id: who,
    name: who,
    role: who === dana ? "owner" : who === sam ? "attorney" : "paralegal",
    firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" },
  }),
}));

const { recordEvents, searchEvents } = await import("@/server/calendar/search");
const actions = await import("./actions");
const { POST } = await import("@/app/api/calendar/search/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const NY = "America/New_York";
let dir: string;
let today: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const as = <T,>(person: string, fn: () => Promise<T>) => {
  who = person;
  return fn();
};
const find = (s: Partial<EventSearch>) => searchEvents({ ...NO_SEARCH, ...s });
/** Everything found, next first. */
const titles = async (s: Partial<EventSearch>) => {
  const found = await find(s);
  return [...found.upcoming, ...found.past].map((e) => e.title);
};
const at = (days: number, from: number, to: number) => timedAt(addDays(today, days), from * 60, to * 60, NY);
const made = async (title: string, when: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  const r = await actions.createEvent({ kind: "meeting", title, allDay: false, timeZone: NY, ...when, ...extra });
  if (!r.ok) throw new Error(r.message);
  return r.id;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-calendar-search-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  today = (await q<{ today: string }>("select to_char((now() at time zone 'America/New_York')::date, 'YYYY-MM-DD') as today"))[0]!.today;
}, 60_000);

beforeEach(() => {
  who = dana;
  visitor = false;
});

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("searchEvents", () => {
  it("finds an event by words from its title, guest, matter, client, place, court, judge and description, in any order", async () => {
    const title = "Hearing: motion to compel";
    for (const words of ["compel motion", "compel sam reyes", "compel contract dispute", "compel bellhaven", "compel marsh", "compel supreme", "shipping records argue", "COMPEL"]) {
      expect(await titles({ q: words }), words).toContain(title);
    }
    // Every word has to be there.
    expect(await titles({ q: "compel ridgeway" })).not.toContain(title);
    expect(await titles({ q: "whitaker" })).toContain("Deposition of Coastline's operations manager");
  });

  it("finds an event by its kind, and reads % and _ as themselves", async () => {
    expect(await titles({ q: "hearing settlement" })).toContain("Settlement conference");
    expect(await titles({ q: "100%" })).toEqual([]);
    expect(await titles({ q: "_" })).toEqual([]);
    await made("Fee split 50% review", at(40, 9, 10));
    expect(await titles({ q: "50%" })).toEqual(["Fee split 50% review"]);
  });

  it("ignores accents, in the words and in the event", async () => {
    await made("Call with José Álvarez", at(41, 9, 10));
    expect(await titles({ q: "jose alvarez" })).toEqual(["Call with José Álvarez"]);
    expect(await titles({ q: "JOSÉ" })).toEqual(["Call with José Álvarez"]);
  });

  it("looks on hidden calendars too, and says whose each event is", async () => {
    // Sam's calendar starts hidden for Dana.
    const found = await find({ q: "cfo ridgeway call" });
    expect([...found.upcoming, ...found.past]).toContainEqual(
      expect.objectContaining({
        title: "Call with Ridgeway's CFO",
        organizer: { id: sam, name: "Sam Reyes" },
        matter: { id: SEED.matters.ridgewayAcquisition, name: expect.any(String) },
      }),
    );
  });

  it("never finds what the person can't open: a walled matter's, someone's private one, or a deleted one", async () => {
    expect(await titles({ q: "ridgeway" })).toContain("Ridgeway diligence review");
    const hers = await as(priya, () => find({ q: "ridgeway" }));
    expect(hers).toMatchObject({ upcoming: [], past: [] });
    expect(await as(priya, () => titles({ q: "diligence" }))).toEqual([]);
    expect(await as(priya, () => titles({ calendar: `matter:${SEED.matters.ridgewayAcquisition}` }))).toEqual([]);
    expect(await as(priya, () => titles({ calendar: `member:${dana}` }))).not.toContain("Ridgeway diligence review");

    expect(await as(sam, () => titles({ q: "settlement authority" }))).toEqual(["Bellhaven: settlement authority"]);
    expect(await as(dana, () => titles({ q: "settlement authority" }))).toEqual([]);

    const gone = await made("Zephyr planning", at(42, 9, 10));
    expect(await titles({ q: "zephyr" })).toEqual(["Zephyr planning"]);
    await actions.deleteEvent(gone);
    expect(await titles({ q: "zephyr" })).toEqual([]);
  });

  it("lists what's coming soonest first, then what's over, latest first", async () => {
    const { upcoming, past } = await find({ calendar: "me" });
    const start = (e: (typeof upcoming)[number]) => e.startsAt ?? timedAt(e.startDate!, 0, 60, NY).startsAt;
    expect(upcoming.length).toBeGreaterThan(3);
    expect(past.length).toBeGreaterThan(3);
    expect(upcoming.map(start)).toEqual(upcoming.map(start).sort());
    expect(past.map(start)).toEqual(past.map(start).sort().reverse());
    for (const e of past) if (e.endsAt) expect(Date.parse(e.endsAt)).toBeLessThanOrEqual(Date.now());
    for (const e of upcoming) if (e.endsAt) expect(Date.parse(e.endsAt)).toBeGreaterThan(Date.now() - 60_000);
  });

  it("filters by kind, by whose and by matter, alone and together", async () => {
    const hearings = await find({ kind: "hearing" });
    expect(new Set([...hearings.upcoming, ...hearings.past].map((e) => e.kind))).toEqual(new Set(["hearing"]));
    // Sam organizes none of the hearings; he's a guest at two.
    const his = await titles({ kind: "hearing", calendar: `member:${sam}` });
    expect(his.sort()).toEqual(["Hearing: motion to compel", "Preliminary conference"]);
    const lease = await titles({ calendar: `matter:${SEED.matters.leaseRenewal}`, q: "harbor" });
    expect(lease).toContain("Lease negotiation with Harbor Point Properties");
    expect(lease).not.toContain("Hearing: motion to compel");
  });

  it("counts a deadline as its responsible and backup attorneys' own", async () => {
    await made("Reply brief due", {}, { kind: "deadline", allDay: true, startDate: addDays(today, 43), endDate: addDays(today, 44), responsibleId: sam, backupId: priya, rule: "CPLR 2214" });
    const mine = { calendar: "me" as const, q: "reply brief" };
    expect(await as(sam, () => titles(mine))).toEqual(["Reply brief due"]);
    expect(await as(priya, () => titles(mine))).toEqual(["Reply brief due"]);
    expect(await titles({ q: "cplr 2214 brief" })).toEqual(["Reply brief due"]);
  });

  it("counts a deadline on a matter whose team they're on as their own, as their Deadlines calendar does", async () => {
    const on = { matterId: SEED.matters.contractDispute };
    await made("Surreply due", {}, { ...on, kind: "deadline", allDay: true, startDate: addDays(today, 45), endDate: addDays(today, 46), responsibleId: dana, backupId: priya });
    await made("Surreply fee due", {}, { kind: "deadline", allDay: true, startDate: addDays(today, 47), endDate: addDays(today, 48), responsibleId: dana, backupId: priya });
    await made("Surreply planning", at(44, 9, 10), on);
    const mine = { calendar: "me" as const, q: "surreply" };
    expect(await as(sam, () => titles(mine))).toEqual(["Surreply due"]);
    expect(await as(sam, () => titles({ q: "surreply" }))).toEqual(["Surreply planning", "Surreply due", "Surreply fee due"]);
    // A colleague's calendar is what they're on themselves.
    expect(await titles({ calendar: `member:${sam}`, q: "surreply" })).toEqual([]);
  });

  it("keeps to the dates given, the first and the last day included", async () => {
    await made("Quill one", at(50, 9, 10));
    await made("Quill two", {}, { allDay: true, startDate: addDays(today, 52), endDate: addDays(today, 54) });
    const on = (from: number | null, to: number | null) =>
      titles({ q: "quill", from: from === null ? null : addDays(today, from), to: to === null ? null : addDays(today, to) });
    expect(await on(50, 52)).toEqual(["Quill one", "Quill two"]);
    expect(await on(51, null)).toEqual(["Quill two"]);
    expect(await on(null, 51)).toEqual(["Quill one"]);
    expect(await on(53, 53)).toEqual(["Quill two"]);
    expect(await on(54, 60)).toEqual([]);
  });

  it("lists a repeating event once, at its next time, with how it repeats", async () => {
    const id = await made("Marlow standup", at(-21, 10, 11), { recurrence: "FREQ=WEEKLY" });
    const { upcoming, past } = await find({ q: "marlow standup" });
    expect(past).toEqual([]);
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]).toMatchObject({ id, seriesId: id, repeats: expect.stringMatching(/^Weekly on /) });
    expect(Date.parse(upcoming[0]!.endsAt!)).toBeGreaterThan(Date.now());
    expect(upcoming[0]!.occurrence).toBe(upcoming[0]!.startsAt);
    // In a range of its own, its time there; in one between two of them, nothing.
    const then = await find({ q: "marlow standup", from: addDays(today, -15), to: addDays(today, -13) });
    expect(then).toMatchObject({ upcoming: [], past: [{ id, occurrence: at(-14, 10, 11).startsAt }] });
    expect(await titles({ q: "marlow standup", from: addDays(today, -13), to: addDays(today, -8) })).toEqual([]);
  });

  it("lists a series that's over under Past, at its last time", async () => {
    const id = await made("Marlow wrap-up", at(-21, 10, 11), { recurrence: "FREQ=WEEKLY;COUNT=2" });
    expect(await find({ q: "marlow wrap-up" })).toMatchObject({ upcoming: [], past: [{ id, occurrence: at(-14, 10, 11).startsAt }] });
  });

  it("lists an occurrence changed on its own by itself, and none that was deleted", async () => {
    const id = await made("Marlow clinic", at(7, 10, 11), { recurrence: "FREQ=WEEKLY;COUNT=2" });
    await actions.deleteEvent(id, undefined, { scope: "this", at: at(14, 10, 11).startsAt });
    await actions.moveEvent(id, at(8, 13, 14), { scope: "this", at: at(7, 10, 11).startsAt });
    const { upcoming, past } = await find({ q: "marlow clinic" });
    expect(past).toEqual([]);
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]).toMatchObject({ seriesId: id, occurrence: at(7, 10, 11).startsAt, startsAt: at(8, 13, 14).startsAt });
    expect(upcoming[0]!.id).not.toBe(id);
  });

  it("gives 50 of each, and says when there are more", async () => {
    expect(await find({ q: "bulk review" })).toMatchObject({ more: { upcoming: false, past: false } });
    await q(
      `insert into public.events (workspace_id, title, organizer_id, created_by, starts_at, ends_at, time_zone)
       select $1, 'Bulk review ' || n, $2, $2, now() + make_interval(days => n), now() + make_interval(days => n, hours => 1), 'America/New_York'
       from generate_series(1, 51) n`,
      [SEED.firmId, dana],
    );
    const found = await find({ q: "bulk review" });
    expect(found.upcoming).toHaveLength(50);
    expect(found.upcoming[0]!.title).toBe("Bulk review 1");
    expect(found.more).toEqual({ upcoming: true, past: false });
  });

  it("finds nothing for an empty search, rather than everything", async () => {
    expect(await find({})).toMatchObject({ upcoming: [], past: [] });
    expect(await find({ q: "   " })).toMatchObject({ upcoming: [], past: [] });
  });
});

describe("recordEvents (a client's or a matter's record)", () => {
  const { bellhaven, ridgeway } = SEED.clients;
  const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
  const listed = async (object: "client" | "matter", id: string) => {
    const found = await recordEvents(object, id);
    return [...found.upcoming, ...found.past].map((e) => e.title);
  };

  it("lists a matter's events, and none of another matter's or of the client's alone", async () => {
    const titles = await listed("matter", contractDispute);
    expect(titles).toEqual(expect.arrayContaining(["Hearing: motion to compel", "Kickoff: Bellhaven contract dispute", "Settlement conference"]));
    expect(titles).not.toContain("Harbor Point: first draft of the lease amendment");
    expect(titles).not.toContain("Lunch with Bellhaven's general counsel");
    expect(titles).not.toContain("Ridgeway diligence review");
  });

  it("lists a client's own events and those of each of its matters, and no other client's", async () => {
    const titles = await listed("client", bellhaven);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Lunch with Bellhaven's general counsel",
        "Bellhaven: insurance coverage",
        "Hearing: motion to compel",
        "Harbor Point: first draft of the lease amendment",
      ]),
    );
    expect(titles).not.toContain("Ridgeway diligence review");
    expect(await listed("client", ridgeway)).toContain("Ridgeway diligence review");
  });

  it("keeps out what the person can't open: a walled matter's, a team-only matter's, and someone's private one", async () => {
    expect(await as(priya, () => listed("matter", ridgewayAcquisition))).toEqual([]);
    expect(await as(priya, () => listed("client", ridgeway))).toEqual([]);
    // Sam isn't on the lease renewal's team.
    const sams = await as(sam, () => listed("client", bellhaven));
    expect(sams).not.toContain("Harbor Point: first draft of the lease amendment");
    expect(await as(sam, () => listed("matter", leaseRenewal))).toEqual([]);
    // Sam's private event is his own, not Dana's.
    expect(sams).toContain("Bellhaven: settlement authority");
    expect(await as(dana, () => listed("matter", contractDispute))).not.toContain("Bellhaven: settlement authority");
  });

  it("puts what's coming up first, soonest first, then what's over, latest first; a deleted event is gone", async () => {
    const { upcoming, past } = await recordEvents("matter", contractDispute);
    const start = (e: (typeof upcoming)[number]) => e.startsAt ?? timedAt(e.startDate!, 0, 60, NY).startsAt;
    expect(upcoming.length).toBeGreaterThan(0);
    expect(past.length).toBeGreaterThan(0);
    expect(upcoming.map(start)).toEqual(upcoming.map(start).sort());
    expect(past.map(start)).toEqual(past.map(start).sort().reverse());

    const gone = await made("Quillon strategy call", at(43, 9, 10), { matterId: contractDispute });
    expect(await listed("matter", contractDispute)).toContain("Quillon strategy call");
    await actions.deleteEvent(gone);
    expect(await listed("matter", contractDispute)).not.toContain("Quillon strategy call");
  });

  it("says whose days and clock they're drawn on", async () => {
    expect(await recordEvents("matter", contractDispute)).toMatchObject({ viewerId: dana, today, timeZone: NY, clock: "12" });
  });

  it("lists nothing for an address that isn't a record", async () => {
    expect(await recordEvents("client", "not-a-uuid")).toMatchObject({ upcoming: [], past: [], more: { upcoming: false, past: false } });
    expect(await recordEvents("matter", "5eed0000-0000-4000-8000-0000000000ff")).toMatchObject({ upcoming: [], past: [] });
  });
});

describe("POST /api/calendar/search", () => {
  const post = (body: string) => POST(new Request("http://localhost/api/calendar/search", { method: "POST", body }));

  it("answers a member, privately", async () => {
    const response = await post(JSON.stringify({ q: "motion compel hearing marsh" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const found = (await response.json()) as Awaited<ReturnType<typeof searchEvents>>;
    expect([...found.upcoming, ...found.past].map((e) => e.title)).toEqual(["Hearing: motion to compel"]);
  });

  it("refuses a visitor, and a body it can't read", async () => {
    expect((await post("not json")).status).toBe(400);
    expect((await post("[]")).status).toBe(400);
    visitor = true;
    expect((await post(JSON.stringify({ q: "motion" }))).status).toBe(401);
  });
});
