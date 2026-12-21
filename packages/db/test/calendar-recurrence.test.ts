import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 4b, task 1: recurrence. A series is one event with a rule (the RRULE subset Google's Repeat
 * menu makes); an occurrence changed or deleted on its own is an exception row pointing at it. A guest answers one
 * occurrence in event_occurrence_answers, never by adding a row to the organizer's calendar. Busy time returns a
 * series once, with what the week needs to work out its occurrences. Hale & Ortiz LLP is synthetic; every name is
 * invented.
 *
 * Priya leads the walled Falcon matter. Sam, Dev and Rachel are off the wall.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e0b01"; // owner
const SAM = "00000000-0000-4000-8000-0000000e0b02"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000e0b03"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000e0b04"; // attorney

let db: TestPg;
let firm: string;
let acmeMatter: string;
let falcon: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<{ code?: string; message: string }> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return { code: (err as { code?: string }).code, message: (err as Error).message };
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

interface Event {
  title?: string;
  kind?: string;
  matter?: string | null;
  starts?: string;
  ends?: string;
  recurrence?: string | null;
  repeatsUntil?: string | null;
  seriesId?: string | null;
  occurrence?: string | null;
}
/**
 * A weekly-on-Tuesday meeting on the Acme dispute, 10 to 11 AM in New York from Tue Dec 15, 2026, unless told
 * otherwise; `seriesId` and `occurrence` make it an exception.
 */
const event = (tx: TestTx, e: Event = {}) =>
  id(
    `insert into public.events (workspace_id, kind, title, matter_id, all_day, starts_at, ends_at, time_zone, recurrence, repeats_until, series_id, occurrence)
     values ($1, $2::public.event_kind, $3, $4, false, $5, $6, 'America/New_York', $7, $8, $9, $10) returning id`,
    [
      firm,
      e.kind ?? "meeting",
      e.title ?? "Acme weekly",
      e.matter === undefined ? acmeMatter : e.matter,
      e.starts ?? "2026-12-15T15:00:00Z",
      e.ends ?? "2026-12-15T16:00:00Z",
      e.recurrence === undefined ? (e.seriesId ? null : "FREQ=WEEKLY;BYDAY=TU") : e.recurrence,
      e.repeatsUntil ?? null,
      e.seriesId ?? null,
      e.occurrence ?? null,
    ],
    tx,
  );
const invite = (tx: TestTx, ev: string, guest: string) =>
  tx.query("insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3)", [ev, firm, guest]);
const answerOne = (tx: TestTx, ev: string, occurrence: string, response: string, note: string | null = null, user = DEV) =>
  tx.query("insert into public.event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response, note) values ($1, $2, $3, $4, $5, $6)", [
    ev,
    firm,
    occurrence,
    user,
    response,
    note,
  ]);
const guestRow = (tx: TestTx, ev: string, guest: string) =>
  one<{ response: string; note: string | null }>("select response, note from public.event_guests where event_id = $1 and user_id = $2", [ev, guest], tx);
/** The second Tuesday's occurrence, Dec 22. */
const DEC_22 = "2026-12-22T15:00:00.000Z";
const DEC_29 = "2026-12-29T15:00:00.000Z";

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Hale & Ortiz LLP', $1, 'America/New_York') returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [
    firm,
    SAM,
    PRIYA,
    DEV,
  ]);
  const acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  acmeMatter = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme supply dispute', 'open', 'Litigation', $3) returning id", [
    firm,
    acme,
    RACHEL,
  ]);
  const falconClient = await id(
    "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id",
    [firm, RACHEL],
  );
  falcon = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3) returning id", [
    firm,
    falconClient,
    PRIYA,
  ]);
}, 60_000);

