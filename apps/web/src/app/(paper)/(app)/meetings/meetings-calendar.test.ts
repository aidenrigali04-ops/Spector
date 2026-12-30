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
 * matter waits on a yes; its follow-up takes everyone who can open what it's for; and the matter's timeline lists it once
 * it has started. Dana owns the firm; Sam is an attorney; Priya, a paralegal, is walled off the Ridgeway acquisition.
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

const { addParticipant, openMeetingForEvent, scheduleFollowUp, setMeetingState, updateMeeting } = await import("./actions");
const { createEvent } = await import("../calendar/actions");
const { getTimeline } = await import("@/server/crm/timeline");
const { meetingDetail } = await import("@/server/meetings/queries");
const { meetingGlance } = await import("@/server/meetings/glance");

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

  it("shows a meeting where Calendar has its event now, on its page and in the preview, without it being opened again", async () => {
    const [event] = await q<{ id: string }>(
      `insert into public.events (workspace_id, organizer_id, created_by, kind, title, starts_at, ends_at, time_zone)
       values ($1, $2, $2, 'meeting', 'Expert prep', now() + interval '2 days', now() + interval '2 days 1 hour', 'America/New_York') returning id`,
      [SEED.firmId, dana],
    );
    const id = await opened(event!.id);
    const at = async () => {
      const [page, preview] = [await meetingDetail(id), await meetingGlance(id)];
      const times = (m: { startsAt: string; endsAt: string }) => [m.startsAt, m.endsAt].map((t) => new Date(t).toISOString());
      expect(times(preview!)).toEqual(times(page!));
      return { times: times(page!), fromCalendar: page!.timeFromCalendar, needsReview: preview!.needsReview };
    };
    const moveTo = async (start: string, end: string) => {
      await q("update public.events set starts_at = $2, ends_at = $3 where id = $1", [event!.id, start, end]);
      return at();
    };
    const [start, end] = [new Date(Date.now() + 9 * 86_400_000).toISOString(), new Date(Date.now() + 9 * 86_400_000 + 1_800_000).toISOString()];
    expect(await moveTo(start, end)).toEqual({ times: [start, end], fromCalendar: true, needsReview: false });
    const past = ["2026-01-05T15:00:00.000Z", "2026-01-05T16:00:00.000Z"] as const;
    expect(await moveTo(...past)).toEqual({ times: [...past], fromCalendar: true, needsReview: true });

    // Once it's over, it keeps the time it was held.
    await q("update public.meeting_sessions set starts_at = $2, ends_at = $3 where id = $1", [id, ...past]);
    expect(await setMeetingState(id, "completed")).toEqual({ ok: true });
    expect(await moveTo(start, end)).toEqual({ times: [...past], fromCalendar: false, needsReview: false });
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

describe("scheduling the follow-up", () => {
  it("takes everyone who can open what it's for, and names whoever it left out", async () => {
    // Sam covers the lease renewal, which only its team can open, and is in its meeting.
    const [cover] = await q<{ id: string }>(
      `insert into public.covers (workspace_id, principal_id, substitute_id, granted_by, actions, starts_at, expires_at)
       values ($1, $2, $3, $2, '{tasks}', now() - interval '1 day', now() + interval '3 days') returning id`,
      [SEED.firmId, dana, sam],
    );
    await q("insert into public.cover_matters (cover_id, matter_id, workspace_id) values ($1, $2, $3)", [cover!.id, SEED.matters.leaseRenewal, SEED.firmId]);
    const NY = "America/New_York";
    const day = (n: number) => new Date(Date.now() + n * 86_400_000);
    const event = await createEvent({
      kind: "meeting", title: "Lease walkthrough", allDay: false, startsAt: day(1).toISOString(), endsAt: new Date(day(1).getTime() + 1_800_000).toISOString(),
      timeZone: NY, matterId: SEED.matters.leaseRenewal, guestIds: [sam, priya],
    });
    if (!event.ok) throw new Error(event.message);
    const meeting = await opened(event.id);
    for (const person of [{ kind: "member", userId: sam }, { kind: "member", userId: priya }, { kind: "guest", name: "Noor Haddad", email: "noor@bellhaven.example" }])
      expect(await addParticipant(meeting, person)).toEqual({ ok: true });
    const input = { title: "Lease walkthrough, continued", date: day(8).toISOString().slice(0, 10), start: "10:00", end: "10:30", timeZone: NY, matterId: SEED.matters.leaseRenewal as string | null, clientId: null };
    /** Who the new meeting has, and who its event invites. */
    const taken = async (r: Awaited<ReturnType<typeof scheduleFollowUp>>) => {
      if (!r.ok || !r.id) throw new Error("not scheduled");
      const people = await q<{ who: string }>("select coalesce(user_id::text, guest_name) as who from public.meeting_participants where session_id = $1", [r.id]);
      const guests = await q<{ user_id: string }>("select g.user_id from public.event_guests g join public.meeting_sessions s on s.event_id = g.event_id where s.id = $1", [r.id]);
      return { people: people.map((p) => p.who).sort(), guests: guests.map((g) => g.user_id).sort(), left: r.left };
    };
    expect(await taken(await scheduleFollowUp(meeting, input))).toEqual({ people: [priya, sam, "Noor Haddad"].sort(), guests: [priya, sam].sort(), left: [] });

    await q("update public.covers set starts_at = starts_at - interval '30 days', expires_at = now() - interval '1 second' where id = $1", [cover!.id]);
    expect(await taken(await scheduleFollowUp(meeting, input))).toEqual({ people: [priya, "Noor Haddad"].sort(), guests: [priya], left: ["Sam Reyes"] });
    // Put on a matter they can open, or on none, it takes them again.
    expect(await taken(await scheduleFollowUp(meeting, { ...input, matterId: SEED.matters.contractDispute }))).toMatchObject({ guests: [priya, sam].sort(), left: [] });
    expect(await taken(await scheduleFollowUp(meeting, { ...input, matterId: null }))).toMatchObject({ guests: [priya, sam].sort(), left: [] });
    // Nobody is named when it can't be scheduled.
    expect(await scheduleFollowUp(meeting, { ...input, end: "09:00" })).toEqual({ ok: false, field: "when", message: "Ends before it starts" });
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
