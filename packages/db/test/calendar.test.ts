import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 1, task 1: events, each person's calendar list, and busy blocks. Colleagues read
 * each other's events; a private event, or one on a matter someone can't open, reaches them only as busy
 * times. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Priya leads the walled Falcon matter. Dev is an attorney off the wall. Olu is in another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c0a01"; // owner, off the wall
const SAM = "00000000-0000-4000-8000-0000000c0a02"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000c0a03"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000c0a04"; // attorney, off the wall
const OLU = "00000000-0000-4000-8000-0000000c0a05"; // another firm's owner

let db: TestPg;
let firm: string;
let other: string;
let acme: string;
let acmeMatter: string;
let falconClient: string;
let falcon: string;
let otherMatter: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

/** Acts as another person for the rest of the transaction. */
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

/** Runs a write that should be refused, in a savepoint so the test's transaction carries on, and returns its code. */
async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<string | undefined> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return (err as { code?: string }).code;
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

interface Timed {
  title?: string;
  client?: string | null;
  matter?: string | null;
  starts?: string;
  ends?: string;
  visibility?: "default" | "private";
  organizer?: string;
  workspace?: string;
}
/** A timed meeting, Thursday Dec 10, 2026, 10 to 11 AM in New York, unless told otherwise. */
const meeting = (tx: TestTx, e: Timed = {}) =>
  id(
    `insert into public.events (workspace_id, kind, title, client_id, matter_id, all_day, starts_at, ends_at, time_zone, visibility, organizer_id)
     values ($1, 'meeting', $2, $3, $4, false, $5, $6, 'America/New_York', $7, coalesce($8::uuid, auth.uid())) returning id`,
    [
      e.workspace ?? firm,
      e.title ?? "Supply contract review",
      e.client === undefined ? acme : e.client,
      e.matter ?? null,
      e.starts ?? "2026-12-10T15:00:00Z",
      e.ends ?? "2026-12-10T16:00:00Z",
      e.visibility ?? "default",
      e.organizer ?? null,
    ],
    tx,
  );
const titles = async (tx: TestTx) => (await tx.query<{ title: string }>("select title from public.events where deleted_at is null order by title")).rows.map((r) => r.title);

interface Busy {
  member_id: string;
  all_day: boolean;
  starts_at: string | null;
  ends_at: string | null;
}
const busy = async (tx: TestTx, members: string[], from = "2026-12-06T05:00:00Z", to = "2026-12-13T05:00:00Z") =>
  (
    await tx.query<Busy>(
      "select member_id, all_day, to_json(starts_at) #>> '{}' as starts_at, to_json(ends_at) #>> '{}' as ends_at from public.busy_blocks($1, $2::uuid[], $3, $4) order by starts_at",
      [firm, members, from, to],
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, OLU, "olu.ade@brightline.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [
    firm,
    SAM,
    PRIYA,
    DEV,
  ]);
  other = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1) returning id", [OLU]);

  acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  acmeMatter = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme supply dispute', 'open', 'Litigation', $3) returning id", [
    firm,
    acme,
    RACHEL,
  ]);
  falconClient = await id(
    "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id",
    [firm, RACHEL],
  );
  // The walled matter is Priya's: its creator leads its team.
  falcon = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3) returning id", [
    firm,
    falconClient,
    PRIYA,
  ]);
  const otherClient = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Brightline client', 'client', $2) returning id", [
    other,
    OLU,
  ]);
  otherMatter = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Brightline matter', 'open', 'Litigation', $3) returning id", [
    other,
    otherClient,
    OLU,
  ]);
}, 60_000);

