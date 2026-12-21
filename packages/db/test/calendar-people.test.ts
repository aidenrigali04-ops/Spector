import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 4a, task 1: people. An event's guests are firm members who can open its client and matter;
 * they read it, even a private one, and change only their own answer and note. Out of office declines new
 * invitations for its owner. Each member keeps working hours (9 to 5, Monday to Friday, on the firm's clock until
 * they change them). Busy times reach Find a time without titles. Inviting and answering reach Notifications.
 * Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Priya leads the walled Falcon matter. Sam, Dev and Rachel are off the wall. Olu is in another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e0a01"; // owner
const SAM = "00000000-0000-4000-8000-0000000e0a02"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000e0a03"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000e0a04"; // attorney
const OLU = "00000000-0000-4000-8000-0000000e0a05"; // another firm's owner

let db: TestPg;
let firm: string;
let other: string;
let acmeMatter: string;
let falcon: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;

/** Acts as another person for the rest of the transaction. */
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

/** Runs a write that should be refused, in a savepoint so the test's transaction carries on: its code and message. */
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

interface Meeting {
  title?: string;
  kind?: string;
  matter?: string | null;
  visibility?: "default" | "private";
  starts?: string;
  ends?: string;
  declineInvites?: boolean | null;
}
/** A timed event on the Acme dispute, Tue Dec 15, 2026, 10 to 11 AM in New York, unless told otherwise. */
const meeting = (tx: TestTx, m: Meeting = {}) =>
  id(
    `insert into public.events (workspace_id, kind, title, matter_id, visibility, all_day, starts_at, ends_at, time_zone, decline_invites)
     values ($1, $2::public.event_kind, $3, $4, $5, false, $6, $7, 'America/New_York', $8) returning id`,
    [
      firm,
      m.kind ?? "meeting",
      m.title ?? "Acme strategy call",
      m.matter === undefined ? acmeMatter : m.matter,
      m.visibility ?? "default",
      m.starts ?? "2026-12-15T15:00:00Z",
      m.ends ?? "2026-12-15T16:00:00Z",
      m.declineInvites ?? null,
    ],
    tx,
  );
const invite = (tx: TestTx, event: string, guest: string) =>
  tx.query("insert into public.event_guests (event_id, workspace_id, user_id) values ($1, $2, $3)", [event, firm, guest]);
const guestRow = (tx: TestTx, event: string, guest: string) =>
  one<{ response: string; note: string | null; answered: boolean }>(
    "select response, note, responded_at is not null as answered from public.event_guests where event_id = $1 and user_id = $2",
    [event, guest],
    tx,
  );
const DAY_15 = ["2026-12-15T05:00:00Z", "2026-12-16T05:00:00Z"];

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, OLU, "olu.ade@brightline.example");
  firm = await id("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Hale & Ortiz LLP', $1, 'America/New_York') returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [
    firm,
    SAM,
    PRIYA,
    DEV,
  ]);
  other = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1) returning id", [OLU]);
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

