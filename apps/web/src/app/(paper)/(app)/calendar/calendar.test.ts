import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { addDays, followDay, parseRule, ruleText, timedAt, viewDays, weekDays, withDefaults } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startClockAt } from "@/test/clock";

/**
 * The week as the calendar page reads it, and the calendar list's actions: against a local Postgres on disk with
 * the seeded firm (Marrow & Lisle LLP) and its seeded month of events. Dana owns the firm; Sam is an attorney;
 * Priya, a paralegal, is walled off the Ridgeway acquisition.
 */

// A save, a move and their reads take seconds here under load (a busy CI runner, the whole gate at once).
vi.setConfig({ testTimeout: 20_000 });

// Always the same Monday. The seeded month is laid out by weekday and the tests count days from today, so on some
// weekdays a test's event met a seeded one: on Wednesdays, Sam's closing call was at the hour a test says is free.
startClockAt("2026-12-28T15:00:00Z");

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
const NAMES: Record<string, string> = { [dana]: "Dana Okafor", [sam]: "Sam Reyes", [priya]: "Priya Natarajan" };
let who: string = dana;
/** The firm the viewer is signed in to: the seeded one, or a new one a test makes. */
let firmId: string = SEED.firmId;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({
    id: who,
    name: NAMES[who],
    role: who === dana ? "owner" : who === sam ? "attorney" : "paralegal",
    firm: { id: firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" },
  }),
}));

// A change that lands on an occurrence while another is saved to it: the other's exception goes in first.
const raced = vi.hoisted(() => ({ on: false }));
vi.mock("@/server/calendar/series-edit", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/calendar/series-edit")>();
  return {
    ...real,
    insertException: async (...args: Parameters<typeof real.insertException>) => {
      if (raced.on) {
        raced.on = false;
        await real.insertException(...args);
      }
      return real.insertException(...args);
    },
  };
});

const { calendarWeek } = await import("@/server/calendar/week");
const actions = await import("./actions");
const { deletedEvents, eventForEdit, matterLink } = await import("@/server/calendar/event");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
let today: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const as = <T,>(person: string, fn: () => Promise<T>) => {
  who = person;
  return fn();
};
const titles = (week: Awaited<ReturnType<typeof calendarWeek>>) => week.events.map((e) => e.title);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-calendar-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  today = (await q<{ today: string }>("select to_char((now() at time zone 'America/New_York')::date, 'YYYY-MM-DD') as today"))[0]!.today;
}, 60_000);