describe("series", () => {
  it("only meetings, hearings, depositions and consultations repeat, and only by the menu's rules", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const ok = await event(tx, { recurrence: "FREQ=MONTHLY;INTERVAL=2;BYDAY=-1FR;UNTIL=20270630", repeatsUntil: "2027-06-30" });
      const deadline = await refused(tx, () =>
        tx.query(
          `insert into public.events (workspace_id, kind, title, all_day, start_date, end_date, time_zone, recurrence)
           values ($1, 'deadline', 'Brief due', true, '2026-12-21', '2026-12-22', 'America/New_York', 'FREQ=DAILY')`,
          [firm],
        ),
      );
      const away = await refused(tx, () => event(tx, { kind: "out_of_office", matter: null, recurrence: "FREQ=DAILY" }));
      const hourly = await refused(tx, () => event(tx, { recurrence: "FREQ=HOURLY" }));
      const setpos = await refused(tx, () => event(tx, { recurrence: "FREQ=WEEKLY;BYSETPOS=1" }));
      const tooMany = await refused(tx, () => event(tx, { recurrence: "FREQ=DAILY;COUNT=731" }));
      const untilAlone = await refused(tx, () => event(tx, { recurrence: null, repeatsUntil: "2027-01-01" }));
      const late = await refused(tx, () => event(tx, { recurrence: "FREQ=DAILY;UNTIL=20261214" }));
      const until = await one<{ repeats_until: string }>("select to_json(repeats_until) #>> '{}' as repeats_until from public.events where id = $1", [ok], tx);
      return { until: until.repeats_until, refused: [deadline, away, hourly, setpos, tooMany, untilAlone, late].map((r) => [r.code, r.message]) };
    });
    expect(got.until).toBe("2027-06-30");
    expect(got.refused).toEqual([
      ["23514", expect.stringMatching(/events_repeat_kind/)],
      ["23514", expect.stringMatching(/events_repeat_kind/)],
      ["23514", expect.stringMatching(/events_repeat_rule/)],
      ["23514", expect.stringMatching(/events_repeat_rule/)],
      ["23514", expect.stringMatching(/events_repeat_rule/)],
      ["23514", expect.stringMatching(/events_repeats_until/)],
      ["23514", "Ends before it starts."],
    ]);
  });

  it("an exception belongs to its organizer's series, once per occurrence, and its place never changes", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const series = await event(tx);
      const moved = await event(tx, { seriesId: series, occurrence: DEC_22, starts: "2026-12-23T15:00:00Z", ends: "2026-12-23T16:00:00Z" });
      const twice = await refused(tx, () => event(tx, { seriesId: series, occurrence: DEC_22 }));
      const repeating = await refused(tx, () => event(tx, { seriesId: series, occurrence: DEC_29, recurrence: "FREQ=DAILY" }));
      const half = await refused(tx, () => event(tx, { seriesId: series, occurrence: null }));
      const single = await event(tx, { recurrence: null, title: "One-off" });
      const ofSingle = await refused(tx, () => event(tx, { seriesId: single, occurrence: "2026-12-15T15:00:00.000Z" }));
      const replaced = await refused(tx, () => tx.query("update public.events set occurrence = $2 where id = $1", [moved, DEC_29]));
      const stopRepeating = await refused(tx, () => tx.query("update public.events set recurrence = null where id = $1", [series]));
      await actAs(tx, RACHEL);
      const othersSeries = await refused(tx, () => event(tx, { seriesId: series, occurrence: DEC_29 }));
      const rachelDeletes = await tx.query("delete from public.events where id = $1", [moved]);
      await actAs(tx, SAM);
      const singleDeleted = await tx.query("delete from public.events where id = $1", [single]);
      const samDeletes = await tx.query("delete from public.events where id = $1", [moved]);
      return {
        codes: [twice, repeating, half, ofSingle, replaced, stopRepeating, othersSeries].map((r) => r.code),
        deleted: [rachelDeletes.affectedRows, singleDeleted.affectedRows, samDeletes.affectedRows],
      };
    });
    expect(got.codes).toEqual(["23505", "23514", "23514", "23514", "23514", "23514", "23514"]);
    // Only the organizer takes an exception away, and nobody hard-deletes a single event (it goes to the trash).
    expect(got.deleted).toEqual([0, 0, 1]);
  });
});