describe("guests", () => {
  it("a guest reads the private meeting they're invited to; a colleague who isn't still sees only Busy", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await meeting(tx, { title: "Private strategy call", visibility: "private" });
      await invite(tx, e, DEV);
      await actAs(tx, DEV);
      const dev = (await tx.query<{ title: string }>("select title from public.events where id = $1", [e])).rows;
      const devBusy = (await tx.query("select * from public.busy_blocks($1, $2::uuid[], $3, $4)", [firm, [SAM], ...DAY_15])).rows.length;
      const devGuests = (await tx.query<{ user_id: string }>("select user_id from public.event_guests where event_id = $1", [e])).rows;
      await actAs(tx, RACHEL);
      const rachel = (await tx.query("select title from public.events where id = $1", [e])).rows.length;
      const rachelBusy = (await tx.query<{ member_id: string }>("select member_id from public.busy_blocks($1, $2::uuid[], $3, $4)", [firm, [SAM, DEV], ...DAY_15])).rows;
      const rachelGuests = (await tx.query("select user_id from public.event_guests where event_id = $1", [e])).rows.length;
      return { dev, devBusy, devGuests, rachel, rachelBusy, rachelGuests };
    });
    expect(got.dev).toEqual([{ title: "Private strategy call" }]);
    expect(got.devBusy).toBe(0);
    expect(got.devGuests).toEqual([{ user_id: DEV }]);
    expect(got.rachel).toBe(0);
    // Busy on both calendars: Sam organizes it and Dev hasn't declined it.
    expect(got.rachelBusy.map((b) => b.member_id).sort()).toEqual([SAM, DEV].sort());
    expect(got.rachelGuests).toBe(0);
  });

  it("refuses a guest who can't open the matter, the organizer, someone outside the firm, and guests on a deadline or out of office", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const walled = await meeting(tx, { title: "Falcon diligence", matter: falcon });
      const ooo = await meeting(tx, { kind: "out_of_office", title: "Out of office", matter: null });
      const due = await id(
        `insert into public.events (workspace_id, kind, title, matter_id, all_day, start_date, end_date, time_zone)
         values ($1, 'deadline', 'Opposition due', $2, true, '2026-12-18', '2026-12-19', 'America/New_York') returning id`,
        [firm, acmeMatter],
        tx,
      );
      return {
        walled: await refused(tx, () => invite(tx, walled, SAM)),
        organizer: (await refused(tx, () => invite(tx, walled, PRIYA))).code,
        outsider: (await refused(tx, () => invite(tx, walled, OLU))).message,
        deadline: (await refused(tx, () => invite(tx, due, SAM))).code,
        outOfOffice: (await refused(tx, () => invite(tx, ooo, SAM))).code,
      };
    });
    expect(got.walled.code).toBe("23503");
    expect(got.walled.message).toContain("event_guests_matter");
    expect(got.organizer).toBe("23514");
    expect(got.outsider).toContain("event_guests_user_id_fkey");
    expect(got.deadline).toBe("23514");
    expect(got.outOfOffice).toBe("23514");
  });

  it("decides who can open a client and matter as can_see_linked does, for someone other than the caller", async () => {
    const cases = (await db.query<{ c: string; m: string }>("select client_id as c, id as m from public.matters where id = any($1::uuid[])", [[acmeMatter, falcon]])).rows;
    const pairs = [...cases, ...cases.map(({ c }) => ({ c, m: null })), ...cases.map(({ m }) => ({ c: null, m }))];
    let walledOut = 0;
    for (const user of [RACHEL, SAM, PRIYA, DEV]) {
      const got = await asUser(db, user, async (tx) => {
        const out: [boolean, boolean][] = [];
        for (const { c, m } of pairs) {
          const r = await one<{ mine: boolean; theirs: boolean }>(
            "select private.can_see_linked($1, $3, $4) as mine, private.linked_visible_to($2, $1, $3, $4) as theirs",
            [firm, user, c, m],
            tx,
          );
          out.push([r.mine, r.theirs]);
        }
        return out;
      });
      for (const [mine, theirs] of got) expect(theirs).toBe(mine);
      walledOut += got.filter(([mine]) => !mine).length;
    }
    // The walled matter and its client are closed to Rachel, Sam and Dev: the check meets both answers.
    expect(walledOut).toBeGreaterThan(0);
    const outsider = await asUser(db, SAM, (tx) => one<{ v: boolean }>("select private.linked_visible_to($1, $2, null, null) as v", [OLU, firm], tx));
    expect(outsider.v).toBe(false);
  });

  it("a guest answers with a note and the database stamps when; they can't answer for another guest, or change the event or its guests", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await meeting(tx);
      await invite(tx, e, DEV);
      await invite(tx, e, RACHEL);
      const before = await guestRow(tx, e, DEV);
      await actAs(tx, DEV);
      await tx.query("update public.event_guests set response = 'maybe', note = ' Running late from court ' where event_id = $1 and user_id = $2", [e, DEV]);
      const answered = await guestRow(tx, e, DEV);
      const forOther = (await tx.query("update public.event_guests set response = 'no' where event_id = $1 and user_id = $2", [e, RACHEL])).affectedRows;
      const retitled = (await tx.query("update public.events set title = 'Renamed' where id = $1", [e])).affectedRows;
      const added = (await refused(tx, () => invite(tx, e, PRIYA))).code;
      const removed = (await tx.query("delete from public.event_guests where event_id = $1 and user_id = $2", [e, RACHEL])).affectedRows;
      const stamped = (await refused(tx, () => tx.query("update public.event_guests set responded_at = now() where event_id = $1 and user_id = $2", [e, DEV]))).code;
      await actAs(tx, SAM);
      const organizerAnswers = (await tx.query("update public.event_guests set response = 'yes' where event_id = $1 and user_id = $2", [e, DEV])).affectedRows;
      const organizerRemoves = (await tx.query("delete from public.event_guests where event_id = $1 and user_id = $2", [e, RACHEL])).affectedRows;
      return { before, answered, forOther, retitled, added, removed, stamped, organizerAnswers, organizerRemoves };
    });
    expect(got.before).toEqual({ response: "needs_action", note: null, answered: false });
    expect(got.answered).toEqual({ response: "maybe", note: "Running late from court", answered: true });
    expect(got.forOther).toBe(0);
    expect(got.retitled).toBe(0);
    expect(got.added).toBe("42501");
    expect(got.removed).toBe(0);
    expect(got.stamped).toBe("42501");
    expect(got.organizerAnswers).toBe(0);
    expect(got.organizerRemoves).toBe(1);
  });

  it("turning an event into a deadline or out of office takes its guests off", async () => {
    const left = await asUser(db, SAM, async (tx) => {
      const e = await meeting(tx);
      await invite(tx, e, DEV);
      await tx.query("update public.events set kind = 'deadline' where id = $1", [e]);
      return (await tx.query("select 1 from public.event_guests where event_id = $1", [e])).rows.length;
    });
    expect(left).toBe(0);
  });
});