describe("events", () => {
  it("a member reads the firm's events, and another firm reads none", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await meeting(tx, { title: "Acme kickoff" });
      await meeting(tx, { title: "Acme deposition prep", matter: acmeMatter });
      await actAs(tx, DEV);
      const dev = await titles(tx);
      await actAs(tx, OLU);
      return { dev, olu: await titles(tx) };
    });
    expect(got.dev).toEqual(["Acme deposition prep", "Acme kickoff"]);
    expect(got.olu).toEqual([]);
  });

  it("an event is created as its organizer; another organizer is refused", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const mine = await one<{ organizer_id: string; created_by: string }>("select organizer_id, created_by from public.events where id = $1", [await meeting(tx)], tx);
      return { mine, forged: await refused(tx, () => meeting(tx, { organizer: RACHEL })) };
    });
    expect(got.mine).toEqual({ organizer_id: SAM, created_by: SAM });
    expect(got.forged).toBe("42501");
  });

  it("an organizer is a member of the event's firm, and removing a member keeps their events", async () => {
    const LEAVER = "00000000-0000-4000-8000-0000000c0a06";
    await createUser(db, LEAVER, "leaver@haleortiz.example");
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, LEAVER]);
    // Written as the server would (asUser's transactions roll back), so it's still there after the removal.
    const write = (title: string, organizer: string) =>
      id(
        "insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone, organizer_id, created_by) values ($1, 'meeting', $2, false, '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'America/New_York', $3, $3) returning id",
        [firm, title, organizer],
      );
    const event = await write("Leaver's hearing prep", LEAVER);
    const outsider = await write("Not ours", OLU)
      .then(
        () => "went through",
        (err: { code?: string }) => err.code,
      );
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, LEAVER]);
    const kept = await one<{ organizer_id: string }>("select organizer_id from public.events where id = $1", [event]);
    expect(outsider).toBe("23503");
    expect(kept.organizer_id).toBe(LEAVER);
  });

  it("only the organizer edits or deletes an event", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const event = await meeting(tx, { title: "Sam's call" });
      await actAs(tx, DEV);
      const edited = await tx.query("update public.events set title = 'Dev was here' where id = $1", [event]);
      const deleted = await tx.query("update public.events set deleted_at = now() where id = $1", [event]);
      // Only a changed occurrence of a series is ever deleted outright (calendar-recurrence.test.ts); an event goes to the trash.
      const hard = (await tx.query("delete from public.events where id = $1", [event])).affectedRows;
      await actAs(tx, SAM);
      const own = await tx.query("update public.events set title = 'Sam''s call, moved' where id = $1", [event]);
      const after = await one<{ title: string; deleted_at: string | null }>("select title, deleted_at from public.events where id = $1", [event], tx);
      return { edited: edited.affectedRows, deleted: deleted.affectedRows, hard, own: own.affectedRows, after };
    });
    expect(got).toEqual({ edited: 0, deleted: 0, hard: 0, own: 1, after: { title: "Sam's call, moved", deleted_at: null } });
  });

  it("an all-day event has dates and no times, a timed one ends after it starts, and anything else is refused", async () => {
    const allDay = (tx: TestTx, start: string, end: string, startsAt: string | null = null) =>
      tx.query(
        `insert into public.events (workspace_id, kind, title, client_id, all_day, start_date, end_date, starts_at, time_zone)
         values ($1, 'out_of_office', 'Out of office', null, true, $2, $3, $4, 'America/New_York')`,
        [firm, start, end, startsAt],
      );
    const got = await asUser(db, SAM, async (tx) => {
      await allDay(tx, "2026-12-11", "2026-12-12");
      return {
        withTimes: await refused(tx, () => allDay(tx, "2026-12-11", "2026-12-12", "2026-12-11T15:00:00Z")),
        backwards: await refused(tx, () => allDay(tx, "2026-12-11", "2026-12-11")),
        endsFirst: await refused(tx, () => meeting(tx, { starts: "2026-12-10T16:00:00Z", ends: "2026-12-10T15:00:00Z" })),
        noTimes: await refused(tx, () =>
          tx.query("insert into public.events (workspace_id, kind, title, all_day, time_zone) values ($1, 'meeting', 'No time', false, 'America/New_York')", [firm]),
        ),
        badZone: await refused(tx, () =>
          tx.query(
            "insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone) values ($1, 'meeting', 'Nowhere', false, '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'Mars/Olympus')",
            [firm],
          ),
        ),
      };
    });
    expect(got).toEqual({ withTimes: "23514", backwards: "23514", endsFirst: "23514", noTimes: "23514", badZone: "22023" });
  });

  it("a matter's event carries the matter's client, and a matter from another firm is refused", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const event = await meeting(tx, { client: null, matter: acmeMatter });
      const filled = await one<{ client_id: string }>("select client_id from public.events where id = $1", [event], tx);
      return {
        filled: filled.client_id,
        mismatch: await refused(tx, () => meeting(tx, { client: falconClient, matter: acmeMatter })),
        foreign: await refused(tx, () => meeting(tx, { client: null, matter: otherMatter })),
      };
    });
    expect(got.filled).toBe(acme);
    expect(got.mismatch).toBe("23514");
    expect(got.foreign).toBe("23503");
  });

  it("a private event is hidden from colleagues, and busy_blocks gives them its times only", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await meeting(tx, { title: "Doctor", client: null, visibility: "private", starts: "2026-12-08T19:00:00Z", ends: "2026-12-08T20:00:00Z" });
      await meeting(tx, { title: "Acme call" });
      const sam = await busy(tx, [SAM]);
      await actAs(tx, DEV);
      return { sam, titles: await titles(tx), dev: await busy(tx, [SAM]) };
    });
    // Sam reads both, so nothing of his is only busy to him.
    expect(got.sam).toEqual([]);
    expect(got.titles).not.toContain("Doctor");
    expect(got.dev).toEqual([{ member_id: SAM, all_day: false, starts_at: "2026-12-08T19:00:00+00:00", ends_at: "2026-12-08T20:00:00+00:00" }]);
  });

  it("a walled matter's event is hidden outside the wall, and busy_blocks gives its times only", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      await meeting(tx, { title: "Falcon diligence", client: null, matter: falcon, starts: "2026-12-09T14:00:00Z", ends: "2026-12-09T15:30:00Z" });
      await actAs(tx, DEV);
      const dev = { titles: await titles(tx), busy: await busy(tx, [PRIYA]) };
      const write = await refused(tx, () => meeting(tx, { client: null, matter: falcon }));
      await actAs(tx, RACHEL);
      const rachel = await titles(tx);
      await actAs(tx, OLU);
      return { dev, write, rachel, olu: await busy(tx, [PRIYA]) };
    });
    expect(got.dev.titles).not.toContain("Falcon diligence");
    expect(got.dev.busy).toEqual([{ member_id: PRIYA, all_day: false, starts_at: "2026-12-09T14:00:00+00:00", ends_at: "2026-12-09T15:30:00+00:00" }]);
    // Writing onto it fails like a matter that doesn't exist.
    expect(got.write).toBe("23503");
    expect(got.rachel).not.toContain("Falcon diligence");
    // Another firm learns nothing, not even busy times.
    expect(got.olu).toEqual([]);
  });

  it("busy_blocks leaves out deleted events and events outside the range", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const gone = await meeting(tx, { visibility: "private", client: null, starts: "2026-12-07T15:00:00Z", ends: "2026-12-07T16:00:00Z" });
      await tx.query("update public.events set deleted_at = now() where id = $1", [gone]);
      await meeting(tx, { visibility: "private", client: null, starts: "2026-12-20T15:00:00Z", ends: "2026-12-20T16:00:00Z" });
      await actAs(tx, DEV);
      return busy(tx, [SAM], "2026-12-06T05:00:00Z", "2026-12-08T05:00:00Z");
    });
    expect(got).toEqual([]);
  });
});
  it("busy_blocks matches all-day events on the range's own dates, and a deadline is nobody's busy time", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const allDay = (title: string, start: string, end: string, kind = "out_of_office") =>
        tx.query(
          `insert into public.events (workspace_id, kind, title, all_day, start_date, end_date, time_zone, visibility)
           values ($1, $2::public.event_kind, $3, true, $4, $5, 'America/New_York', 'private')`,
          [firm, kind, title, start, end],
        );
      // The week Dec 6–12: its range ends at midnight as the 13th begins.
      await allDay("Last day", "2026-12-12", "2026-12-13");
      await allDay("Day after", "2026-12-13", "2026-12-14");
      await allDay("Filing due", "2026-12-09", "2026-12-10", "deadline");
      await tx.query(
        `insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone, visibility)
         values ($1, 'deadline', 'Reply due', false, '2026-12-08T21:00:00Z', '2026-12-08T22:00:00Z', 'America/New_York', 'private')`,
        [firm],
      );
      await actAs(tx, DEV);
      return (
        await tx.query<{ start_date: string }>("select to_json(start_date) #>> '{}' as start_date from public.busy_blocks($1, $2::uuid[], $3, $4)", [
          firm,
          [SAM],
          "2026-12-06T05:00:00Z",
          "2026-12-13T05:00:00Z",
        ])
      ).rows.map((r) => r.start_date);
    });
    expect(got).toEqual(["2026-12-12"]);
  });


describe("calendar_list", () => {
  it("rows are each person's own", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await tx.query("insert into public.calendar_list (workspace_id, calendar, shown, color) values ($1, $2, true, 'teal')", [firm, `member:${PRIYA}`]);
      const sam = (await tx.query<{ calendar: string }>("select calendar from public.calendar_list")).rows.map((r) => r.calendar);
      await actAs(tx, DEV);
      const dev = (await tx.query("select calendar from public.calendar_list")).rows;
      const forged = await refused(tx, () =>
        tx.query("insert into public.calendar_list (workspace_id, user_id, calendar, shown, color) values ($1, $2, 'deadlines', false, 'pink')", [firm, SAM]),
      );
      const badName = await refused(tx, () => tx.query("insert into public.calendar_list (workspace_id, calendar, shown, color) values ($1, 'everything', true, 'teal')", [firm]));
      return { sam, dev, forged, badName };
    });
    expect(got).toEqual({ sam: [`member:${PRIYA}`], dev: [], forged: "42501", badName: "23514" });
  });
});