describe("answers to one occurrence", () => {
  it("a guest answers one occurrence and the organizer hears with its date; nobody else answers it", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const series = await event(tx, { title: "Acme standing call" });
      await invite(tx, series, DEV);
      await actAs(tx, DEV);
      await answerOne(tx, series, DEC_22, "no", "  In court  ");
      const row = await one<{ note: string; stamped: boolean }>(
        "select note, responded_at is not null as stamped from public.event_occurrence_answers where event_id = $1 and occurrence = $2",
        [series, DEC_22],
        tx,
      );
      const forSam = await refused(tx, () => answerOne(tx, series, DEC_29, "yes", null, SAM));
      await actAs(tx, RACHEL);
      const notGuest = await refused(tx, () => answerOne(tx, series, DEC_29, "yes", null, RACHEL));
      await actAs(tx, SAM);
      const single = await event(tx, { recurrence: null, title: "One-off" });
      await invite(tx, single, DEV);
      await actAs(tx, DEV);
      const ofSingle = await refused(tx, () => answerOne(tx, single, "2026-12-15T15:00:00.000Z", "yes"));
      await tx.query("update public.event_occurrence_answers set response = 'maybe' where event_id = $1 and occurrence = $2", [series, DEC_22]);
      await actAs(tx, SAM);
      const notices = (
        await tx.query<{ kind: string; detail: string; occurrence: string; actor_id: string }>(
          "select kind, detail, occurrence, actor_id from public.notifications where event_id = $1 and user_id = $2",
          [series, SAM],
        )
      ).rows;
      // The organizer clears answers on his series (as "all events" or a new time does); a guest only their own.
      const cleared = await tx.query("delete from public.event_occurrence_answers where event_id = $1", [series]);
      return { row, codes: [forSam.code, notGuest.code, ofSingle.code], notices, cleared: cleared.affectedRows };
    });
    expect(got.row).toEqual({ note: "In court", stamped: true });
    expect(got.codes).toEqual(["42501", "42501", "42501"]);
    // Made in one transaction, so in no telling order: sorted by answer.
    expect(got.notices.sort((a, b) => a.detail.localeCompare(b.detail))).toEqual([
      { kind: "rsvp", detail: "maybe", occurrence: DEC_22, actor_id: DEV },
      { kind: "rsvp", detail: "no", occurrence: DEC_22, actor_id: DEV },
    ]);
    expect(got.cleared).toBe(1);
  });

  it("a guest copied onto an exception keeps their answer to it, else to the series, and isn't told they were invited again", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const series = await event(tx, { title: "Acme team sync" });
      await invite(tx, series, DEV);
      await actAs(tx, DEV);
      await tx.query("update public.event_guests set response = 'yes' where event_id = $1 and user_id = $2", [series, DEV]);
      await answerOne(tx, series, DEC_22, "maybe", "Might be late");
      await actAs(tx, SAM);
      const moved = await event(tx, { seriesId: series, occurrence: DEC_22, starts: "2026-12-22T17:00:00Z", ends: "2026-12-22T18:00:00Z" });
      await invite(tx, moved, DEV);
      const renamed = await event(tx, { seriesId: series, occurrence: DEC_29, starts: DEC_29, ends: "2026-12-29T16:00:00Z", title: "Acme team sync (year end)" });
      await invite(tx, renamed, DEV);
      await invite(tx, renamed, RACHEL);
      const rows = { moved: await guestRow(tx, moved, DEV), renamed: await guestRow(tx, renamed, DEV), rachel: await guestRow(tx, renamed, RACHEL) };
      // Each person reads only their own notices.
      const invitesFor = async (user: string) => {
        await actAs(tx, user);
        return (await tx.query<{ event_id: string }>("select event_id from public.notifications where kind = 'invite' and event_id = any($1::uuid[])", [[moved, renamed]])).rows.map((r) => r.event_id);
      };
      return { ...rows, invites: { dev: await invitesFor(DEV), rachel: await invitesFor(RACHEL) }, renamedId: renamed };
    });
    expect(got.moved).toEqual({ response: "maybe", note: "Might be late" });
    expect(got.renamed).toEqual({ response: "yes", note: null });
    expect(got.rachel).toEqual({ response: "needs_action", note: null });
    expect(got.invites).toEqual({ dev: [], rachel: [got.renamedId] });
  });

  it("answering the series answers every occurrence, the changed ones too, and the organizer hears once", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const series = await event(tx, { title: "Acme check-in" });
      await invite(tx, series, DEV);
      const moved = await event(tx, { seriesId: series, occurrence: DEC_22, starts: "2026-12-22T19:00:00Z", ends: "2026-12-22T20:00:00Z" });
      await invite(tx, moved, DEV);
      await actAs(tx, DEV);
      await answerOne(tx, series, DEC_29, "no");
      await tx.query("update public.event_guests set response = 'maybe', note = 'Depends on the hearing' where event_id = $1 and user_id = $2", [moved, DEV]);
      await tx.query("update public.event_guests set response = 'yes' where event_id = $1 and user_id = $2", [series, DEV]);
      const left = (await tx.query("select occurrence from public.event_occurrence_answers where event_id = $1", [series])).rows;
      await actAs(tx, SAM);
      const notices = (
        await tx.query<{ event_id: string; detail: string; occurrence: string | null }>(
          "select event_id, detail, occurrence from public.notifications where user_id = $1 and kind = 'rsvp' and event_id = any($2::uuid[])",
          [SAM, [series, moved]],
        )
      ).rows;
      return { moved: await guestRow(tx, moved, DEV), left, notices, series, movedId: moved };
    });
    expect(got.moved).toEqual({ response: "yes", note: null });
    expect(got.left).toEqual([]);
    expect(got.notices.sort((a, b) => a.detail.localeCompare(b.detail))).toEqual([
      { event_id: got.movedId, detail: "maybe", occurrence: null },
      { event_id: got.series, detail: "no", occurrence: DEC_29 },
      { event_id: got.series, detail: "yes", occurrence: null },
    ]);
  });

  it("out of office doesn't decline a series", async () => {
    const got = await asUser(db, DEV, async (tx) => {
      await tx.query(
        `insert into public.events (workspace_id, kind, title, all_day, start_date, end_date, time_zone, decline_invites)
         values ($1, 'out_of_office', 'Vacation', true, '2026-12-14', '2026-12-19', 'America/New_York', true)`,
        [firm],
      );
      await actAs(tx, SAM);
      const series = await event(tx, { title: "Acme review" });
      await invite(tx, series, DEV);
      return guestRow(tx, series, DEV);
    });
    expect(got.response).toBe("needs_action");
  });
});

