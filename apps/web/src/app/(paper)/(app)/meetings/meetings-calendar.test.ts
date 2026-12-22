import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { meetingFields } from "@spector/core/meetings";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Meetings (M7), slice 3, against a local Postgres with the seeded firm: a calendar event's meeting is one record
 * whoever opens it, a repeating event's per time; only someone who can open the event gets it; a move to another
 * matter waits on a yes; and the matter's timeline lists it once it has started. Dana owns the firm; Sam is an
 * attorney; Priya, a paralegal, is walled off the Ridgeway acquisition.
 */

vi.setConfig({ testTimeout: 20_000 });

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
let who: string = dana;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => ({ id: who }) }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({
    id: who,
    name: who,
    role: who === dana ? "owner" : who === sam ? "attorney" : "paralegal",
    firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" },
  }),
}));

const { openMeetingForEvent, updateMeeting } = await import("./actions");
const { getTimeline } = await import("@/server/crm/timeline");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const as = <T,>(person: string, fn: () => Promise<T>) => {
  who = person;
  return fn();
};
const eventNamed = async (title: string) => (await q<{ id: string }>("select id from public.events where title = $1 and series_id is null order by starts_at limit 1", [title]))[0]!.id;
const opened = async (eventId: string, occurrence: string | null = null) => {
  const r = await openMeetingForEvent(eventId, occurrence);
  if (!r.ok) throw new Error(r.message);
  return r.id;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-meetings-calendar-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);

beforeEach(() => {
  who = dana;
});

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("openMeetingForEvent", () => {
  it("gives one meeting for an event, whoever opens it and however often", async () => {
    const hearing = await eventNamed("Preliminary conference");
    const danas = await opened(hearing);
    expect(await opened(hearing)).toBe(danas);
    expect(await as(sam, () => opened(hearing))).toBe(danas);
    const [row] = await q<{ title: string; matter_id: string; organizer_id: string }>("select title, matter_id, organizer_id from public.meeting_sessions where id = $1", [danas]);
    expect(row).toEqual({ title: "Preliminary conference", matter_id: SEED.matters.contractDispute, organizer_id: dana });
  });

  it("gives each time of a repeating event its own meeting, and none to a time called off", async () => {
    const weekly = await eventNamed("Bellhaven: week in review");
    const [{ starts }] = await q<{ starts: Date }>("select starts_at as starts from public.events where id = $1", [weekly]);
    const week = (n: number) => new Date(starts.getTime() + n * 7 * 86_400_000).toISOString();
    const a = await opened(weekly, week(0));
    expect(await opened(weekly, week(2))).not.toBe(a);
    expect(await opened(weekly, week(0))).toBe(a);
    // The seed calls off the second Friday.
    expect(await openMeetingForEvent(weekly, week(1))).toEqual({ ok: false, message: "That event can't be found, or you can't open it." });
    expect(await openMeetingForEvent(weekly, null)).toEqual({ ok: false, message: "Which time of the repeating event isn't clear." });
  });

  it("refuses an event the person can't open: someone's private one, a walled matter's, and nonsense", async () => {
    const refusal = { ok: false, message: "That event can't be found, or you can't open it." };
    expect(await openMeetingForEvent(await eventNamed("Bellhaven: settlement authority"), null)).toEqual(refusal);
    expect(await as(priya, async () => openMeetingForEvent(await eventNamed("Ridgeway diligence review"), null))).toEqual(refusal);
    expect(await openMeetingForEvent("not-an-id", null)).toEqual(refusal);
    expect(await openMeetingForEvent(await eventNamed("Expert disclosure due"), null)).toEqual({
      ok: false,
      message: "Only a meeting, hearing, deposition or consultation has meeting notes.",
    });
  });
});

describe("moving a meeting to another matter", () => {
  it("waits on a yes, then moves it", async () => {
    const meeting = await opened(await eventNamed("Bellhaven document collection"));
    const [row] = await q<{ title: string; starts_at: Date; ends_at: Date }>("select title, starts_at, ends_at from public.meeting_sessions where id = $1", [meeting]);
    const NY = "America/New_York";
    const when = meetingFields({ startsAt: row!.starts_at.toISOString(), endsAt: row!.ends_at.toISOString() }, NY);
    const input = { title: row!.title, ...when, timeZone: NY, matterId: SEED.matters.leaseRenewal, clientId: null };
    // Priya runs it (she organized the event).
    const asked = await as(priya, () => updateMeeting(meeting, input));
    expect(asked).toMatchObject({ ok: false, confirmMove: true });
    expect((await q<{ matter_id: string }>("select matter_id from public.meeting_sessions where id = $1", [meeting]))[0]!.matter_id).toBe(SEED.matters.contractDispute);
    expect(await as(priya, () => updateMeeting(meeting, input, { moveConfirmed: true }))).toEqual({ ok: true });
    expect((await q<{ matter_id: string }>("select matter_id from public.meeting_sessions where id = $1", [meeting]))[0]!.matter_id).toBe(SEED.matters.leaseRenewal);
    // A change that keeps it where it is asks nothing.
    expect(await as(priya, () => updateMeeting(meeting, { ...input, title: "Bellhaven document collection, part 1" }))).toEqual({ ok: true });
  });
});

describe("the matter's timeline", () => {
  it("lists a started meeting once, under Meetings", async () => {
    const meeting = await opened(await eventNamed("Kickoff: Bellhaven contract dispute"));
    const page = await getTimeline({ object: "matter", id: SEED.matters.contractDispute }, { kind: "meeting" });
    const held = page.items.filter((i) => i.kind === "session" && i.id === meeting);
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ title: "Kickoff: Bellhaven contract dispute", by: "Dana Okafor" });
  });
});
