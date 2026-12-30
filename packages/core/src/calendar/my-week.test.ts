import { describe, expect, it } from "vitest";
import { hoursAndMinutes, myWeek, type OwnEvent } from "./my-week";
import { defaultHours } from "./people";

const NY = "America/New_York";
const [ME, SAM] = ["me", "sam"];
const DAYS = ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"];
/** Tuesday, 11 AM in New York. */
const NOW = new Date("2026-12-15T16:00:00Z");
/** New York hours on a day of that week: "10:00" is 15:00 UTC. */
const at = (day: number, time: string) => new Date(Date.parse(`2026-12-${day}T${time}:00Z`) + 5 * 3_600_000).toISOString();

const event = (id: string, over: Partial<OwnEvent> = {}): OwnEvent => ({
  id,
  kind: "meeting",
  title: id,
  allDay: false,
  startsAt: at(17, "10:00"),
  endsAt: at(17, "11:00"),
  startDate: null,
  seriesId: null,
  occurrence: null,
  client: null,
  matter: null,
  organizer: { id: ME! },
  myResponse: null,
  deadline: null,
  ...over,
});
const time = (id: string, day: number, from: string, to: string, over: Partial<OwnEvent> = {}) => event(id, { startsAt: at(day, from), endsAt: at(day, to), ...over });
const due = (id: string, day: string, over: Partial<NonNullable<OwnEvent["deadline"]>> = {}) =>
  event(id, { kind: "deadline", allDay: true, startsAt: null, endsAt: null, startDate: day, organizer: { id: SAM! }, deadline: { responsible: { id: ME! }, backup: null, done: null, ...over } });
const week = (events: OwnEvent[], over: Partial<Parameters<typeof myWeek>[0]> = {}) => myWeek({ events, tasks: [], days: DAYS, hours: defaultHours(NY), me: ME!, now: NOW, timeZone: NY, ...over });

describe("deadlines in my week", () => {
  it("are those they're responsible for or back up, not done, the soonest first, with what's late", () => {
    const got = week(
      [due("later", "2026-12-18"), due("late", "2026-12-14"), due("backed", "2026-12-16", { responsible: { id: SAM! }, backup: { id: ME! } }), due("sam's", "2026-12-16", { responsible: { id: SAM! } }), due("done", "2026-12-16", { done: { at: "x" } })],
      { late: [{ id: "older", at: null, title: "older", day: "2026-12-01", overdue: true, backup: false, matter: null, client: null }] },
    );
    expect(got.deadlines.map((d) => [d.id, d.overdue, d.backup])).toEqual([
      ["older", true, false],
      ["late", true, false],
      ["backed", false, true],
      ["later", false, false],
    ]);
  });

  it("one with an hour falls on its day in their zone, and today's isn't late", () => {
    const late = due("evening", "", {});
    const got = week([{ ...late, allDay: false, startDate: null, startsAt: "2026-12-17T01:00:00.000Z", endsAt: "2026-12-17T01:00:00.000Z" }, due("today", "2026-12-15")]);
    expect(got.deadlines.map((d) => [d.id, d.day, d.overdue])).toEqual([
      ["today", "2026-12-15", false],
      ["evening", "2026-12-16", false],
    ]);
  });
});

describe("double bookings", () => {
  const ids = (events: OwnEvent[]) => week(events).clashes.map((c) => [c.day, ...c.events.map((e) => e.id)]);

  it("are times that overlap, a run of them together, and not ones that only touch", () => {
    expect(ids([time("a", 17, "10:00", "11:30"), time("b", 17, "11:00", "12:00"), time("c", 17, "11:45", "12:30"), time("d", 17, "12:30", "13:00"), time("e", 18, "09:00", "10:00")])).toEqual([["2026-12-17", "a", "b", "c"]]);
    expect(ids([time("long", 17, "09:00", "17:00"), time("x", 17, "10:00", "10:30"), time("y", 17, "16:00", "16:30")])).toEqual([["2026-12-17", "long", "x", "y"]]);
  });

  it("are of what they're going to, say which they haven't answered, and leave out what's over", () => {
    const invited = (myResponse: OwnEvent["myResponse"]) => ({ organizer: { id: SAM! }, myResponse });
    expect(ids([time("a", 17, "10:00", "11:00"), time("no", 17, "10:00", "11:00", invited("no"))])).toEqual([]);
    expect(ids([time("a", 17, "10:00", "11:00"), time("somebody else's", 17, "10:00", "11:00", invited(null))])).toEqual([]);
    expect(ids([time("over", 15, "08:00", "10:00"), time("over too", 15, "09:00", "10:30")])).toEqual([]);
    expect(ids([time("a", 17, "10:00", "11:00"), event("all day", { allDay: true, startsAt: null, endsAt: null, startDate: "2026-12-17" })])).toEqual([]);
    const [clash] = week([time("a", 17, "10:00", "11:00"), time("b", 17, "10:30", "11:00", invited("needs_action")), time("c", 17, "10:30", "11:00", invited("maybe"))]).clashes;
    expect(clash!.events.map((e) => [e.id, e.unanswered])).toEqual([
      ["a", false],
      ["b", true],
      ["c", false],
    ]);
  });
});

describe("full days", () => {
  it("have three quarters of their working hours taken, counting an hour booked twice once and nothing outside them", () => {
    const got = week([time("a", 17, "09:00", "13:00"), time("b", 17, "11:00", "15:00"), time("night", 17, "18:00", "23:00"), time("c", 18, "09:00", "14:30"), time("sat", 19, "09:00", "17:00")]);
    expect(got.full).toEqual([{ day: "2026-12-17", booked: 360, open: 480 }]);
  });

  it("aren't days gone by, and count what's over of today", () => {
    const got = week([time("monday", 14, "09:00", "17:00"), time("morning", 15, "09:00", "10:30"), time("rest", 15, "11:00", "16:00")]);
    expect(got.full).toEqual([{ day: "2026-12-15", booked: 390, open: 480 }]);
  });

  it("are read on the hours' own clock, and nobody who keeps none has one", () => {
    const abroad = { ...defaultHours("Europe/London"), days: [4] };
    // 9 to 5 in London is 4 AM to noon in New York.
    expect(week([time("a", 17, "05:00", "11:30")], { hours: abroad }).full).toEqual([{ day: "2026-12-17", booked: 390, open: 480 }]);
    expect(week([time("a", 17, "00:00", "23:00")], { hours: { ...abroad, days: [] } }).full).toEqual([]);
  });
});

describe("tasks", () => {
  it("are late once their hour has passed, the soonest first", () => {
    const task = (id: string, dueAt: string) => ({ id, title: id, dueAt, matter: null, client: null });
    const got = week([], { tasks: [task("later", at(17, "17:00")), task("this morning", at(15, "10:00"))] });
    expect(got.tasks.map((t) => [t.id, t.overdue])).toEqual([
      ["this morning", true],
      ["later", false],
    ]);
  });
});

it("hours and minutes are said as people say them", () => {
  expect([0, 45, 60, 390].map(hoursAndMinutes)).toEqual(["0 min", "45 min", "1 h", "6 h 30 min"]);
});