describe("out of office", () => {
  it("answers No for its owner with its message while decline is on; off, the invitation waits for an answer; a meeting keeps neither", async () => {
    const got = await asUser(db, DEV, async (tx) => {
      const away = await meeting(tx, { kind: "out_of_office", title: "Out of office", matter: null, starts: "2026-12-16T14:00:00Z", ends: "2026-12-16T22:00:00Z" });
      const awayRow = await one<{ decline_invites: boolean; decline_note: string }>("select decline_invites, decline_note from public.events where id = $1", [away], tx);
      await meeting(tx, { kind: "out_of_office", title: "Deposition travel", matter: null, starts: "2026-12-17T14:00:00Z", ends: "2026-12-17T22:00:00Z", declineInvites: false });
      const plain = await meeting(tx, { declineInvites: true, matter: null });
      const meetingRule = await one("select decline_invites, decline_note from public.events where id = $1", [plain], tx);
      await actAs(tx, SAM);
      const during = await meeting(tx, { starts: "2026-12-16T15:00:00Z", ends: "2026-12-16T16:00:00Z" });
      await invite(tx, during, DEV);
      const quiet = await meeting(tx, { starts: "2026-12-17T15:00:00Z", ends: "2026-12-17T16:00:00Z" });
      await invite(tx, quiet, DEV);
      return { awayRow, meetingRule, during: await guestRow(tx, during, DEV), quiet: await guestRow(tx, quiet, DEV) };
    });
    expect(got.awayRow).toEqual({ decline_invites: true, decline_note: "Out of office. I'll reply when I'm back." });
    // Another kind keeps neither, as a meeting keeps none of a deadline's stamps.
    expect(got.meetingRule).toEqual({ decline_invites: null, decline_note: null });
    expect(got.during).toEqual({ response: "no", note: "Out of office. I'll reply when I'm back.", answered: true });
    expect(got.quiet).toEqual({ response: "needs_action", note: null, answered: false });
  });
});