describe("series_exceptions", () => {
  it("gives a series' readers the keys of all its exceptions, private or deleted ones too, and nobody else any", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const series = await event(tx, { title: "Acme standing review" });
      const hidden = await event(tx, { seriesId: series, occurrence: DEC_22, starts: "2026-12-22T19:00:00Z", ends: "2026-12-22T20:00:00Z" });
      await tx.query("update public.events set visibility = 'private' where id = $1", [hidden]);
      const gone = await event(tx, { seriesId: series, occurrence: DEC_29, starts: DEC_29, ends: "2026-12-29T16:00:00Z" });
      await tx.query("update public.events set deleted_at = now() where id = $1", [gone]);
      await actAs(tx, PRIYA);
      const falconKeys = await event(tx, { title: "Falcon sync", matter: falcon });
      await event(tx, { seriesId: falconKeys, occurrence: DEC_22, matter: falcon });
      const keys = (as: string) =>
        actAs(tx, as).then(() =>
          tx
            .query<{ series_id: string; occurrence: string }>("select series_id, occurrence from public.series_exceptions($1, $2::uuid[])", [firm, [series, falconKeys]])
            .then((r) => r.rows.map((x) => [x.series_id === series ? "acme" : "falcon", x.occurrence]).sort((a, b) => a.join().localeCompare(b.join()))),
        );
      return { dev: await keys(DEV), priya: await keys(PRIYA) };
    });
    // Dev reads Sam's open series, not its private exception, and gets every key; Falcon's are behind the wall.
    expect(got.dev).toEqual([
      ["acme", DEC_22],
      ["acme", DEC_29],
    ]);
    expect(got.priya).toEqual([
      ["acme", DEC_22],
      ["acme", DEC_29],
      ["falcon", DEC_22],
    ]);
  });
});