beforeEach(async () => {
  who = dana;
  firmId = SEED.firmId;
  await q("delete from public.calendar_list");
});

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("calendarWeek", () => {
  it("opens a new firm on an empty week: its own calendars, no events, no busy times", async () => {
    const [fresh] = await q<{ id: string }>(
      "insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Fresh Start LLP', $1, 'America/New_York') returning id",
      [dana],
    );
    await q("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [fresh!.id, dana]);
    firmId = fresh!.id;
    const week = await calendarWeek(today);
    expect(week.days).toEqual(weekDays(today, 0));
    expect(week.events).toEqual([]);
    expect(week.busy).toEqual([]);
    expect(week.calendars.map((c) => c.id)).toEqual(["me", "deadlines", "tasks"]);
  });

  it("gives the week from Sunday, in the firm's zone, with Dana's own events and their client and matter", async () => {
    const week = await calendarWeek(today);
    expect(week.days).toEqual(weekDays(today, 0));
    expect(week.timeZone).toBe("America/New_York");
    expect(Date.parse(week.now)).not.toBeNaN();
    const hearing = week.events.find((e) => e.title === "Hearing: motion to compel");
    expect(hearing).toMatchObject({
      calendar: "me",
      kind: "hearing",
      allDay: false,
      client: { id: SEED.clients.bellhaven, name: "Bellhaven Marine Supply Inc." },
      matter: { id: SEED.matters.contractDispute, name: "Bellhaven contract dispute" },
      organizer: { id: dana, name: "Dana Okafor" },
      court: "New York County Supreme Court",
      judge: "Hon. Ellen Marsh",
    });
    expect(hearing!.startsAt! >= week.range.from && hearing!.startsAt! < week.range.to).toBe(true);
    // Colleagues' calendars start hidden: Sam's call with Ridgeway's CFO isn't there. His board call is, on Dana's
    // own calendar, because she's invited and said yes.
    expect(titles(week)).not.toContain("Call with Ridgeway's CFO");
    expect(week.events.find((e) => e.title === "Ridgeway board call")).toMatchObject({ calendar: "me", myResponse: "yes", organizer: { id: sam } });
    expect(week.busy).toEqual([]);
  });

  it("lists Dana's calendars: hers, Deadlines and Tasks shown; colleagues hidden; each with a colour", async () => {
    const { calendars } = await calendarWeek(today);
    expect(calendars.map((c) => [c.id, c.group, c.name, c.shown])).toEqual([
      ["me", "mine", "Dana Okafor", true],
      ["deadlines", "mine", "Deadlines", true],
      ["tasks", "mine", "Tasks", true],
      [`member:${priya}`, "firm", "Priya Natarajan", false],
      [`member:${sam}`, "firm", "Sam Reyes", false],
    ]);
    expect(new Set(calendars.map((c) => c.color)).size).toBe(calendars.length);
  });

  it("shows Priya Dana's events she may read, and the walled and private ones as Busy, with no title", async () => {
    await as(priya, () => actions.setCalendarShown(`member:${dana}`, true));
    const week = await as(priya, () => calendarWeek(today));
    expect(titles(week)).toContain("Hearing: motion to compel");
    expect(titles(week)).not.toContain("Ridgeway diligence review");
    const busy = week.busy.filter((b) => b.calendar === `member:${dana}`);
    expect(busy.length).toBeGreaterThanOrEqual(1);
    for (const b of busy) {
      expect(b).not.toHaveProperty("title");
      expect(b.who).toEqual({ id: dana, name: "Dana Okafor" });
    }
    // The diligence review's slot is among them.
    const review = (await q<{ starts_at: Date }>("select starts_at from public.events where title = 'Ridgeway diligence review' and starts_at >= $1 and starts_at < $2", [week.range.from, week.range.to]))[0]!;
    expect(busy.map((b) => b.startsAt)).toContain(review.starts_at.toISOString());
  });

  it("leaves out a hidden calendar's events, and Display this only shows one calendar", async () => {
    await actions.setCalendarShown("me", false);
    expect(titles(await calendarWeek(today))).not.toContain("Hearing: motion to compel");

    await expect(actions.showOnly(`member:${sam}`)).resolves.toEqual({ ok: true });
    const week = await calendarWeek(today);
    expect(week.calendars.filter((c) => c.shown).map((c) => c.id)).toEqual([`member:${sam}`]);
    expect(titles(week)).toContain("Ridgeway board call");
    expect(new Set(week.events.map((e) => e.calendar))).toEqual(new Set([`member:${sam}`]));
    // Sam's private event shows Dana only that he's busy.
    expect(titles(week)).not.toContain("Bellhaven: settlement authority");
    expect(week.busy.map((b) => b.calendar)).toEqual([`member:${sam}`]);
  });

  it("shows Dana's tasks due this week only while Tasks is shown, and keeps a finished one, checked", async () => {
    const due = (await q<{ at: Date }>("select ($1::date + time '17:00') at time zone 'America/New_York' as at", [weekDays(today, 0)[3]]))[0]!.at;
    await q(
      `insert into public.tasks (workspace_id, title, due_at, assignee_id, client_id, created_by) values
         ($1, 'Send Bellhaven the hearing summary', $2, $3, $4, $3),
         ($1, 'File the reply brief', $2, $3, $4, $3),
         ($1, 'Next week''s call notes', $5, $3, $4, $3)`,
      [SEED.firmId, due, dana, SEED.clients.bellhaven, new Date(due.getTime() + 7 * 86_400_000)],
    );
    await q("update public.tasks set completed_at = now() where title = 'File the reply brief'");
    const week = await calendarWeek(today);
    expect(week.tasks.map((t) => [t.title, t.done, t.dueAt]).sort()).toEqual([
      ["File the reply brief", true, due.toISOString()],
      ["Send Bellhaven the hearing summary", false, due.toISOString()],
    ]);
    expect(week.tasks.find((t) => !t.done)!.client).toEqual({ id: SEED.clients.bellhaven, name: "Bellhaven Marine Supply Inc." });

    await actions.setCalendarShown("tasks", false);
    expect((await calendarWeek(today)).tasks).toEqual([]);
  });

  it("keeps a colour someone picks, and refuses one that isn't in the palette", async () => {
    await expect(actions.setCalendarColor("me", "green")).resolves.toEqual({ ok: true });
    expect((await calendarWeek(today)).calendars.find((c) => c.id === "me")!.color).toBe("green");
    await expect(actions.setCalendarColor("me", "chartreuse" as never)).resolves.toMatchObject({ ok: false });
    await expect(actions.setCalendarShown("someone" as never, true)).resolves.toMatchObject({ ok: false });
  });

  it("shows or colours only a calendar in the person's list: never a matter they can't read, or someone outside the firm", async () => {
    const walled = `matter:${SEED.matters.ridgewayAcquisition}` as const;
    const stranger = "member:5eed0000-0000-4000-8000-00000000beef" as const;
    await expect(as(priya, () => actions.setCalendarShown(walled, true))).resolves.toEqual({ ok: false, message: "That calendar isn't in your list." });
    await expect(as(priya, () => actions.setCalendarColor(walled, "pink"))).resolves.toEqual({ ok: false, message: "That calendar isn't in your list." });
    await expect(actions.setCalendarShown(stranger, true)).resolves.toEqual({ ok: false, message: "That calendar isn't in your list." });
    expect(await q("select calendar from public.calendar_list")).toEqual([]);
    await expect(actions.setCalendarShown(`member:${sam}`, true)).resolves.toEqual({ ok: true });
  });

  it("adds a matter's calendar for someone who may read the matter, and removes it again", async () => {
    await expect(actions.addMatterCalendar(SEED.matters.leaseRenewal)).resolves.toEqual({ ok: true });
    const week = await calendarWeek(today);
    expect(week.calendars.find((c) => c.id === `matter:${SEED.matters.leaseRenewal}`)).toMatchObject({ group: "matters", name: "Bellhaven lease renewal", shown: true });
    const negotiation = week.events.find((e) => e.title === "Lease negotiation with Harbor Point Properties");
    expect(negotiation?.organizer.id).toBe(priya);

    await expect(actions.removeMatterCalendar(SEED.matters.leaseRenewal)).resolves.toEqual({ ok: true });
    expect((await calendarWeek(today)).calendars.map((c) => c.id)).not.toContain(`matter:${SEED.matters.leaseRenewal}`);

    // Sam isn't on the lease renewal's team; Priya is walled off Ridgeway.
    await expect(as(sam, () => actions.addMatterCalendar(SEED.matters.leaseRenewal))).resolves.toMatchObject({ ok: false });
    await expect(as(priya, () => actions.addMatterCalendar(SEED.matters.ridgewayAcquisition))).resolves.toMatchObject({ ok: false });
  });

  it("moves a week at a time, whatever day it's given", async () => {
    const next = await calendarWeek(addDays(today, 7));
    expect(next.days).toEqual(weekDays(addDays(today, 7), 0));
    expect(next.events.every((e) => e.allDay || (e.startsAt! >= next.range.from && e.startsAt! < next.range.to) || (e.endsAt! > next.range.from && e.startsAt! < next.range.to))).toBe(true);
  });
});

describe("saving events", () => {
  const NY = "America/New_York";
  const meeting = (title: string, extra: Record<string, unknown> = {}) => ({
    kind: "meeting",
    title,
    allDay: false,
    ...timedAt(today, 14 * 60, 15 * 60, NY),
    timeZone: NY,
    ...extra,
  });
  const created = async (title: string, extra: Record<string, unknown> = {}) => {
    const r = await actions.createEvent(meeting(title, extra));
    if (!r.ok) throw new Error(r.message);
    return r.id;
  };

  it("Dana creates a meeting on the contract dispute, and its client is filled in", async () => {
    const id = await created("Contract dispute: strategy", { matterId: SEED.matters.contractDispute });
    const [row] = await q<{ client_id: string; matter_client: string; organizer_id: string }>(
      `select e.client_id, m.client_id as matter_client, e.organizer_id
       from public.events e join public.matters m on m.id = e.matter_id where e.id = $1`,
      [id],
    );
    expect(row?.client_id).toBe(row?.matter_client);
    expect(row?.organizer_id).toBe(dana);
    expect(titles(await calendarWeek(today))).toContain("Contract dispute: strategy");
  });

  it("names the field when the form is wrong, and saves nothing", async () => {
    expect(await actions.createEvent(meeting("   "))).toEqual({ ok: false, field: "title", message: "Add a title" });
  });

  it("changes an event's fields for its organizer", async () => {
    const id = await created("Draft review");
    expect(await actions.updateEvent(id, meeting("Draft review with Sam", { location: "Room 4" }))).toEqual({ ok: true });
    expect(await eventForEdit(id)).toMatchObject({ title: "Draft review with Sam", location: "Room 4", canEdit: true, organizer: { name: "Dana Okafor" } });
  });

  it("Sam can't move or change Dana's event, and sees it read-only", async () => {
    const id = await created("Dana's call");
    const later = timedAt(today, 16 * 60, 17 * 60, NY);
    expect(await as(sam, () => actions.moveEvent(id, later))).toEqual({ ok: false, message: "Only Dana Okafor can change this event." });
    expect(await as(sam, () => actions.updateEvent(id, meeting("Sam's now")))).toEqual({ ok: false, message: "Only Dana Okafor can change this event." });
    expect(await as(sam, () => eventForEdit(id))).toMatchObject({ title: "Dana's call", canEdit: false });
  });

  it("Priya can't put an event on the walled Ridgeway matter", async () => {
    expect(await as(priya, () => actions.createEvent(meeting("Ridgeway sync", { matterId: SEED.matters.ridgewayAcquisition })))).toEqual({
      ok: false,
      field: "matterId",
      message: "That matter can't be found.",
    });
  });

  it("moves an event, and an all-day one by its dates", async () => {
    const id = await created("Move me");
    const later = timedAt(today, 16 * 60 + 30, 17 * 60 + 30, NY);
    expect(await actions.moveEvent(id, later)).toEqual({ ok: true });
    expect(await eventForEdit(id)).toMatchObject(later);

    const allDay = await actions.createEvent({ ...meeting("Offsite"), allDay: true, startsAt: null, endsAt: null, startDate: today, endDate: addDays(today, 1) });
    if (!allDay.ok) throw new Error(allDay.message);
    const moved = { startDate: addDays(today, 2), endDate: addDays(today, 3) };
    expect(await actions.moveEvent(allDay.id, moved)).toEqual({ ok: true });
    expect(await eventForEdit(allDay.id)).toMatchObject(moved);
  });

  it("a deleted event leaves the week, and a restore brings it back", async () => {
    const id = await created("Delete me");
    expect(await actions.deleteEvent(id)).toEqual({ ok: true });
    expect(titles(await calendarWeek(today))).not.toContain("Delete me");
    expect(await actions.restoreEvent(id)).toEqual({ ok: true });
    expect(titles(await calendarWeek(today))).toContain("Delete me");
  });

  it("won't restore an event deleted more than 30 days ago", async () => {
    const id = await created("Long gone");
    expect(await actions.deleteEvent(id)).toEqual({ ok: true });
    await q("update public.events set deleted_at = now() - interval '31 days' where id = $1", [id]);
    expect(await actions.restoreEvent(id)).toEqual({ ok: false, message: "This event was deleted more than 30 days ago, so it can't be restored." });
  });

  it("finds nothing to edit for an event someone can't read", async () => {
    const id = await created("Private one", { visibility: "private" });
    expect(await as(sam, () => eventForEdit(id))).toBeNull();
    expect(await as(sam, () => actions.deleteEvent(id))).toEqual({ ok: false, message: "That event can't be found." });
  });

  it("keeps your events deleted in the last 30 days in the trash, newest first, until they're restored", async () => {
    const [older, newer, gone] = [await created("Trash: older"), await created("Trash: newer"), await created("Trash: gone")];
    for (const id of [older, newer, gone]) expect(await actions.deleteEvent(id)).toEqual({ ok: true });
    await q("update public.events set deleted_at = now() - interval '2 hours' where id = $1", [older]);
    await q("update public.events set deleted_at = now() - interval '31 days' where id = $1", [gone]);
    const trash = (await deletedEvents()).map((e) => e.title);
    expect(trash).toContain("Trash: newer");
    expect(trash.indexOf("Trash: newer")).toBeLessThan(trash.indexOf("Trash: older"));
    expect(trash).not.toContain("Trash: gone");
    expect(await actions.restoreEvent(newer)).toEqual({ ok: true });
    expect((await deletedEvents()).map((e) => e.title)).not.toContain("Trash: newer");
    // Only the organizer's own: Sam doesn't see Dana's.
    expect((await as(sam, () => deletedEvents())).map((e) => e.title)).not.toContain("Trash: older");
  });

  it("starts a new event on a matter the person can read, with its client, and on none behind a wall", async () => {
    expect(await matterLink(SEED.matters.contractDispute)).toEqual({
      matter: { id: SEED.matters.contractDispute, name: "Bellhaven contract dispute" },
      client: { id: SEED.clients.bellhaven, name: expect.any(String) },
    });
    expect(await as(priya, () => matterLink(SEED.matters.ridgewayAcquisition))).toBeNull();
    expect(await matterLink("not-a-matter")).toBeNull();
  });
});

describe("an event the address names", () => {
  const NY = "America/New_York";
  const idOf = async (title: string) => (await q<{ id: string }>("select id from public.events where title = $1", [title]))[0]!.id;
  const named = (week: Awaited<ReturnType<typeof calendarWeek>>) => week.events.filter((e) => e.named).map((e) => e.title);

  it("is on its week though its calendar is hidden, in that calendar's colour, and alone", async () => {
    const id = await idOf("Call with Ridgeway's CFO");
    expect(titles(await calendarWeek(today))).not.toContain("Call with Ridgeway's CFO");
    const week = await calendarWeek(today, "week", { id, at: null });
    expect(named(week)).toEqual(["Call with Ridgeway's CFO"]);
    expect(week.events.find((e) => e.id === id)).toMatchObject({ calendar: `member:${sam}`, organizer: { id: sam } });
    expect(titles(week)).not.toContain("Ridgeway: purchase agreement markup");
    // His own: on a hidden calendar of his own too.
    await as(sam, () => actions.setCalendarShown("me", false));
    expect((await as(sam, () => calendarWeek(today, "week", { id, at: null }))).events.find((e) => e.named)).toMatchObject({ calendar: "me" });
  });

  it("is a hidden Deadlines calendar's too, as a reminder links to one", async () => {
    await actions.setCalendarShown("deadlines", false);
    const id = await idOf("Reply papers due: motion to compel");
    const week = await calendarWeek(today, "week", { id, at: null });
    expect(week.events.filter((e) => e.kind === "deadline")).toMatchObject([{ id, calendar: "deadlines", named: true }]);
  });

  it("is one occurrence of a series, not each of the week's", async () => {
    const made = await as(sam, () =>
      actions.createEvent({ kind: "meeting", title: "Sam's daily review", allDay: false, ...timedAt(weekDays(today, 0)[1]!, 17 * 60, 18 * 60, NY), timeZone: NY, recurrence: "FREQ=DAILY" }),
    );
    if (!made.ok) throw new Error(made.message);
    const at = timedAt(weekDays(today, 0)[3]!, 17 * 60, 18 * 60, NY).startsAt;
    const week = await as(dana, () => calendarWeek(today, "week", { id: made.id, at }));
    expect(week.events.filter((e) => e.title === "Sam's daily review").map((e) => [e.occurrence, e.named])).toEqual([[at, true]]);
  });

  it("is nothing when the person can't open it: a walled matter's, or someone's private one", async () => {
    const walled = await idOf("Ridgeway diligence review");
    const week = await as(priya, () => calendarWeek(today, "week", { id: walled, at: null }));
    expect(titles(week)).not.toContain("Ridgeway diligence review");
    expect(named(week)).toEqual([]);
    const own = await idOf("Bellhaven: settlement authority");
    expect(named(await as(dana, () => calendarWeek(today, "week", { id: own, at: null })))).toEqual([]);
  });
});

describe("deadlines", () => {
  const NY = "America/New_York";
  const due = (title: string, date: string, extra: Record<string, unknown> = {}) => ({
    kind: "deadline",
    title,
    allDay: true,
    startsAt: null,
    endsAt: null,
    startDate: date,
    endDate: addDays(date, 1),
    timeZone: NY,
    matterId: SEED.matters.contractDispute,
    ...extra,
  });
  const created = async (title: string, date: string, extra: Record<string, unknown> = {}) => {
    const r = await actions.createEvent(due(title, date, extra));
    if (!r.ok) throw new Error(r.message);
    return r.id;
  };
  const dueOn = async (id: string) => (await q<{ d: string; t: string | null }>("select to_char(start_date, 'YYYY-MM-DD') as d, to_char(trigger_date, 'YYYY-MM-DD') as t from public.events where id = $1", [id]))[0];

  it("the week reads a deadline's people, rule and count on the Deadlines calendar; Priya sees no walled one", async () => {
    const week = await calendarWeek(addDays(today, 7));
    expect(week.events.find((e) => e.title === "Expert disclosure due")).toMatchObject({
      calendar: "deadlines",
      kind: "deadline",
      allDay: true,
      deadline: {
        responsible: { id: dana, name: "Dana Okafor" },
        backup: { id: sam, name: "Sam Reyes" },
        rule: "Preliminary conference order, paragraph 6",
        triggerEvent: "Preliminary conference order",
        countDays: 16,
        done: null,
      },
    });
    expect(week.events.find((e) => e.kind !== "deadline")?.deadline).toBeNull();
    expect(titles(await as(priya, () => calendarWeek(addDays(today, 7))))).not.toContain("Ridgeway: HSR filing due");
    // Sam is the HSR filing's responsible attorney: it's on his Deadlines.
    expect(titles(await as(sam, () => calendarWeek(addDays(today, 7))))).toContain("Ridgeway: HSR filing due");
  });

  it("a done deadline says who and when", async () => {
    const week = await calendarWeek(addDays(today, -14));
    expect(week.events.find((e) => e.title === "Initial disclosures served")?.deadline?.done).toEqual({ at: expect.any(String), by: { id: dana, name: "Dana Okafor" } });
  });

  it("Dana saves a deadline with a backup, rule and count, and is responsible when no one else is chosen", async () => {
    const id = await created("Answer due", "2027-03-26", { backupId: sam, rule: "CPLR 3012(a)", triggerEvent: "Complaint served", triggerDate: "2027-03-05", countDays: 21 });
    expect(await eventForEdit(id)).toMatchObject({
      canEdit: true,
      deadline: { responsible: { id: dana, name: "Dana Okafor" }, backup: { id: sam, name: "Sam Reyes" }, rule: "CPLR 3012(a)", triggerEvent: "Complaint served", triggerDate: "2027-03-05", countDays: 21, done: null },
    });
    expect(await actions.createEvent(due("Same person twice", "2027-03-26", { backupId: dana }))).toEqual({ ok: false, field: "backupId", message: "Choose a different backup" });
  });

  it("a counted deadline waits for another attorney: Dana can't confirm her own, a stale card can't, a different date disagrees (7a)", async () => {
    const id = await created("Reply due", "2027-03-26", { backupId: sam, rule: "CPLR 2214(b)", triggerEvent: "Opposition served", triggerDate: "2027-03-12", countDays: 14, jurisdiction: "N.Y. Sup. Ct." });
    const review = (await eventForEdit(id))!.deadline!.review!;
    expect(review).toMatchObject({ state: "pending", preparedBy: { id: dana, name: "Dana Okafor" }, inputs: { due: "2027-03-26", jurisdiction: "N.Y. Sup. Ct." } });
    const check = (date: string, hash = review.hash) => ({ id, hash, date, basis: "14 days from the opposition's service; a Friday." });

    expect(await actions.confirmDeadline(check("2027-03-26"))).toEqual({ ok: false, message: "Whoever prepared a deadline doesn't confirm it: another attorney checks it." });
    expect(await as(sam, () => actions.confirmDeadline(check("2027-03-26", "f".repeat(32))))).toEqual({
      ok: false,
      message: "The deadline changed since it was opened. Look at it again.",
      stale: true,
    });
    expect(await as(sam, () => actions.confirmDeadline({ ...check("2027-03-26"), basis: "  " }))).toEqual({ ok: false, field: "basis", message: "Say what the date rests on." });
    expect(await as(sam, () => actions.confirmDeadline(check("March 26")))).toEqual({ ok: false, field: "date", message: "Enter the date you counted." });

    expect(await as(sam, () => actions.confirmDeadline(check("2027-03-29")))).toEqual({ ok: true, verdict: "disagree" });
    expect((await eventForEdit(id))!.deadline!.review).toMatchObject({ state: "disagree", disagreed: { date: "2027-03-29", by: { id: sam, name: "Sam Reyes" } } });
    expect(await as(sam, () => actions.confirmDeadline(check("2027-03-26")))).toEqual({ ok: true, verdict: "confirmed" });
    expect((await eventForEdit(id))!.deadline!.review).toMatchObject({ state: "confirmed", confirmed: { date: "2027-03-26", by: { id: sam, name: "Sam Reyes" } } });
  });

  it("a private deadline is Dana's alone: one that names Sam, as responsible or backup, can't be private", async () => {
    const PRIVATE = { ok: false, field: "visibility", message: "A deadline that names someone else can't be private" };
    expect(await actions.createEvent(due("Private research due", "2027-03-26", { visibility: "private" }))).toMatchObject({ ok: true });
    expect(await actions.createEvent(due("Handed to Sam", "2027-03-26", { visibility: "private", responsibleId: sam }))).toEqual(PRIVATE);
    expect(await actions.createEvent(due("Backed by Sam", "2027-03-26", { visibility: "private", backupId: sam }))).toEqual(PRIVATE);
  });

  it("the backup marks it done and reopens it; Priya, who is neither, is told who can", async () => {
    const id = await created("Interrogatory answers due", "2027-03-19", { backupId: sam });
    expect(await as(sam, () => eventForEdit(id))).toMatchObject({ canEdit: true });
    expect(await as(sam, () => actions.markDeadlineDone(id, true))).toEqual({ ok: true });
    expect((await eventForEdit(id))?.deadline?.done).toEqual({ at: expect.any(String), by: { id: sam, name: "Sam Reyes" } });
    expect(await as(priya, () => actions.markDeadlineDone(id, false))).toEqual({ ok: false, message: "Only Dana Okafor or Sam Reyes can change this deadline." });
    expect(await as(dana, () => actions.markDeadlineDone(id, false))).toEqual({ ok: true });
    expect((await eventForEdit(id))?.deadline?.done).toBeNull();
    // A meeting isn't a deadline to mark.
    const meeting = await actions.createEvent({ kind: "meeting", title: "Not a deadline", allDay: false, ...timedAt(today, 9 * 60, 10 * 60, NY), timeZone: NY });
    if (!meeting.ok) throw new Error(meeting.message);
    expect(await actions.markDeadlineDone(meeting.id, true)).toEqual({ ok: false, message: "That deadline can't be found." });
  });

  it("deleting a deadline asks why; with a reason it goes to its people's trash, and a restore brings it back", async () => {
    const id = await created("Bill of particulars due", "2027-03-12", { backupId: sam });
    expect(await actions.deleteEvent(id)).toEqual({ ok: false, message: "Say why the deadline is being deleted." });
    expect(await as(sam, () => actions.deleteEvent(id, "The court vacated the date"))).toEqual({ ok: true });
    expect((await as(sam, () => deletedEvents())).map((e) => e.title)).toContain("Bill of particulars due");
    who = dana;
    const [log] = await q<{ summary: string }>("select summary from public.audit_events where target_id = $1 and action = 'event.deadline_deleted'", [id]);
    expect(log?.summary).toBe("Deleted the deadline Bill of particulars due: The court vacated the date");
    expect(await actions.restoreEvent(id)).toEqual({ ok: true });
  });

  it("moving a trigger lists the deadlines on it, and saving moves the chosen ones with it", async () => {
    const trigger = { triggerEvent: "Order to show cause", triggerDate: "2027-03-05" };
    const a = await created("Opposition due", "2027-03-26", { ...trigger, countDays: 21 });
    const b = await created("Cross-motion due", "2027-03-19", { ...trigger, countDays: 14 });
    const c = await created("Exhibit list due", "2027-03-31", { ...trigger, triggerEvent: "order to show cause " });
    const d = await as(sam, () => created("Sam's reply due", "2027-03-31", { ...trigger }));
    await as(dana, () => created("Another matter's", "2027-03-31", { ...trigger, matterId: SEED.matters.leaseRenewal }));

    const listed = await actions.deadlineMoves(a, "2027-03-08");
    expect(listed).toEqual({
      ok: true,
      moves: [
        { id: b, title: "Cross-motion due", from: "2027-03-19", to: "2027-03-22", rolled: false, canMove: true, who: null },
        { id: c, title: "Exhibit list due", from: "2027-03-31", to: "2027-04-02", rolled: true, canMove: true, who: null },
        { id: d, title: "Sam's reply due", from: "2027-03-31", to: "2027-04-02", rolled: true, canMove: false, who: "Sam Reyes" },
      ],
    });

    const moved = due("Opposition due", "2027-03-29", { ...trigger, triggerDate: "2027-03-08", countDays: 21 });
    expect(await actions.updateEvent(a, moved, { move: [b, c, d] })).toEqual({ ok: true });
    expect(await dueOn(a)).toEqual({ d: "2027-03-29", t: "2027-03-08" });
    expect(await dueOn(b)).toEqual({ d: "2027-03-22", t: "2027-03-08" });
    expect(await dueOn(c)).toEqual({ d: "2027-04-02", t: "2027-03-08" });
    // Sam's isn't Dana's to move.
    expect(await dueOn(d)).toEqual({ d: "2027-03-31", t: "2027-03-05" });
  });

  it("a deadline with no trigger, or none on a matter, has nothing to move with it", async () => {
    const alone = await created("Standalone", "2027-03-26");
    expect(await actions.deadlineMoves(alone, "2027-03-08")).toEqual({ ok: true, moves: [] });
    expect(await actions.deadlineMoves("not-an-id", "2027-03-08")).toEqual({ ok: false, message: "That deadline can't be found." });
    expect(await actions.deadlineMoves(alone, "soon")).toEqual({ ok: false, message: "Choose the trigger date" });
  });
});

describe("people", () => {
  const NY = "America/New_York";
  /** A meeting on the contract dispute, 2 to 3 PM on New York's clock, `days` from today. */
  const lunch = (title: string, days: number, extra: Record<string, unknown> = {}) => ({
    kind: "meeting",
    title,
    allDay: false,
    ...timedAt(addDays(today, days), 14 * 60, 15 * 60, NY),
    timeZone: NY,
    matterId: SEED.matters.contractDispute,
    ...extra,
  });
  const created = async (input: Record<string, unknown>) => {
    const r = await actions.createEvent(input);
    if (!r.ok) throw new Error(r.message);
    return r.id;
  };
  const weekOf = (days: number) => calendarWeek(addDays(today, days));

  it("Dana invites Sam: it's on Sam's own calendar, waiting for his answer, and Dana's card lists him", async () => {
    const id = await created(lunch("Lunch with Bellhaven's GC", 9, { guestIds: [sam] }));
    const mine = (await weekOf(9)).events.find((e) => e.id === id);
    expect(mine).toMatchObject({ calendar: "me", myResponse: null, guests: [{ id: sam, name: "Sam Reyes", response: "needs_action", note: null }] });
    const his = (await as(sam, () => weekOf(9))).events.find((e) => e.id === id);
    expect(his).toMatchObject({ calendar: "me", myResponse: "needs_action" });
  });

  it("Sam answers No with a note; Dana sees it, and it stays on Sam's week as his", async () => {
    const id = await created(lunch("Witness prep", 10, { guestIds: [sam] }));
    expect(await as(sam, () => actions.respond(id, "no", "  In court all morning  "))).toEqual({ ok: true });
    expect((await as(dana, () => eventForEdit(id)))?.guests).toEqual([{ id: sam, name: "Sam Reyes", response: "no", note: "In court all morning" }]);
    expect((await as(sam, () => weekOf(10))).events.find((e) => e.id === id)?.myResponse).toBe("no");
    // Changing the answer alone keeps the note.
    expect(await as(sam, () => actions.respond(id, "maybe"))).toEqual({ ok: true });
    expect((await as(dana, () => eventForEdit(id)))?.guests[0]).toMatchObject({ response: "maybe", note: "In court all morning" });
    // Undo can put an answer back to unanswered.
    expect(await as(sam, () => actions.respond(id, "needs_action"))).toEqual({ ok: true });
    expect((await as(sam, () => weekOf(10))).events.find((e) => e.id === id)?.myResponse).toBe("needs_action");
    expect(await as(priya, () => actions.respond(id, "yes"))).toEqual({ ok: false, message: "You aren't invited to this event." });
    expect(await as(sam, () => actions.respond(id, "later" as "yes"))).toEqual({ ok: false, message: "Choose Yes, No or Maybe." });
  });

  it("taking Sam off the guest list takes it off his week; his answer to another stays", async () => {
    const id = await created(lunch("Settlement call", 11, { guestIds: [sam, priya] }));
    await as(priya, () => actions.respond(id, "yes"));
    expect(await as(dana, () => actions.updateEvent(id, lunch("Settlement call", 11, { guestIds: [priya] })))).toEqual({ ok: true });
    expect(titles(await as(sam, () => weekOf(11)))).not.toContain("Settlement call");
    expect((await as(dana, () => eventForEdit(id)))?.guests).toEqual([{ id: priya, name: "Priya Natarajan", response: "yes", note: null }]);
  });

  it("a guest who has left the firm stays on the list and doesn't stop the event being changed", async () => {
    const gone = "5eed0000-0000-4000-8000-0000000002c1";
    await q("insert into auth.users (id, email) values ($1, 'rowan.ellis@marrowlisle.example')", [gone]);
    await q("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [SEED.firmId, gone]);
    const id = await created(lunch("Weekly docket review", 17, { guestIds: [gone, sam] }));
    await q("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [SEED.firmId, gone]);
    expect(await actions.updateEvent(id, lunch("Docket review", 17, { guestIds: [gone, sam] }))).toEqual({ ok: true });
    expect((await eventForEdit(id))?.guests.map((g) => g.id).sort()).toEqual([gone, sam].sort());
    // They can't be invited to anything new, and taking them off still works.
    expect(await actions.createEvent(lunch("Docket follow-up", 17, { guestIds: [gone] }))).toEqual({ ok: false, field: "guestIds", message: "Choose guests from the firm" });
    expect(await actions.updateEvent(id, lunch("Docket review", 17, { guestIds: [sam] }))).toEqual({ ok: true });
    expect((await eventForEdit(id))?.guests.map((g) => g.id)).toEqual([sam]);
  });

  it("a meeting a shown colleague is invited to is drawn in their calendar; one they declined isn't on it", async () => {
    const id = await as(sam, () => created(lunch("Coastline exhibits review", 15, { guestIds: [priya] })));
    const passed = await as(sam, () => created(lunch("Coastline privilege log", 15, { guestIds: [priya], ...timedAt(addDays(today, 15), 16 * 60, 17 * 60, NY) })));
    await as(priya, () => actions.respond(passed, "no"));
    await as(dana, () => actions.showOnly(`member:${priya}`));
    const week = await as(dana, () => weekOf(15));
    expect(week.events.find((e) => e.id === id)?.calendar).toBe(`member:${priya}`);
    expect(week.events.map((e) => e.id)).not.toContain(passed);
  });

  it("Priya can't be invited to the walled Ridgeway matter's meeting, and the Guests field says why", async () => {
    expect(await actions.createEvent(lunch("Ridgeway board prep", 12, { matterId: SEED.matters.ridgewayAcquisition, guestIds: [sam, priya] }))).toEqual({
      ok: false,
      field: "guestIds",
      message: "Priya Natarajan can't open this matter, so they can't be invited.",
    });
    expect(titles(await weekOf(12))).not.toContain("Ridgeway board prep");
  });

  it("the organizer isn't their own guest, and out of office takes none", async () => {
    const id = await created(lunch("Brief review", 13, { guestIds: [dana, sam] }));
    expect((await eventForEdit(id))?.guests.map((g) => g.id)).toEqual([sam]);
    const away = await created(lunch("Out of office", 13, { kind: "out_of_office", matterId: null, guestIds: [sam], declineNote: "Back Monday." }));
    expect(await eventForEdit(away)).toMatchObject({ guests: [], declineInvites: true, declineNote: "Back Monday." });
  });

  it("Find a time gives each person's hours and busy times, without a word of what they are", async () => {
    await created(lunch("Confidential: Bellhaven merger talk", 14, { guestIds: [sam] }));
    const day = addDays(today, 14);
    const r = await actions.findTime(day, [sam, priya]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const samRow = r.people.find((p) => p.id === sam)!;
    expect(samRow).toMatchObject({ name: "Sam Reyes", hours: { timeZone: NY, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" } });
    const talk = timedAt(day, 14 * 60, 15 * 60, NY);
    expect(samRow.busy).toContainEqual({ from: talk.startsAt, to: talk.endsAt, away: false });
    expect(r.people.map((p) => p.id).sort()).toEqual([sam, priya].sort());
    expect(JSON.stringify(r)).not.toContain("Confidential");
    expect(await actions.findTime("nope", [sam])).toEqual({ ok: false, message: "Choose a day." });
  });

  it("Find a time leaves out the event being edited", async () => {
    const id = await created(lunch("Board prep", 16, { guestIds: [sam] }));
    const day = addDays(today, 16);
    const slot = timedAt(day, 14 * 60, 15 * 60, NY);
    const busy = async (except?: string) => {
      const r = except ? await actions.findTime(day, [sam], except) : await actions.findTime(day, [sam]);
      return r.ok ? r.people[0]!.busy : null;
    };
    expect(await busy()).toContainEqual({ from: slot.startsAt, to: slot.endsAt, away: false });
    expect(await busy(id)).not.toContainEqual({ from: slot.startsAt, to: slot.endsAt, away: false });
    expect(await actions.findTime(day, [sam], "nope")).toEqual({ ok: false, message: "That event can't be found." });
  });

  it("working hours save and come back with the week; a wrong one names its field", async () => {
    expect(await actions.saveWorkingHours({ timeZone: "America/Chicago", days: [1, 2, 3, 4], start: "08:00", end: "16:00" })).toEqual({ ok: true });
    expect((await weekOf(0)).hours).toEqual({ timeZone: "America/Chicago", days: [1, 2, 3, 4], start: "08:00", end: "16:00" });
    expect((await as(sam, () => weekOf(0))).hours).toEqual({ timeZone: NY, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" });
    expect(await actions.saveWorkingHours({ timeZone: "America/Chicago", days: [1], start: "16:00", end: "08:00" })).toEqual({ ok: false, field: "end", message: "Ends before it starts" });
  });
});

describe("repeating events", () => {
  const NY = "America/New_York";
  const weekOf = (days: number) => calendarWeek(addDays(today, days));
  /** 10 to 11 AM on New York's clock, `days` from today: a weekly series' occurrence that day. */
  const tenAM = (days: number) => timedAt(addDays(today, days), 10 * 60, 11 * 60, NY);
  /** A weekly series on the contract dispute from `days` after today, 10 to 11 AM in New York; Dana's unless told otherwise. */
  const series = async (
    title: string,
    days: number,
    extra: { rule?: string; until?: string; organizer?: string; matter?: string; guests?: string[] } = {},
  ) => {
    const at = tenAM(days);
    const [made] = await q<{ id: string }>(
      `insert into public.events (workspace_id, kind, title, matter_id, all_day, starts_at, ends_at, time_zone, recurrence, repeats_until, organizer_id, created_by)
       values ($1, 'meeting', $2, $3, false, $4, $5, $6, $7, $8, $9, $9) returning id`,
      [SEED.firmId, title, extra.matter ?? SEED.matters.contractDispute, at.startsAt, at.endsAt, NY, extra.rule ?? "FREQ=WEEKLY", extra.until ?? null, extra.organizer ?? dana],
    );
    for (const g of extra.guests ?? []) await q("insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3)", [made!.id, SEED.firmId, g]);
    return made!.id;
  };
  /** One occurrence changed on its own: `days` names the occurrence, `at` its new time. */
  const exception = async (seriesId: string, days: number, at: { startsAt: string; endsAt: string }, title: string) => {
    const [made] = await q<{ id: string }>(
      `insert into public.events (workspace_id, kind, title, matter_id, all_day, starts_at, ends_at, time_zone, series_id, occurrence, organizer_id, created_by)
       select workspace_id, kind, $2, matter_id, false, $3, $4, time_zone, id, $5, organizer_id, organizer_id from public.events where id = $1 returning id`,
      [seriesId, title, at.startsAt, at.endsAt, tenAM(days).startsAt],
    );
    return made!.id;
  };
  const named = async (title: string, days: number) => (await weekOf(days)).events.filter((e) => e.title === title);

  it("a weekly series shows every week, never before it starts or after it ends", async () => {
    const id = await series("Docket call", 3, { rule: "FREQ=WEEKLY;COUNT=3", until: addDays(today, 17) });
    expect(await named("Docket call", -4)).toEqual([]);
    for (const days of [3, 10, 17]) {
      expect(await named("Docket call", days)).toMatchObject([
        { id, seriesId: id, occurrence: tenAM(days).startsAt, repeat: "FREQ=WEEKLY;COUNT=3", startsAt: tenAM(days).startsAt, endsAt: tenAM(days).endsAt, firstOccurrence: days === 3 },
      ]);
    }
    expect(await named("Docket call", 24)).toEqual([]);
    // A single event is no series.
    expect((await weekOf(0)).events.find((e) => e.seriesId === null)).toMatchObject({ occurrence: null, repeat: null, firstOccurrence: false });
  });

  it("a moved occurrence shows once, at its new time", async () => {
    const id = await series("Client update", 4);
    const moved = await exception(id, 11, timedAt(addDays(today, 11), 15 * 60, 16 * 60, NY), "Client update");
    expect(await named("Client update", 11)).toMatchObject([
      { id: moved, seriesId: id, occurrence: tenAM(11).startsAt, repeat: "FREQ=WEEKLY", startsAt: timedAt(addDays(today, 11), 15 * 60, 16 * 60, NY).startsAt, firstOccurrence: false },
    ]);
    // The first occurrence, changed on its own, is still the first.
    const opening = await exception(id, 4, timedAt(addDays(today, 4), 9 * 60, 10 * 60, NY), "Client update");
    expect(await named("Client update", 4)).toMatchObject([{ id: opening, firstOccurrence: true }]);
    expect((await eventForEdit(opening))?.firstOccurrence).toBe(true);
    expect((await eventForEdit(id, tenAM(18).startsAt))?.firstOccurrence).toBe(false);
    expect(await named("Client update", 18)).toMatchObject([{ id, occurrence: tenAM(18).startsAt }]);
  });

  it("each occurrence the organizer may change says whether others were changed on their own, before and after it", async () => {
    const id = await series("Filing check-in", 6, { guests: [sam] });
    await exception(id, 20, timedAt(addDays(today, 20), 15 * 60, 16 * 60, NY), "Filing check-in");
    const deleted = await exception(id, 13, tenAM(13), "Filing check-in");
    await q("update public.events set deleted_at = now() where id = $1", [deleted]);
    expect((await named("Filing check-in", 6))[0]?.singleChanges).toEqual({ before: false, after: true });
    expect((await named("Filing check-in", 27))[0]?.singleChanges).toEqual({ before: true, after: false });
    // A deleted occurrence stays deleted through any change, so it loses nothing; nor does the moved one count itself.
    expect((await named("Filing check-in", 20))[0]?.singleChanges).toEqual({ before: false, after: false });
    expect((await eventForEdit(id, tenAM(6).startsAt))?.singleChanges).toEqual({ before: false, after: true });
    // Sam's own answer to one week is a single change too.
    await as(sam, () => actions.respond(id, "no", undefined, { at: tenAM(27).startsAt }));
    who = dana;
    expect((await named("Filing check-in", 20))[0]?.singleChanges).toEqual({ before: false, after: true });
    // Sam, a guest, can't change it: his reads carry nothing.
    expect((await as(sam, () => named("Filing check-in", 6)))[0]?.singleChanges).toBeUndefined();
    who = dana;
  });

  it("a deleted occurrence is gone from the week and listed in Trash; a deleted series is listed once", async () => {
    const id = await series("Team lunch", 5);
    const gone = await exception(id, 12, tenAM(12), "Team lunch");
    await q("update public.events set deleted_at = now() where id = $1", [gone]);
    expect(await named("Team lunch", 12)).toEqual([]);
    expect(await named("Team lunch", 19)).toHaveLength(1);
    expect((await deletedEvents()).filter((t) => t.title === "Team lunch")).toMatchObject([{ id: gone, seriesId: id, occurrence: tenAM(12).startsAt, startsAt: tenAM(12).startsAt }]);
    await q("update public.events set deleted_at = now() where id = $1", [id]);
    expect(await named("Team lunch", 19)).toEqual([]);
    expect((await deletedEvents()).filter((t) => t.title === "Team lunch")).toMatchObject([{ id, seriesId: null, occurrence: null }]);
  });

  it("a walled series is Busy every week for a colleague, with no title", async () => {
    await series("Ridgeway weekly", 6, { matter: SEED.matters.ridgewayAcquisition });
    await as(priya, () => actions.showOnly(`member:${dana}`));
    for (const days of [6, 13]) {
      const week = await as(priya, () => weekOf(days));
      expect(week.busy).toContainEqual(expect.objectContaining({ who: { id: dana, name: "Dana Okafor" }, startsAt: tenAM(days).startsAt, endsAt: tenAM(days).endsAt }));
      expect(week.events.map((e) => e.title)).not.toContain("Ridgeway weekly");
    }
  });

  it("a guest's No to one occurrence fades only that one, and frees only that time", async () => {
    const id = await series("Strategy hour", 8, { guests: [sam] });
    await q("insert into public.event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response, note) values ($1, $2, $3, $4, 'no', 'In court')", [
      id,
      SEED.firmId,
      tenAM(15).startsAt,
      sam,
    ]);
    const his = async (days: number) => (await as(sam, () => named("Strategy hour", days)))[0];
    expect(await his(8)).toMatchObject({ myResponse: "needs_action" });
    expect(await his(15)).toMatchObject({ myResponse: "no", guests: [{ id: sam, response: "no", note: "In court" }] });
    expect((await as(dana, () => named("Strategy hour", 22)))[0]?.guests).toEqual([{ id: sam, name: "Sam Reyes", response: "needs_action", note: null }]);
    const busy = async (days: number, except?: [string, string]) => {
      const r = await as(dana, () => (except ? actions.findTime(addDays(today, days), [sam], ...except) : actions.findTime(addDays(today, days), [sam])));
      return r.ok ? r.people[0]!.busy : null;
    };
    expect(await busy(8)).toContainEqual({ from: tenAM(8).startsAt, to: tenAM(8).endsAt, away: false });
    expect(await busy(15)).not.toContainEqual({ from: tenAM(15).startsAt, to: tenAM(15).endsAt, away: false });
    // Find a time leaves out the occurrence being edited, and only that one.
    expect(await busy(22, [id, tenAM(22).startsAt])).not.toContainEqual({ from: tenAM(22).startsAt, to: tenAM(22).endsAt, away: false });
    expect(await busy(29, [id, tenAM(22).startsAt])).toContainEqual({ from: tenAM(29).startsAt, to: tenAM(29).endsAt, away: false });
  });

  it("opens one occurrence by its key, a changed one as its own event, and nothing for a key that isn't one", async () => {
    const id = await series("Board check-in", 2);
    const moved = await exception(id, 9, timedAt(addDays(today, 9), 13 * 60, 14 * 60, NY), "Board check-in (moved)");
    expect(await eventForEdit(id)).toMatchObject({ id, seriesId: id, occurrence: tenAM(2).startsAt, repeat: "FREQ=WEEKLY", startsAt: tenAM(2).startsAt });
    expect(await eventForEdit(id, tenAM(16).startsAt)).toMatchObject({ id, seriesId: id, occurrence: tenAM(16).startsAt, startsAt: tenAM(16).startsAt, endsAt: tenAM(16).endsAt });
    expect(await eventForEdit(id, tenAM(9).startsAt)).toMatchObject({ id: moved, seriesId: id, occurrence: tenAM(9).startsAt, title: "Board check-in (moved)" });
    expect(await eventForEdit(id, timedAt(addDays(today, 16), 11 * 60, 12 * 60, NY).startsAt)).toBeNull();
    expect(await eventForEdit(id, tenAM(-5).startsAt)).toBeNull();
  });
});

describe("changing a repeating event", () => {
  const NY = "America/New_York";
  const weekOf = (days: number) => calendarWeek(addDays(today, days));
  const tenAM = (days: number) => timedAt(addDays(today, days), 10 * 60, 11 * 60, NY);
  const at = (days: number, from: number, to: number) => timedAt(addDays(today, days), from * 60, to * 60, NY);
  /** A weekly meeting on the contract dispute from `days` after today, 10 to 11 AM in New York, made in the editor. */
  const weekly = async (title: string, days: number, extra: Record<string, unknown> = {}) => {
    const r = await actions.createEvent({
      kind: "meeting",
      title,
      allDay: false,
      ...tenAM(days),
      timeZone: NY,
      matterId: SEED.matters.contractDispute,
      recurrence: "FREQ=WEEKLY",
      ...extra,
    });
    if (!r.ok) throw new Error(r.message);
    return r.id;
  };
  /** The form the editor sends for one occurrence, changed by `extra`. */
  const form = (title: string, when: { startsAt: string; endsAt: string }, extra: Record<string, unknown> = {}) => ({
    kind: "meeting",
    title,
    allDay: false,
    ...when,
    timeZone: NY,
    matterId: SEED.matters.contractDispute,
    recurrence: "FREQ=WEEKLY",
    ...extra,
  });
  const seen = async (title: string, days: number) => (await weekOf(days)).events.filter((e) => e.title.startsWith(title)).map((e) => ({ title: e.title, startsAt: e.startsAt }));

  it("saves a rule from the editor, and moving one occurrence leaves the rest; Undo brings it back", async () => {
    const id = await weekly("Pipeline review", 1);
    expect((await q<{ recurrence: string; repeats_until: string | null }>("select recurrence, repeats_until from public.events where id = $1", [id]))[0]).toEqual({ recurrence: "FREQ=WEEKLY", repeats_until: null });
    const moved = await actions.moveEvent(id, at(8, 15, 16), { scope: "this", at: tenAM(8).startsAt });
    expect(moved).toMatchObject({ ok: true, undo: { drop: expect.any(String) } });
    expect(await seen("Pipeline review", 8)).toEqual([{ title: "Pipeline review", startsAt: at(8, 15, 16).startsAt }]);
    expect(await seen("Pipeline review", 15)).toEqual([{ title: "Pipeline review", startsAt: tenAM(15).startsAt }]);
    if (!moved.ok || !moved.undo) throw new Error("no undo");
    expect(await actions.undoEventChange(moved.undo)).toEqual({ ok: true });
    expect(await seen("Pipeline review", 8)).toEqual([{ title: "Pipeline review", startsAt: tenAM(8).startsAt }]);
  });

  it("'this and following' on the fourth of ten makes two series of 3 and 7, with the guests copied", async () => {
    const id = await weekly("Deal team sync", 2, { recurrence: "FREQ=WEEKLY;COUNT=10", guestIds: [sam] });
    const r = await actions.updateEvent(id, form("Deal team sync (new room)", tenAM(23), { recurrence: "FREQ=WEEKLY;COUNT=10", guestIds: [sam], location: "Room 4" }), {
      scope: "following",
      at: tenAM(23).startsAt,
    });
    expect(r).toMatchObject({ ok: true });
    const rows = await q<{ title: string; recurrence: string; starts_at: string; guests: string[] }>(
      `select title, recurrence, to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as starts_at,
              array(select user_id::text from public.event_guests g where g.event_id = e.id) as guests
       from public.events e where title like 'Deal team sync%' and deleted_at is null order by starts_at`,
    );
    expect(rows).toEqual([
      // Each spells out the weekday its start implied.
      { title: "Deal team sync", recurrence: expect.stringMatching(/^FREQ=WEEKLY;BYDAY=[A-Z]{2};COUNT=3$/), starts_at: tenAM(2).startsAt, guests: [sam] },
      { title: "Deal team sync (new room)", recurrence: expect.stringMatching(/^FREQ=WEEKLY;BYDAY=[A-Z]{2};COUNT=7$/), starts_at: tenAM(23).startsAt, guests: [sam] },
    ]);
    expect(await seen("Deal team sync", 16)).toEqual([{ title: "Deal team sync", startsAt: tenAM(16).startsAt }]);
    expect(await seen("Deal team sync", 23)).toEqual([{ title: "Deal team sync (new room)", startsAt: tenAM(23).startsAt }]);
    expect(await seen("Deal team sync", 65)).toEqual([{ title: "Deal team sync (new room)", startsAt: tenAM(65).startsAt }]);
    expect(await seen("Deal team sync", 72)).toEqual([]);
  });

  it("'all events' with a new title keeps a moved occurrence as it was; a new time drops it", async () => {
    const id = await weekly("Partner check-in", 3);
    await actions.moveEvent(id, at(10, 15, 16), { scope: "this", at: tenAM(10).startsAt });
    expect(await actions.updateEvent(id, form("Partner meeting", tenAM(17)), { scope: "all", at: tenAM(17).startsAt })).toMatchObject({ ok: true });
    expect(await seen("Partner", 10)).toEqual([{ title: "Partner check-in", startsAt: at(10, 15, 16).startsAt }]);
    expect(await seen("Partner", 17)).toEqual([{ title: "Partner meeting", startsAt: tenAM(17).startsAt }]);
    // An hour later, every week: the series moves, from its first occurrence on, and the moved one goes.
    expect(await actions.updateEvent(id, form("Partner meeting", at(17, 11, 12)), { scope: "all", at: tenAM(17).startsAt })).toMatchObject({ ok: true });
    expect(await seen("Partner", 3)).toEqual([{ title: "Partner meeting", startsAt: at(3, 11, 12).startsAt }]);
    expect(await seen("Partner", 10)).toEqual([{ title: "Partner meeting", startsAt: at(10, 11, 12).startsAt }]);
  });

  it("deletes one occurrence, which Trash restores; 'this and following' ends the series the day before", async () => {
    const id = await weekly("Associates lunch", 4);
    const gone = await actions.deleteEvent(id, undefined, { scope: "this", at: tenAM(11).startsAt });
    expect(gone).toMatchObject({ ok: true, undo: { drop: expect.any(String) } });
    expect(await seen("Associates lunch", 11)).toEqual([]);
    const listed = (await deletedEvents()).find((t) => t.seriesId === id);
    expect(listed).toMatchObject({ title: "Associates lunch", occurrence: tenAM(11).startsAt });
    expect(await actions.restoreEvent(listed!.id)).toEqual({ ok: true });
    expect(await seen("Associates lunch", 11)).toEqual([{ title: "Associates lunch", startsAt: tenAM(11).startsAt }]);
    const ended = await actions.deleteEvent(id, undefined, { scope: "following", at: tenAM(18).startsAt });
    expect(ended).toMatchObject({ ok: true, undo: { rule: { id, recurrence: "FREQ=WEEKLY" } } });
    expect(await seen("Associates lunch", 11)).toHaveLength(1);
    expect(await seen("Associates lunch", 18)).toEqual([]);
    expect(await seen("Associates lunch", 25)).toEqual([]);
    if (!ended.ok || !ended.undo) throw new Error("no undo");
    expect(await actions.undoEventChange(ended.undo)).toEqual({ ok: true });
    expect(await seen("Associates lunch", 25)).toHaveLength(1);
  });

  it("deletes every occurrence, and Undo brings the series back", async () => {
    const id = await weekly("Billing review", 5);
    const r = await actions.deleteEvent(id, undefined, { scope: "all", at: tenAM(12).startsAt });
    expect(r).toEqual({ ok: true, undo: { restore: id } });
    expect(await seen("Billing review", 5)).toEqual([]);
    expect(await seen("Billing review", 12)).toEqual([]);
    if (!r.ok || !r.undo) throw new Error("no undo");
    expect(await actions.undoEventChange(r.undo)).toEqual({ ok: true });
    expect(await seen("Billing review", 12)).toHaveLength(1);
  });

  it("Sam answers one occurrence No and the rest Yes, and Dana's card shows each", async () => {
    const id = await weekly("Litigation huddle", 6, { guestIds: [sam] });
    expect(await as(sam, () => actions.respond(id, "yes", undefined, { scope: "all" }))).toMatchObject({ ok: true });
    const no = await as(sam, () => actions.respond(id, "no", "In court", { scope: "this", at: tenAM(13).startsAt }));
    expect(no).toMatchObject({ ok: true, undo: { answer: { id, at: tenAM(13).startsAt, response: null } } });
    const card = async (days: number) => (await as(dana, () => eventForEdit(id, tenAM(days).startsAt)))?.guests;
    expect(await card(13)).toEqual([{ id: sam, name: "Sam Reyes", response: "no", note: "In court" }]);
    expect(await card(20)).toEqual([{ id: sam, name: "Sam Reyes", response: "yes", note: null }]);
    // A changed occurrence keeps his answer, and an answer to it is his answer to that occurrence.
    await as(dana, () => actions.moveEvent(id, at(20, 14, 15), { scope: "this", at: tenAM(20).startsAt }));
    expect(await as(sam, () => actions.respond(id, "maybe", undefined, { scope: "this", at: tenAM(20).startsAt }))).toMatchObject({ ok: true });
    expect(await card(20)).toEqual([{ id: sam, name: "Sam Reyes", response: "maybe", note: null }]);
    // Undo of the answer to one occurrence puts back his answer to the series.
    if (!no.ok || !no.undo) throw new Error("no undo");
    expect(await as(sam, () => actions.undoEventChange(no.undo!))).toEqual({ ok: true });
    expect(await card(13)).toEqual([{ id: sam, name: "Sam Reyes", response: "yes", note: null }]);
  });

  it("Undo puts back a deleted occurrence, a moved series and an answer to all events", async () => {
    const id = await weekly("Intake review", 1, { guestIds: [sam] });
    const gone = await actions.deleteEvent(id, undefined, { scope: "this", at: tenAM(8).startsAt });
    if (!gone.ok || !gone.undo) throw new Error("no undo");
    expect(await actions.undoEventChange(gone.undo)).toEqual({ ok: true });
    expect(await seen("Intake review", 8)).toEqual([{ title: "Intake review", startsAt: tenAM(8).startsAt }]);
    expect((await deletedEvents()).filter((t) => t.seriesId === id)).toEqual([]);
    // Every week an hour later, then back.
    const moved = await actions.moveEvent(id, at(8, 11, 12), { scope: "all", at: tenAM(8).startsAt });
    expect(moved).toMatchObject({ ok: true, undo: { move: { id, scope: "all", at: at(8, 11, 12).startsAt } } });
    expect(await seen("Intake review", 15)).toEqual([{ title: "Intake review", startsAt: at(15, 11, 12).startsAt }]);
    if (!moved.ok || !moved.undo) throw new Error("no undo");
    expect(await actions.undoEventChange(moved.undo)).toEqual({ ok: true });
    expect(await seen("Intake review", 15)).toEqual([{ title: "Intake review", startsAt: tenAM(15).startsAt }]);
    // Sam's No to one week survives Undo of his Yes to all of them.
    await as(sam, () => actions.respond(id, "no", "Out", { scope: "this", at: tenAM(15).startsAt }));
    const all = await as(sam, () => actions.respond(id, "yes", undefined, { scope: "all" }));
    expect(all).toMatchObject({ ok: true, undo: { answer: { id, response: "needs_action", occurrences: [{ at: tenAM(15).startsAt, response: "no", note: "Out" }] } } });
    const card = async (days: number) => (await as(dana, () => eventForEdit(id, tenAM(days).startsAt)))?.guests[0];
    expect(await card(15)).toMatchObject({ response: "yes" });
    if (!all.ok || !all.undo) throw new Error("no undo");
    expect(await as(sam, () => actions.undoEventChange(all.undo!))).toEqual({ ok: true });
    expect(await card(15)).toMatchObject({ response: "no", note: "Out" });
    expect(await card(22)).toMatchObject({ response: "needs_action" });
  });

  it("Undo of an answer to all events tells the organizer once, however many single answers it puts back", async () => {
    const id = await weekly("Case team sync", 3, { guestIds: [sam] });
    const notices = async () => (await q<{ n: number }>("select count(*)::int as n from public.notifications where user_id = $1 and actor_id = $2 and event_id = $3 and kind = 'rsvp'", [dana, sam, id]))[0]!.n;
    await as(sam, () => actions.respond(id, "no", undefined, { scope: "this", at: tenAM(10).startsAt }));
    await as(sam, () => actions.respond(id, "maybe", undefined, { scope: "this", at: tenAM(17).startsAt }));
    await as(sam, () => actions.respond(id, "yes", undefined, { scope: "this", at: tenAM(24).startsAt }));
    expect(await notices()).toBe(3);
    // Unanswered for the series, then Yes to all: one notice; its Undo, one more, though it puts back three answers.
    const all = await as(sam, () => actions.respond(id, "yes", undefined, { scope: "all" }));
    expect(await notices()).toBe(4);
    if (!all.ok || !all.undo) throw new Error("no undo");
    expect(await as(sam, () => actions.undoEventChange(all.undo!))).toEqual({ ok: true });
    expect(await notices()).toBe(5);
    who = dana;
    const answers = await q<{ response: string }>("select response from public.event_occurrence_answers where event_id = $1 order by occurrence", [id]);
    expect(answers.map((a) => a.response)).toEqual(["no", "maybe", "yes"]);
    // A quiet restore is that transaction's alone: Sam's next answer tells Dana as before.
    await as(sam, () => actions.respond(id, "no", undefined, { scope: "this", at: tenAM(31).startsAt }));
    expect(await notices()).toBe(6);
    who = dana;
  });

  it("two changes to one occurrence at once: the second says the event just changed, and saves nothing", async () => {
    const id = await weekly("Exhibit call", 4);
    raced.on = true;
    expect(await actions.moveEvent(id, at(11, 13, 14), { scope: "this", at: tenAM(11).startsAt })).toEqual({ ok: false, message: "This event just changed. Reload to see it." });
    expect(await seen("Exhibit call", 11)).toEqual([{ title: "Exhibit call", startsAt: tenAM(11).startsAt }]);
    // Tried again, it saves.
    expect(await actions.moveEvent(id, at(11, 13, 14), { scope: "this", at: tenAM(11).startsAt })).toMatchObject({ ok: true });
    expect(await seen("Exhibit call", 11)).toEqual([{ title: "Exhibit call", startsAt: at(11, 13, 14).startsAt }]);
  });

  /** A weekly rule as the Repeat menu writes it, on the weekday of `days` after today. */
  const weeklyOn = (days: number, count?: number) => ruleText(withDefaults(parseRule(`FREQ=WEEKLY${count ? `;COUNT=${count}` : ""}`)!, addDays(today, days)));

  it("'this and following' moved to another day shares the count and takes the new weekday, whatever the rule spells out", async () => {
    const id = await weekly("Expert sync", 2, { recurrence: weeklyOn(2, 10) });
    // The editor's rule follows the fourth occurrence to the next day.
    const followed = ruleText(followDay(parseRule(weeklyOn(2, 10))!, addDays(today, 23), addDays(today, 24)));
    expect(await actions.updateEvent(id, form("Expert sync", tenAM(24), { recurrence: followed }), { scope: "following", at: tenAM(23).startsAt })).toMatchObject({ ok: true });
    // A rule with no weekday in it, as an import might write one, takes the new day too.
    const plain = await weekly("Vendor sync", 2, { recurrence: "FREQ=WEEKLY;COUNT=10" });
    expect(await actions.updateEvent(plain, form("Vendor sync", tenAM(24), { recurrence: "FREQ=WEEKLY;COUNT=10" }), { scope: "following", at: tenAM(23).startsAt })).toMatchObject({
      ok: true,
    });
    const rows = await q<{ title: string; recurrence: string; starts_at: string }>(
      `select title, recurrence, to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as starts_at
       from public.events where title in ('Expert sync', 'Vendor sync') and deleted_at is null order by title, starts_at`,
    );
    const halves = (title: string) => [
      { title, recurrence: weeklyOn(2, 3), starts_at: tenAM(2).startsAt },
      { title, recurrence: weeklyOn(24, 7), starts_at: tenAM(24).startsAt },
    ];
    expect(rows).toEqual([...halves("Expert sync"), ...halves("Vendor sync")]);
  });

  it("answering all events with the answer the series has still clears the answers to single occurrences", async () => {
    const id = await weekly("Docket review", 3, { guestIds: [sam] });
    await as(sam, () => actions.respond(id, "yes", undefined, { scope: "all" }));
    await as(sam, () => actions.respond(id, "no", "Away", { scope: "this", at: tenAM(10).startsAt }));
    await actions.moveEvent(id, at(17, 14, 15), { scope: "this", at: tenAM(17).startsAt });
    await as(sam, () => actions.respond(id, "no", undefined, { scope: "this", at: tenAM(17).startsAt }));
    expect(await as(sam, () => actions.respond(id, "yes", undefined, { scope: "all", at: tenAM(10).startsAt }))).toMatchObject({ ok: true });
    const card = async (days: number) => (await eventForEdit(id, tenAM(days).startsAt))?.guests[0];
    expect(await card(10)).toMatchObject({ response: "yes", note: null });
    expect(await card(17)).toMatchObject({ response: "yes" });
  });

  it("editing a changed occurrence for all events changes only what the person changed, on the series and on that occurrence", async () => {
    const id = await weekly("Strategy session", 4, { location: "Room 1" });
    await actions.updateEvent(id, form("Strategy session", tenAM(11), { location: "Room 9" }), { scope: "this", at: tenAM(11).startsAt });
    expect(await actions.updateEvent(id, form("Strategy offsite", tenAM(11), { location: "Room 9" }), { scope: "all", at: tenAM(11).startsAt })).toMatchObject({ ok: true });
    const where = async (days: number) => {
      const e = await eventForEdit(id, tenAM(days).startsAt);
      return e && { title: e.title, location: e.location };
    };
    expect(await where(11)).toEqual({ title: "Strategy offsite", location: "Room 9" });
    expect(await where(18)).toEqual({ title: "Strategy offsite", location: "Room 1" });
  });

  it("making a series private for all events makes its changed occurrences private too", async () => {
    const id = await weekly("Settlement strategy", 5);
    await actions.moveEvent(id, at(12, 15, 16), { scope: "this", at: tenAM(12).startsAt });
    expect(await actions.updateEvent(id, form("Settlement strategy", tenAM(19), { visibility: "private" }), { scope: "all", at: tenAM(19).startsAt })).toMatchObject({ ok: true });
    const rows = await q<{ visibility: string }>("select visibility from public.events where id = $1 or series_id = $1", [id]);
    expect(rows.map((r) => r.visibility)).toEqual(["private", "private"]);
  });

  it("an occurrence deleted on its own stays deleted when the series changes from before it, moving with the series", async () => {
    const id = await weekly("Coastline status call", 6);
    await actions.deleteEvent(id, undefined, { scope: "this", at: tenAM(20).startsAt });
    const starts = async (days: number) => (await seen("Coastline status", days)).map((e) => e.startsAt);
    // Renamed from the week before, for this and following: that week stays off.
    await actions.updateEvent(id, form("Coastline status", tenAM(13)), { scope: "following", at: tenAM(13).startsAt });
    expect(await starts(20)).not.toContain(tenAM(20).startsAt);
    expect(await starts(27)).toContain(tenAM(27).startsAt);
    // An hour later for all events: still off that week.
    const next = (await q<{ id: string }>("select id from public.events where title = 'Coastline status' and recurrence is not null and deleted_at is null"))[0]!.id;
    const rule = (await q<{ recurrence: string }>("select recurrence from public.events where id = $1", [next]))[0]!.recurrence;
    expect(await actions.updateEvent(next, form("Coastline status", at(27, 11, 12), { recurrence: rule }), { scope: "all", at: tenAM(27).startsAt })).toEqual({ ok: true });
    expect(await starts(20)).not.toContain(at(20, 11, 12).startsAt);
    expect(await starts(27)).toContain(at(27, 11, 12).startsAt);
    // Dragged a day later for all events: the week it's off moves with it.
    await actions.moveEvent(next, at(28, 11, 12), { scope: "all", at: at(27, 11, 12).startsAt });
    expect(await starts(21)).not.toContain(at(21, 11, 12).startsAt);
    expect(await starts(28)).toContain(at(28, 11, 12).startsAt);
  });

  it("a guest whose cover of the matter has ended comes off whatever is changed, and stops none of it", async () => {
    const [cover] = await q<{ id: string }>(
      `insert into public.covers (workspace_id, principal_id, substitute_id, granted_by, actions, starts_at, expires_at)
       values ($1, $2, $3, $2, '{tasks}', now() - interval '1 day', now() + interval '3 days') returning id`,
      [SEED.firmId, dana, sam],
    );
    await q("insert into public.cover_matters (cover_id, matter_id, workspace_id) values ($1, $2, $3)", [cover!.id, SEED.matters.leaseRenewal, SEED.firmId]);
    const lease = { matterId: SEED.matters.leaseRenewal };
    const id = await weekly("Lease terms call", 2, { ...lease, guestIds: [priya, sam] });
    await q("update public.covers set starts_at = starts_at - interval '30 days', expires_at = now() - interval '1 second' where id = $1", [cover!.id]);
    const guests = async () =>
      (await q<{ title: string; guests: string[]; repeats: boolean; deleted: boolean }>(
        `select title, recurrence is not null as repeats, deleted_at is not null as deleted,
                array(select g.user_id::text from public.event_guests g where g.event_id = e.id order by g.user_id) as guests
         from public.events e where title like 'Lease terms call%' order by coalesce(occurrence, ''), starts_at`,
      )).map((e) => ({ ...e, guests: e.guests.map((g) => NAMES[g]) }));
    const both = [priya, sam].sort().map((g) => NAMES[g]);

    // One time moved, one deleted, and one edited after Sam is taken off it.
    expect(await actions.moveEvent(id, at(9, 15, 16), { scope: "this", at: tenAM(9).startsAt })).toMatchObject({ ok: true });
    expect(await actions.deleteEvent(id, undefined, { scope: "this", at: tenAM(16).startsAt })).toMatchObject({ ok: true });
    expect(await actions.updateEvent(id, form("Lease terms call (room 2)", tenAM(23), { ...lease, guestIds: [priya] }), { scope: "this", at: tenAM(23).startsAt })).toMatchObject({ ok: true });
    expect(await guests()).toEqual([
      { title: "Lease terms call", repeats: true, deleted: false, guests: both },
      { title: "Lease terms call", repeats: false, deleted: false, guests: ["Priya Natarajan"] },
      { title: "Lease terms call", repeats: false, deleted: true, guests: ["Priya Natarajan"] },
      { title: "Lease terms call (room 2)", repeats: false, deleted: false, guests: ["Priya Natarajan"] },
    ]);
    // An hour later for all of them: the deleted one is made again on the new time.
    expect(await actions.moveEvent(id, at(30, 11, 12), { scope: "all", at: tenAM(30).startsAt })).toMatchObject({ ok: true });
    expect(await seen("Lease terms call", 16)).toEqual([]);
    expect(await seen("Lease terms call", 30)).toEqual([{ title: "Lease terms call", startsAt: at(30, 11, 12).startsAt }]);
    // And from the week after on, a day later.
    expect(await actions.moveEvent(id, at(38, 11, 12), { scope: "following", at: at(37, 11, 12).startsAt })).toMatchObject({ ok: true });
    expect((await guests()).filter((e) => e.repeats).map((e) => e.guests)).toEqual([both, ["Priya Natarajan"]]);
  });

  it("an occurrence restored from Trash follows its series again", async () => {
    const id = await weekly("Team lunch", 7);
    await actions.deleteEvent(id, undefined, { scope: "this", at: tenAM(14).startsAt });
    const listed = (await deletedEvents()).find((t) => t.seriesId === id)!;
    expect(await actions.restoreEvent(listed.id)).toEqual({ ok: true });
    await actions.updateEvent(id, form("Team lunch (upstairs)", tenAM(21)), { scope: "all", at: tenAM(21).startsAt });
    expect(await seen("Team lunch", 14)).toEqual([{ title: "Team lunch (upstairs)", startsAt: tenAM(14).startsAt }]);
    expect(await q("select id from public.events where series_id = $1", [id])).toEqual([]);
  });

  it("Undo of deleting this and following works when the first occurrence is in the trash", async () => {
    const id = await weekly("Morning standup", 1);
    await actions.deleteEvent(id, undefined, { scope: "this", at: tenAM(1).startsAt });
    const ended = await actions.deleteEvent(id, undefined, { scope: "following", at: tenAM(15).startsAt });
    if (!ended.ok || !ended.undo) throw new Error("no undo");
    expect(await actions.undoEventChange(ended.undo)).toEqual({ ok: true });
    expect(await seen("Morning standup", 22)).toHaveLength(1);
  });

  it("refuses an occurrence that isn't one of the series'", async () => {
    const id = await weekly("Records review", 7);
    const wrong = at(14, 9, 10).startsAt;
    const refusal = { ok: false, message: "That event can't be found." };
    expect(await actions.moveEvent(id, at(14, 12, 13), { scope: "this", at: wrong })).toEqual(refusal);
    expect(await actions.updateEvent(id, form("Records review", at(14, 12, 13)), { scope: "this", at: wrong })).toEqual(refusal);
    expect(await actions.deleteEvent(id, undefined, { scope: "this", at: wrong })).toEqual(refusal);
    expect(await actions.moveEvent(id, at(14, 12, 13), { scope: "sometimes" as "this", at: tenAM(14).startsAt })).toEqual({ ok: false, message: "Choose which events to change." });
  });
});

describe("the other views", () => {
  const NY = "America/New_York";
  /** An event of Dana's, straight into the database: the reader is what's tested here. */
  const put = async (title: string, day: string, extra: { kind?: string; allDay?: boolean; recurrence?: string; done?: boolean } = {}) => {
    const { startsAt, endsAt } = timedAt(day, 10 * 60, 11 * 60, NY);
    const [row] = await q<{ id: string }>(
      `insert into public.events (workspace_id, kind, title, organizer_id, created_by, time_zone, all_day, starts_at, ends_at, start_date, end_date, recurrence, responsible_id, done_at, done_by)
       values ($1, $2::public.event_kind, $3, $4, $4, $5, $6::boolean, $7, $8, $9, $10, $11, $12, $13, $14) returning id`,
      [SEED.firmId, extra.kind ?? "meeting", title, dana, NY, extra.allDay ?? false, ...(extra.allDay ? [null, null, day, addDays(day, 1)] : [startsAt, endsAt, null, null]),
        extra.recurrence ?? null, extra.kind === "deadline" ? dana : null, extra.done ? new Date() : null, extra.done ? dana : null],
    );
    return row!.id;
  };

  /** Only these: earlier tests leave series that never end. */
  const mine = (week: Awaited<ReturnType<typeof calendarWeek>>, ...own: string[]) => titles(week).filter((t) => own.includes(t)).sort();

  it("reads each view's own days, and no others", async () => {
    const own = ["On the month's first day", "On its last day", "The day after"];
    // A month well past the seeded one.
    const date = addDays(today, 400);
    const days = viewDays("month", date, 0);
    await put("On the month's first day", days[0]!);
    await put("On its last day", days.at(-1)!, { allDay: true });
    await put("The day after", addDays(days.at(-1)!, 1));
    const month = await calendarWeek(date, "month");
    expect(month.days).toEqual(days);
    expect(month.cut).toBe(false);
    expect(mine(month, ...own)).toEqual(["On its last day", "On the month's first day"]);

    const day = await calendarWeek(days[0]!, "day");
    expect([day.days, mine(day, ...own)]).toEqual([[days[0]], ["On the month's first day"]]);
    expect(mine(await calendarWeek(addDays(days[0]!, -3), "4days"), ...own)).toEqual(["On the month's first day"]);
    expect(mine(await calendarWeek(addDays(days[0]!, -3), "3days"), ...own)).toEqual([]);
  });

  it("shows a weekly series on each week of a month and of Schedule's four", async () => {
    const start = viewDays("month", addDays(today, 500), 0)[1]!;
    await put("Docket call", start, { recurrence: "FREQ=WEEKLY" });
    const weeks = viewDays("month", addDays(today, 500), 0).length / 7;
    const month = await calendarWeek(addDays(today, 500), "month");
    expect(month.events.filter((e) => e.title === "Docket call")).toHaveLength(weeks);
    expect((await calendarWeek(start, "schedule")).events.filter((e) => e.title === "Docket call")).toHaveLength(4);
  });

  it("keeps a walled matter Busy in a month, and out of the year altogether", async () => {
    await as(priya, () => actions.setCalendarShown(`member:${dana}`, true));
    const month = await as(priya, () => calendarWeek(today, "month"));
    expect(titles(month).filter((t) => t.includes("Ridgeway"))).toEqual([]);
    expect(month.busy.length).toBeGreaterThan(0);
    expect(month.busy.every((b) => !("title" in b))).toBe(true);
    const year = await as(priya, () => calendarWeek(today, "year"));
    expect(titles(year).filter((t) => t.includes("Ridgeway"))).toEqual([]);
    expect(year.busy).toEqual([]);
  });

  it("reads only a year's open deadlines", async () => {
    const day = `${Number(today.slice(0, 4)) + 2}-06-15`;
    await put("Lease option notice due", day, { kind: "deadline", allDay: true });
    await put("Annual report due", day, { kind: "deadline", allDay: true, done: true });
    await put("Partner lunch", day);
    const year = await calendarWeek(day, "year");
    expect(year.days).toHaveLength(viewDays("year", day, 0).length);
    // Done ones aren't marked, so they mustn't take an open one's place among the 2,000.
    expect(titles(year)).toEqual(["Lease option notice due"]);
    expect([year.busy, year.tasks]).toEqual([[], []]);
  });

  it("says when there are more events than it reads", async () => {
    const day = addDays(today, 900);
    const { startsAt, endsAt } = timedAt(day, 10 * 60, 11 * 60, NY);
    // Due after every call on the day, and still never one of those left out.
    const due = await put("Notice of appeal due", day, { kind: "deadline" });
    await q("update public.events set starts_at = starts_at + interval '7 hours', ends_at = ends_at + interval '7 hours' where id = $1", [due]);
    await q(
      `insert into public.events (workspace_id, title, organizer_id, created_by, time_zone, starts_at, ends_at)
       select $1, 'Call ' || n, $2, $2, $3, $4, $5 from generate_series(1, 2001) n`,
      [SEED.firmId, dana, NY, startsAt, endsAt],
    );
    const full = await calendarWeek(day, "day");
    expect(full.cut).toBe("events");
    expect(full.events.length).toBeLessThanOrEqual(2000);
    expect(titles(full)).toContain("Notice of appeal due");
    await q("delete from public.events where title like 'Call %' and length(title) <= 8 and starts_at = $1", [startsAt]);
    expect((await calendarWeek(day, "day")).cut).toBe(false);
    await q("delete from public.events where title like 'Call %' and starts_at = $1", [startsAt]);
  });

  it("says when there are more tasks, or more busy times, than it reads", async () => {
    const day = addDays(today, 910);
    const { startsAt, endsAt } = timedAt(day, 10 * 60, 11 * 60, NY);
    await q(
      `insert into public.tasks (workspace_id, title, due_at, assignee_id, created_by)
       select $1, 'Chore ' || n, $2, $3, $3 from generate_series(1, 501) n`,
      [SEED.firmId, startsAt, dana],
    );
    const tasks = await calendarWeek(day, "day");
    expect([tasks.cut, tasks.tasks.length]).toEqual(["tasks", 500]);
    await q("delete from public.tasks where title like 'Chore %' and due_at = $1", [startsAt]);
    expect((await calendarWeek(day, "day")).cut).toBe(false);

    await q(
      `insert into public.events (workspace_id, title, organizer_id, created_by, time_zone, starts_at, ends_at, visibility)
       select $1, 'Busy ' || n, $2, $2, $3, $4, $5, 'private' from generate_series(1, 2001) n`,
      [SEED.firmId, sam, NY, startsAt, endsAt],
    );
    await actions.setCalendarShown(`member:${sam}`, true);
    const busy = await calendarWeek(day, "day");
    expect(busy.cut).toBe("busy");
    expect(busy.busy.length).toBe(2000);
    await actions.setCalendarShown(`member:${sam}`, false);
    await q("delete from public.events where title like 'Busy %' and starts_at = $1", [startsAt]);
    // Two bulk inserts and four reads of a full day.
  }, 60_000);
});

describe("calendar settings", () => {
  const LA = "America/Los_Angeles";
  afterAll(() => q("delete from public.calendar_preferences"));

  it("a member's own zone and week start decide the days read; a colleague keeps the firm's", async () => {
    expect(await actions.saveCalendarPrefs({ weekStart: 1, clock: "24", timeZone: LA, secondTimeZone: "America/New_York" })).toEqual({ ok: true });
    const week = await calendarWeek("2026-12-16");
    expect(week.timeZone).toBe(LA);
    expect(week.days).toEqual(weekDays("2026-12-16", 1));
    expect(week.range.from).toBe("2026-12-14T08:00:00.000Z");
    expect(week.prefs).toEqual({ weekStart: 1, clock: "24", timeZone: LA, ownTimeZone: LA, firmTimeZone: "America/New_York", secondTimeZone: "America/New_York" });
    const sams = await as(sam, () => calendarWeek("2026-12-16"));
    expect([sams.timeZone, sams.days[0], sams.prefs.clock]).toEqual(["America/New_York", "2026-12-13", "12"]);
  });

  it("drops a second zone that is the first, and follows the firm again when the own zone is cleared", async () => {
    expect(await actions.saveCalendarPrefs({ weekStart: 0, clock: "12", timeZone: LA, secondTimeZone: LA })).toEqual({ ok: true });
    expect((await calendarWeek("2026-12-16")).prefs.secondTimeZone).toBeNull();
    expect(await actions.saveCalendarPrefs({ weekStart: 0, clock: "12", timeZone: null, secondTimeZone: LA })).toEqual({ ok: true });
    const week = await calendarWeek("2026-12-16");
    expect([week.timeZone, week.prefs.ownTimeZone, week.prefs.secondTimeZone]).toEqual(["America/New_York", null, LA]);
  });

  it("refuses a zone nobody knows, naming the field, and saves nothing", async () => {
    await q("delete from public.calendar_preferences");
    expect(await actions.saveCalendarPrefs({ weekStart: 0, clock: "12", timeZone: "Mars/Olympus" })).toEqual({ ok: false, field: "timeZone", message: "Choose a time zone" });
    expect(await q("select 1 from public.calendar_preferences")).toEqual([]);
  });

  it("Find a time reads the day on the member's zone", async () => {
    // Sam is busy at 5 PM in New York on Dec 16, which is the morning of Dec 17 in Tokyo. The test makes its own
    // event: it once leaned on what earlier tests left around today, and failed once today had passed Dec 16.
    const [busy] = await q<{ id: string }>(
      `insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone, organizer_id, created_by)
       values ($1, 'meeting', 'Find a time: Sam is busy', false, '2026-12-16T22:00:00Z', '2026-12-16T23:00:00Z', 'America/New_York', $2, $2) returning id`,
      [SEED.firmId, sam],
    );
    await actions.saveCalendarPrefs({ weekStart: 0, clock: "12", timeZone: "Asia/Tokyo", secondTimeZone: null });
    const tokyo = await actions.findTime("2026-12-16", [sam]);
    await actions.saveCalendarPrefs({ weekStart: 0, clock: "12", timeZone: null, secondTimeZone: null });
    const ny = await actions.findTime("2026-12-16", [sam]);
    expect(tokyo.ok && ny.ok).toBe(true);
    // Sam's 9 to 5 in New York is the evening of Dec 16 to the morning of Dec 17 in Tokyo: only its start is on Tokyo's Dec 16.
    expect(tokyo.ok && tokyo.people[0]!.hours.timeZone).toBe("America/New_York");
    expect(JSON.stringify(tokyo)).not.toEqual(JSON.stringify(ny));
    expect(ny.ok && ny.people[0]!.busy.some((b) => b.from === "2026-12-16T22:00:00.000Z")).toBe(true);
    expect(tokyo.ok && tokyo.people[0]!.busy.some((b) => b.from === "2026-12-16T22:00:00.000Z")).toBe(false);
    await q("delete from public.events where id = $1", [busy!.id]);
  });
});