describe("busy times and working hours", () => {
  it("member_busy counts what someone organizes and hasn't declined, never deadlines, and never a title; another firm gets nothing", async () => {
    const range = ["2026-12-21T05:00:00Z", "2026-12-22T05:00:00Z"];
    const got = await asUser(db, SAM, async (tx) => {
      await meeting(tx, { title: "Sam's own", starts: "2026-12-21T14:00:00Z", ends: "2026-12-21T15:00:00Z" });
      await tx.query(
        `insert into public.events (workspace_id, kind, title, all_day, start_date, end_date, time_zone)
         values ($1, 'deadline', 'Brief due', true, '2026-12-21', '2026-12-22', 'America/New_York')`,
        [firm],
      );
      await actAs(tx, RACHEL);
      const invited = await meeting(tx, { title: "Rachel's, unanswered", starts: "2026-12-21T16:00:00Z", ends: "2026-12-21T17:00:00Z" });
      await invite(tx, invited, SAM);
      await actAs(tx, DEV);
      const declined = await meeting(tx, { title: "Dev's, declined", starts: "2026-12-21T18:00:00Z", ends: "2026-12-21T19:00:00Z" });
      await invite(tx, declined, SAM);
      await actAs(tx, SAM);
      await tx.query("update public.event_guests set response = 'no' where event_id = $1 and user_id = $2", [declined, SAM]);
      await actAs(tx, DEV);
      const res = await tx.query<Record<string, unknown>>("select * from public.member_busy($1, $2::uuid[], $3, $4)", [firm, [SAM], ...range]);
      await actAs(tx, OLU);
      const outsider = (await tx.query("select * from public.member_busy($1, $2::uuid[], $3, $4)", [firm, [SAM], ...range])).rows.length;
      return { rows: res.rows, columns: Object.keys(res.rows[0] ?? {}), outsider };
    });
    // A series comes once with what it takes to work out its occurrences (calendar-recurrence.test.ts); still no title.
    expect(got.columns).toEqual(["member_id", "starts_at", "ends_at", "away", "all_day", "start_date", "end_date", "time_zone", "recurrence", "skips", "attends", "attending"]);
    expect(got.rows.map((r) => [r.member_id, new Date(r.starts_at as string).toISOString()])).toEqual([
      [SAM, "2026-12-21T14:00:00.000Z"],
      [SAM, "2026-12-21T16:00:00.000Z"],
    ]);
    expect(got.outsider).toBe(0);
  });

  it("member_busy says which busy times are out of office, the status colleagues are meant to see", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await meeting(tx, { title: "Client call", starts: "2026-12-23T14:00:00Z", ends: "2026-12-23T15:00:00Z" });
      await tx.query(
        `insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone)
         values ($1, 'out_of_office', 'Dentist', false, '2026-12-23T18:00:00Z', '2026-12-23T21:00:00Z', 'America/New_York')`,
        [firm],
      );
      await actAs(tx, DEV);
      return (
        await tx.query<{ starts_at: string; away: boolean }>("select starts_at, away from public.member_busy($1, $2::uuid[], $3, $4) order by starts_at", [
          firm,
          [SAM],
          "2026-12-23T05:00:00Z",
          "2026-12-24T05:00:00Z",
        ])
      ).rows.map((r) => [new Date(r.starts_at).toISOString(), r.away]);
    });
    expect(got).toEqual([
      ["2026-12-23T14:00:00.000Z", false],
      ["2026-12-23T18:00:00.000Z", true],
    ]);
  });

  it("member_busy can leave out the event being edited, so Find a time doesn't count it against itself", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const editing = await meeting(tx, { title: "Board prep", starts: "2026-12-24T14:00:00Z", ends: "2026-12-24T15:00:00Z" });
      await meeting(tx, { title: "Client call", starts: "2026-12-24T16:00:00Z", ends: "2026-12-24T17:00:00Z" });
      const busy = async (except: string | null) =>
        (
          await tx.query<{ starts_at: string }>("select starts_at from public.member_busy($1, $2::uuid[], $3, $4, $5) order by starts_at", [
            firm,
            [SAM],
            "2026-12-24T05:00:00Z",
            "2026-12-25T05:00:00Z",
            except,
          ])
        ).rows.map((r) => new Date(r.starts_at).toISOString());
      return { all: await busy(null), without: await busy(editing) };
    });
    expect(got.all).toEqual(["2026-12-24T14:00:00.000Z", "2026-12-24T16:00:00.000Z"]);
    expect(got.without).toEqual(["2026-12-24T16:00:00.000Z"]);
  });

  it("an all-day event is busy from midnight to midnight on the firm's clock", async () => {
    const got = await asUser(db, DEV, async (tx) => {
      await tx.query(
        `insert into public.events (workspace_id, kind, title, all_day, start_date, end_date, time_zone)
         values ($1, 'hearing', 'Trial day', true, '2026-12-28', '2026-12-29', 'America/New_York')`,
        [firm],
      );
      const r = await one<{ starts_at: string; ends_at: string }>("select starts_at, ends_at from public.member_busy($1, $2::uuid[], $3, $4)", [
        firm,
        [DEV],
        "2026-12-28T05:00:00Z",
        "2026-12-29T05:00:00Z",
      ], tx);
      return [new Date(r.starts_at).toISOString(), new Date(r.ends_at).toISOString()];
    });
    expect(got).toEqual(["2026-12-28T05:00:00.000Z", "2026-12-29T05:00:00.000Z"]);
  });

  it("hours default to 9 to 5, Monday to Friday, on the firm's clock; a member saves their own and nobody else's", async () => {
    const hours = (tx: TestTx, who: string[]) =>
      tx
        .query<{ user_id: string; time_zone: string; work_days: number[]; work_start: string; work_end: string }>(
          "select user_id, time_zone, work_days, work_start::text, work_end::text from public.member_hours($1, $2::uuid[]) order by user_id",
          [firm, who],
        )
        .then((r) => r.rows);
    const got = await asUser(db, SAM, async (tx) => {
      const defaults = await hours(tx, [SAM]);
      await tx.query("insert into public.calendar_settings (workspace_id, time_zone, work_days, work_start, work_end) values ($1, 'Europe/London', '{1,2,3,4}', '08:00', '16:00')", [firm]);
      const saved = await hours(tx, [SAM, DEV]);
      const forDev = (
        await refused(tx, () =>
          tx.query("insert into public.calendar_settings (workspace_id, user_id, time_zone) values ($1, $2, 'America/New_York')", [firm, DEV]),
        )
      ).code;
      const badZone = (await refused(tx, () => tx.query("update public.calendar_settings set time_zone = 'Mars/Olympus' where workspace_id = $1", [firm]))).code;
      const backwards = (await refused(tx, () => tx.query("update public.calendar_settings set work_end = '07:00' where workspace_id = $1", [firm]))).code;
      const badDay = (await refused(tx, () => tx.query("update public.calendar_settings set work_days = '{7}' where workspace_id = $1", [firm]))).code;
      await actAs(tx, OLU);
      const outsider = (await hours(tx, [SAM])).length;
      return { defaults, saved, forDev, badZone, backwards, badDay, outsider };
    });
    expect(got.defaults).toEqual([{ user_id: SAM, time_zone: "America/New_York", work_days: [1, 2, 3, 4, 5], work_start: "09:00:00", work_end: "17:00:00" }]);
    expect(got.saved).toEqual(
      [
        { user_id: SAM, time_zone: "Europe/London", work_days: [1, 2, 3, 4], work_start: "08:00:00", work_end: "16:00:00" },
        { user_id: DEV, time_zone: "America/New_York", work_days: [1, 2, 3, 4, 5], work_start: "09:00:00", work_end: "17:00:00" },
      ].sort((a, b) => a.user_id.localeCompare(b.user_id)),
    );
    expect(got.forDev).toBe("42501");
    expect(got.badZone).toBe("22023");
    expect(got.backwards).toBe("23514");
    expect(got.badDay).toBe("23514");
    expect(got.outsider).toBe(0);
    expect(other).toBeTruthy();
  });
});