describe("busy time", () => {
  /** Two weeks after the series starts, Tuesday Dec 29 to Wednesday Dec 30 on New York's clock. */
  const LATER = ["2026-12-29T05:00:00Z", "2026-12-31T05:00:00Z"];

  it("busy_blocks returns a walled series once, with its rule, its exceptions' keys and nothing more; an ended one not at all", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const series = await event(tx, { title: "Falcon weekly", matter: falcon });
      await event(tx, { seriesId: series, occurrence: DEC_22, matter: falcon, starts: "2026-12-23T15:00:00Z", ends: "2026-12-23T16:00:00Z" });
      await event(tx, { title: "Falcon short run", matter: falcon, recurrence: "FREQ=DAILY;COUNT=3", repeatsUntil: "2026-12-17" });
      await actAs(tx, RACHEL);
      const rows = (await tx.query<Record<string, unknown>>("select * from public.busy_blocks($1, $2::uuid[], $3, $4)", [firm, [PRIYA], ...LATER])).rows;
      return rows;
    });
    expect(got).toHaveLength(1);
    expect(Object.keys(got[0]!)).toEqual(["member_id", "all_day", "starts_at", "ends_at", "start_date", "end_date", "time_zone", "recurrence", "skips", "attends", "attending"]);
    expect(got[0]).toMatchObject({ member_id: PRIYA, all_day: false, time_zone: "America/New_York", recurrence: "FREQ=WEEKLY;BYDAY=TU", skips: [DEC_22], attends: true, attending: {} });
    expect(new Date(got[0]!.starts_at as string).toISOString()).toBe("2026-12-15T15:00:00.000Z");
  });

  it("member_busy gives a series with whether each guest attends, and can leave out the occurrence being edited", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const series = await event(tx, { title: "Acme prep" });
      await invite(tx, series, DEV);
      await actAs(tx, DEV);
      await tx.query("update public.event_guests set response = 'no' where event_id = $1 and user_id = $2", [series, DEV]);
      await answerOne(tx, series, DEC_29, "yes");
      await actAs(tx, RACHEL);
      const busy = (except: string | null, at: string | null) =>
        tx
          .query<{ member_id: string; recurrence: string; skips: string[]; attends: boolean; attending: Record<string, boolean> }>(
            "select member_id, recurrence, skips, attends, attending from public.member_busy($1, $2::uuid[], $3, $4, $5, $6) order by member_id",
            [firm, [SAM, DEV], ...LATER, except, at],
          )
          .then((r) => r.rows);
      return { all: await busy(null, null), editing: await busy(series, DEC_29) };
    });
    // Dev declined the series but said yes to the 29th, so the series is still his to work out, occurrence by occurrence.
    expect(got.all).toEqual([
      { member_id: SAM, recurrence: "FREQ=WEEKLY;BYDAY=TU", skips: [], attends: true, attending: {} },
      { member_id: DEV, recurrence: "FREQ=WEEKLY;BYDAY=TU", skips: [], attends: false, attending: { [DEC_29]: true } },
    ].sort((a, b) => a.member_id.localeCompare(b.member_id)));
    expect(got.editing.map((r) => r.skips)).toEqual([[DEC_29], [DEC_29]]);
  });
});
