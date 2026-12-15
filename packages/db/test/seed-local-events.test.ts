import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { localEvents } from "../src/seed-events";
import { seedLocalFirm } from "../src/seed";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * The local firm's calendar (seed-events.ts): about forty events and six deadlines from three weeks before the
 * firm's today to three weeks after, so the week view opens full wherever the demo is run. Sam has one private
 * event; the Ridgeway acquisition is walled, so Priya sees its events as Busy (and its deadline not at all: a
 * deadline isn't busy time).
 */
const { dana, sam, priya } = SEED.people;
const MATTER_CLIENT: Record<string, string> = {
  [SEED.matters.contractDispute]: SEED.clients.bellhaven,
  [SEED.matters.leaseRenewal]: SEED.clients.bellhaven,
  [SEED.matters.ridgewayAcquisition]: SEED.clients.ridgeway,
};
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe("localEvents", () => {
  const today = "2026-12-13"; // a Sunday, which starts the week on screen: its working days are the 14th to the 18th
  const events = localEvents(today);

  it("fills the week on screen, which starts on Sunday, even when today is Saturday", () => {
    const saturday = localEvents("2026-12-19");
    expect(saturday.map((e) => (e.allDay ? e.startDate : e.day))).toEqual(events.map((e) => (e.allDay ? e.startDate : e.day)));
  });

  it("is the same for the same day, and moves with the day", () => {
    expect(localEvents(today)).toEqual(events);
    const nextWeek = localEvents(addDays(today, 7));
    expect(nextWeek.map((e) => e.id)).toEqual(events.map((e) => e.id));
    expect(nextWeek.map((e) => (e.allDay ? e.startDate : e.day))).toEqual(events.map((e) => addDays(e.allDay ? e.startDate : e.day, 7)));
  });

  it("is about forty events and six deadlines with unique ids, from three weeks before to three weeks after", () => {
    const deadlines = events.filter((e) => e.kind === "deadline");
    expect(deadlines).toHaveLength(6);
    expect(events.length - deadlines.length).toBeGreaterThanOrEqual(36);
    expect(events.length - deadlines.length).toBeLessThanOrEqual(44);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
    const days = events.map((e) => (e.allDay ? e.startDate : e.day)).sort();
    expect(days[0]! >= "2026-11-22").toBe(true);
    expect(days.at(-1)! <= "2027-01-09").toBe(true);
    // The week on screen is the fullest.
    const thisWeek = days.filter((d) => d >= "2026-12-13" && d <= "2026-12-19");
    expect(thisWeek.length).toBeGreaterThanOrEqual(12);
  });

  it("puts every event but the out-of-office on a client or one of its matters", () => {
    for (const e of events) {
      if (e.kind === "out_of_office") {
        expect(e.clientId).toBeNull();
        expect(e.matterId).toBeNull();
        continue;
      }
      expect(e.clientId).not.toBeNull();
      if (e.matterId) expect(MATTER_CLIENT[e.matterId]).toBe(e.clientId);
    }
  });

  it("keeps team and walled matters' events with their teams", () => {
    for (const e of events) {
      if (e.matterId === SEED.matters.leaseRenewal) expect([dana, priya]).toContain(e.organizerId);
      if (e.matterId === SEED.matters.ridgewayAcquisition) expect([dana, sam]).toContain(e.organizerId);
    }
  });

  it("has one private event, Sam's, and several on the walled Ridgeway acquisition", () => {
    const hidden = events.filter((e) => e.visibility === "private");
    expect(hidden).toHaveLength(1);
    expect(hidden[0]!.organizerId).toBe(sam);
    expect(events.filter((e) => e.matterId === SEED.matters.ridgewayAcquisition).length).toBeGreaterThanOrEqual(3);
  });

  it("has every kind, and exactly one out-of-office, all day, over a weekend", () => {
    const kinds = new Set(events.map((e) => e.kind));
    expect([...kinds].sort()).toEqual(["consultation", "deadline", "deposition", "hearing", "meeting", "out_of_office"]);
    const away = events.filter((e) => e.kind === "out_of_office");
    expect(away).toHaveLength(1);
    const [ooo] = away;
    expect(ooo!.allDay).toBe(true);
    if (!ooo!.allDay) return;
    const spanned = Array.from({ length: (Date.parse(ooo!.endDate) - Date.parse(ooo!.startDate)) / 86_400_000 }, (_, i) => addDays(ooo!.startDate, i));
    expect(spanned.some((d) => weekday(d) === 0 || weekday(d) === 6)).toBe(true);
  });

  it("puts nothing else on a weekend, and keeps timed events within working hours", () => {
    for (const e of events) {
      if (e.allDay) continue;
      expect([0, 6]).not.toContain(weekday(e.day));
      const [h, m] = e.start.split(":").map(Number) as [number, number];
      expect(h * 60 + m).toBeGreaterThanOrEqual(8 * 60);
      expect(h * 60 + m + e.minutes).toBeLessThanOrEqual(18 * 60);
      expect(e.minutes).toBeGreaterThan(0);
    }
  });

  it("fills in what each kind needs, with synthetic places and video links", () => {
    for (const e of events) {
      if (e.kind === "hearing") expect(e.court && e.judge && e.courtroom).toBeTruthy();
      if (e.kind === "deposition") expect(e.deponent && e.courtReporter).toBeTruthy();
      if (e.videoUrl) expect(e.videoUrl).toMatch(/^https:\/\/meet\.example\/[a-z0-9-]+$/);
      expect(e.title.length).toBeGreaterThan(0);
      expect(e.title.length).toBeLessThanOrEqual(300);
    }
    expect(events.some((e) => e.videoUrl)).toBe(true);
    expect(events.some((e) => e.location)).toBe(true);
  });

  it("has side-by-side events in Dana's own week", () => {
    const danas = events.filter((e) => !e.allDay && e.organizerId === dana && e.day >= "2026-12-14" && e.day <= "2026-12-18");
    const overlaps = danas.some((a, i) =>
      danas.some((b, j) => {
        if (i === j || a.allDay || b.allDay || a.day !== b.day) return false;
        const start = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
        return start(a.start) < start(b.start) + b.minutes && start(b.start) < start(a.start) + a.minutes;
      }),
    );
    expect(overlaps).toBe(true);
  });

  it("has a few invitations, answered and not, and none to someone a wall keeps out", () => {
    const invited = events.filter((e) => e.guests.length > 0);
    expect(invited.length).toBeGreaterThanOrEqual(5);
    const answers = invited.flatMap((e) => [...e.guests.map((g) => g.response), ...e.occurrenceAnswers.map((a) => a.response)]);
    expect([...new Set(answers)].sort()).toEqual(["maybe", "needs_action", "no", "yes"]);
    for (const e of invited) {
      expect(["deadline", "out_of_office"]).not.toContain(e.kind);
      expect(e.guests.map((g) => g.userId)).not.toContain(e.organizerId);
      if (e.matterId === SEED.matters.ridgewayAcquisition) expect(e.guests.map((g) => g.userId)).not.toContain(priya);
    }
    // Dana opens the week on screen with an invitation waiting for her answer.
    const waiting = invited.filter((e) => !e.allDay && e.day >= "2026-12-14" && e.day <= "2026-12-18" && e.guests.some((g) => g.userId === dana && g.response === "needs_action"));
    expect(waiting.length).toBeGreaterThan(0);
  });

  it("makes the week in review a weekly series from two weeks back, with one occurrence moved, one deleted, and two answered on their own", () => {
    const series = events.filter((e) => e.recurrence !== null);
    expect(series).toHaveLength(1);
    const [review] = series;
    expect(review).toMatchObject({ title: "Bellhaven: week in review", recurrence: "FREQ=WEEKLY;BYDAY=FR", organizerId: dana, allDay: false, day: "2026-12-04", start: "16:00", exceptionOf: null, deleted: false });
    expect(review!.guests).toEqual([
      { userId: sam, response: "yes", note: null },
      { userId: priya, response: "yes", note: null },
    ]);
    // Priya declined this week's, on her day out, with her away message; Sam can't make next week's.
    expect(review!.occurrenceAnswers).toEqual([
      { userId: priya, day: "2026-12-18", response: "no", note: "Out of office. I'll reply when I'm back." },
      { userId: sam, day: "2026-12-25", response: "no", note: null },
    ]);

    const exceptions = events.filter((e) => e.exceptionOf !== null);
    expect(exceptions.map((e) => e.exceptionOf)).toEqual([
      { seriesId: review!.id, day: "2026-12-11", start: "16:00" },
      { seriesId: review!.id, day: "2027-01-01", start: "16:00" },
    ]);
    const [deleted, moved] = exceptions;
    // Last week's was called off: in the trash, as the series had it.
    expect(deleted).toMatchObject({ deleted: true, allDay: false, day: "2026-12-11", start: "16:00", minutes: 30, title: review!.title, organizerId: dana, recurrence: null });
    // The one in two weeks moves to the Thursday, with the series' guests and their answers.
    expect(moved).toMatchObject({ deleted: false, allDay: false, day: "2026-12-31", start: "16:00", minutes: 30, title: review!.title, matterId: review!.matterId, videoUrl: review!.videoUrl });
    expect(moved!.guests).toEqual(review!.guests);
    for (const e of events) if (e !== review) expect(e.occurrenceAnswers).toEqual([]);
  });
});

describe("the local firm's seeded calendar", () => {
  let pg: TestPg;
  beforeAll(async () => {
    pg = await createTestDb();
    await seedTestFirm(pg);
  }, 60_000);

  const firmToday = async () =>
    (await pg.query<{ today: string }>("select to_char((now() at time zone timezone)::date, 'YYYY-MM-DD') as today from public.workspaces where id = $1", [SEED.firmId]))
      .rows[0]!.today;

  it("is in the database, at the firm's wall-clock times", async () => {
    const expected = localEvents(await firmToday());
    const rows = await pg.query<{ id: string; local: string | null }>(
      `select id, to_char(starts_at at time zone time_zone, 'YYYY-MM-DD HH24:MI') as local from public.events where workspace_id = $1`,
      [SEED.firmId],
    );
    expect(rows.rows).toHaveLength(expected.length);
    const byId = new Map(rows.rows.map((r) => [r.id, r.local]));
    for (const e of expected) expect(byId.get(e.id)).toBe(e.allDay ? null : `${e.day} ${e.start}`);
  });

  it("isn't added twice", async () => {
    const count = async () => Number((await pg.query<{ n: string }>("select count(*) as n from public.events where workspace_id = $1", [SEED.firmId])).rows[0]!.n);
    const before = await count();
    await seedLocalFirm(testSpectorDb(pg));
    expect(await count()).toBe(before);
  });

  it("hides Sam's private event and the Ridgeway acquisition's from Priya, who sees them as Busy", async () => {
    const all = localEvents(await firmToday());
    const unseen = all.filter((e) => e.visibility === "private" || e.matterId === SEED.matters.ridgewayAcquisition).map((e) => e.id);
    const seen = await asUser(pg, priya, async (tx) => (await tx.query<{ id: string }>("select id from public.events")).rows.map((r) => r.id));
    expect(seen.length).toBe(all.length - unseen.length);
    for (const id of unseen) expect(seen).not.toContain(id);

    const busy = await asUser(pg, priya, async (tx) =>
      (
        await tx.query<{ n: string }>("select count(*) as n from public.busy_blocks($1, $2::uuid[], now() - interval '30 days', now() + interval '30 days')", [
          SEED.firmId,
          [dana, sam],
        ])
      ).rows[0]!.n,
    );
    // A deadline is never busy time, walled or not. Each event is a block on its organizer's calendar and on each
    // guest's who hasn't declined.
    const unseenBusy = all
      .filter((e) => unseen.includes(e.id) && e.kind !== "deadline")
      .flatMap((e) => [e.organizerId, ...e.guests.filter((g) => g.response !== "no").map((g) => g.userId)])
      .filter((who) => who === dana || who === sam);
    expect(Number(busy)).toBe(unseenBusy.length);
  });

  it("has the invitations with their answers", async () => {
    const all = localEvents(await firmToday());
    const rows = await pg.query<{ event_id: string; user_id: string; response: string; note: string | null }>(
      "select event_id, user_id, response, note from public.event_guests where workspace_id = $1",
      [SEED.firmId],
    );
    expect(rows.rows).toHaveLength(all.flatMap((e) => e.guests).length);
    for (const e of all) {
      for (const g of e.guests) expect(rows.rows.find((r) => r.event_id === e.id && r.user_id === g.userId)?.response).toBe(g.response);
    }
  });

  it("has the week in review as a series: its exceptions and answers name their occurrence by its original start, and Dana heard each answer", async () => {
    const all = localEvents(await firmToday());
    const review = all.find((e) => e.recurrence !== null)!;
    const start = review.allDay ? null : review.start;
    const series = await pg.query<{ recurrence: string | null; repeats_until: string | null }>("select recurrence, repeats_until from public.events where id = $1", [review.id]);
    expect(series.rows).toEqual([{ recurrence: "FREQ=WEEKLY;BYDAY=FR", repeats_until: null }]);

    // A key is the occurrence's original start, as an instant: the series' time on that day, on the firm's clock.
    const local = "to_char(occurrence::timestamptz at time zone w.timezone, 'YYYY-MM-DD HH24:MI')";
    const exceptions = await pg.query<{ id: string; occurrence: string; original: string; deleted: boolean }>(
      `select e.id, e.occurrence, ${local} as original, e.deleted_at is not null as deleted
       from public.events e join public.workspaces w on w.id = e.workspace_id where e.series_id = $1 order by e.occurrence`,
      [review.id],
    );
    const expected = all.filter((e) => e.exceptionOf);
    expect(exceptions.rows.map((r) => ({ id: r.id, original: r.original, deleted: r.deleted }))).toEqual(
      expected.map((e) => ({ id: e.id, original: `${e.exceptionOf!.day} ${e.exceptionOf!.start}`, deleted: e.deleted })),
    );
    for (const r of exceptions.rows) expect(r.occurrence).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/);

    const answers = await pg.query<{ user_id: string; occurrence: string; original: string; response: string; note: string | null }>(
      `select a.user_id, a.occurrence, ${local} as original, a.response, a.note
       from public.event_occurrence_answers a join public.workspaces w on w.id = a.workspace_id where a.event_id = $1 order by original`,
      [review.id],
    );
    expect(answers.rows.map(({ occurrence: _, ...r }) => r)).toEqual(
      review.occurrenceAnswers.map((a) => ({ user_id: a.userId, original: `${a.day} ${start}`, response: a.response, note: a.note })),
    );
    // Priya's on her out-of-office Friday is declined with her away message.
    expect(answers.rows.find((r) => r.user_id === priya)).toMatchObject({ response: "no", note: "Out of office. I'll reply when I'm back." });

    // Each answer told Dana, the organizer, with the occurrence it was to; the newest is Sam's.
    const notices = await pg.query<{ actor_id: string; detail: string; occurrence: string; read: boolean }>(
      "select actor_id, detail, occurrence, read_at is not null as read from public.notifications where user_id = $1 and kind = 'rsvp' and event_id = $2 order by created_at desc",
      [dana, review.id],
    );
    expect(notices.rows).toEqual(
      [...answers.rows].reverse().map((a) => ({ actor_id: a.user_id, detail: a.response, occurrence: a.occurrence, read: false })),
    );
    expect(notices.rows[0]!.actor_id).toBe(sam);
  });
});