describe("notifications", () => {
  const notices = (tx: TestTx, event: string) =>
    tx
      .query<{ kind: string; actor_id: string; detail: string | null; object: string | null; record_id: string | null }>(
        "select kind, actor_id, detail, object, record_id from public.notifications where event_id = $1 order by created_at",
        [event],
      )
      .then((r) => r.rows);

  it("inviting tells the guest, a changed answer tells the organizer, and a private event's notices reach no one else", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await meeting(tx, { title: "Settlement prep", visibility: "private" });
      await invite(tx, e, DEV);
      await actAs(tx, DEV);
      const devInvite = await notices(tx, e);
      await tx.query("update public.event_guests set response = 'yes' where event_id = $1 and user_id = $2", [e, DEV]);
      await tx.query("update public.event_guests set note = 'Bringing the term sheet' where event_id = $1 and user_id = $2", [e, DEV]);
      await actAs(tx, SAM);
      const samAnswers = await notices(tx, e);
      await actAs(tx, RACHEL);
      const rachel = await notices(tx, e);
      return { devInvite, samAnswers, rachel };
    });
    expect(got.devInvite).toEqual([{ kind: "invite", actor_id: SAM, detail: null, object: "matter", record_id: acmeMatter }]);
    expect(got.samAnswers).toEqual([{ kind: "rsvp", actor_id: DEV, detail: "yes", object: "matter", record_id: acmeMatter }]);
    expect(got.rachel).toEqual([]);
  });

  it("an invitation follows the Assignments switch", async () => {
    const got = await asUser(db, DEV, async (tx) => {
      await tx.query("insert into public.notification_preferences (workspace_id, assignments) values ($1, false)", [firm]);
      await actAs(tx, SAM);
      const e = await meeting(tx, { title: "Quiet invite", matter: null });
      await invite(tx, e, DEV);
      await actAs(tx, DEV);
      return notices(tx, e);
    });
    expect(got).toEqual([]);
  });
});
