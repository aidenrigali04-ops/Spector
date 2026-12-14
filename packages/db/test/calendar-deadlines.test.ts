import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 3, task 1: deadlines. A deadline has a responsible attorney and usually a backup, who change
 * it as its organizer can; done is stamped by the database; deleting one needs a reason, which the audit log keeps;
 * and an hourly job reminds both attorneys at 7, 3 and 1 days and on the day, once each. Hale & Ortiz LLP is
 * synthetic; every name is invented.
 *
 * Priya leads the walled Falcon matter. Sam, Dev and Rachel are off the wall. Olu is in another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000d0a01"; // owner
const SAM = "00000000-0000-4000-8000-0000000d0a02"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000d0a03"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000d0a04"; // attorney
const OLU = "00000000-0000-4000-8000-0000000d0a05"; // another firm's owner

let db: TestPg;
let firm: string;
let acme: string;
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

interface Deadline {
  title?: string;
  matter?: string | null;
  client?: string | null;
  /** The day it's due, YYYY-MM-DD. */
  due?: string;
  responsible?: string | null;
  backup?: string | null;
  rule?: string | null;
  triggerEvent?: string | null;
  triggerDate?: string | null;
  countDays?: number | null;
}
/** An all-day deadline on the Acme dispute, due Friday Dec 18, 2026, unless told otherwise. */
const deadline = (tx: TestTx, d: Deadline = {}) =>
  id(
    `insert into public.events (workspace_id, kind, title, client_id, matter_id, all_day, start_date, end_date, time_zone,
       responsible_id, backup_id, rule, trigger_event, trigger_date, count_days)
     values ($1, 'deadline', $2, $3, $4, true, $5::date, $5::date + 1, 'America/New_York', $6, $7, $8, $9, $10, $11) returning id`,
    [
      firm,
      d.title ?? "Opposition due",
      d.client === undefined ? null : d.client,
      d.matter === undefined ? acmeMatter : d.matter,
      d.due ?? "2026-12-18",
      d.responsible ?? null,
      d.backup ?? null,
      d.rule ?? null,
      d.triggerEvent ?? null,
      d.triggerDate ?? null,
      d.countDays ?? null,
    ],
    tx,
  );

/** Runs the reminders job at `at` as the service would, then carries on as `user`. Returns how many it made. */
async function job(tx: TestTx, at: string, user: string): Promise<number> {
  await tx.exec("reset role");
  const { n } = await one<{ n: number }>("select public.send_deadline_reminders($1) as n", [at], tx);
  await tx.exec("set local role authenticated");
  await actAs(tx, user);
  return n;
}

/** The deadline notices `user` can read about one deadline: who, and how many days were left. */
async function notices(tx: TestTx, user: string, event: string) {
  await actAs(tx, user);
  return (
    await tx.query<{ user_id: string; days_left: number; object: string | null; record_id: string | null }>(
      "select user_id, days_left, object, record_id from public.notifications where kind = 'deadline' and event_id = $1 order by created_at, days_left desc",
      [event],
    )
  ).rows;
}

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
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
  acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [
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

describe("a deadline's fields", () => {
  it("its organizer is responsible unless someone else is named, and it keeps its rule and trigger", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const own = await deadline(tx);
      const named = await deadline(tx, { responsible: DEV, backup: SAM, rule: "Fed. R. Civ. P. 12(a)(1)(A)(i)", triggerEvent: "Complaint served", triggerDate: "2026-11-27", countDays: 21 });
      return Promise.all(
        [own, named].map((e) =>
          one("select responsible_id, backup_id, rule, trigger_event, to_char(trigger_date, 'YYYY-MM-DD') as trigger_date, count_days from public.events where id = $1", [e], tx),
        ),
      );
    });
    expect(got[0]).toEqual({ responsible_id: SAM, backup_id: null, rule: null, trigger_event: null, trigger_date: null, count_days: null });
    expect(got[1]).toEqual({
      responsible_id: DEV,
      backup_id: SAM,
      rule: "Fed. R. Civ. P. 12(a)(1)(A)(i)",
      trigger_event: "Complaint served",
      trigger_date: "2026-11-27",
      count_days: 21,
    });
  });

  it("refuses a backup who is responsible, a count without a trigger, half a trigger, a meeting with a rule, and someone outside the firm", async () => {
    const got = await asUser(db, SAM, async (tx) => ({
      sameBackup: (await refused(tx, () => deadline(tx, { responsible: DEV, backup: DEV }))).code,
      countAlone: (await refused(tx, () => deadline(tx, { countDays: 21 }))).code,
      halfTrigger: (await refused(tx, () => deadline(tx, { triggerEvent: "Complaint served" }))).code,
      zeroCount: (await refused(tx, () => deadline(tx, { triggerEvent: "Complaint served", triggerDate: "2026-11-27", countDays: 0 }))).code,
      meetingRule: (
        await refused(tx, () =>
          tx.query(
            `insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone, rule)
             values ($1, 'meeting', 'Acme kickoff', false, '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'America/New_York', 'Local Rule 7.1')`,
            [firm],
          ),
        )
      ).code,
      outsider: (await refused(tx, () => deadline(tx, { backup: OLU }))).code,
      createdDone: (
        await refused(tx, () =>
          tx.query(
            `insert into public.events (workspace_id, kind, title, all_day, start_date, end_date, time_zone, done_at, done_by)
             values ($1, 'deadline', 'Already done', true, '2026-12-18', '2026-12-19', 'America/New_York', now(), $2)`,
            [firm, SAM],
          ),
        )
      ).code,
    }));
    expect(got).toEqual({
      sameBackup: "23514",
      countAlone: "23514",
      halfTrigger: "23514",
      zeroCount: "23514",
      meetingRule: "23514",
      outsider: "23503",
      createdDone: "23514",
    });
  });

  it("is private only while it names no one but its organizer, who alone could read it", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const alone = await deadline(tx);
      await tx.query("update public.events set visibility = 'private' where id = $1", [alone]);
      const handed = await deadline(tx, { responsible: DEV });
      const backed = await deadline(tx, { backup: DEV });
      return {
        alone: (await one<{ visibility: string }>("select visibility from public.events where id = $1", [alone], tx)).visibility,
        handed: await refused(tx, () => tx.query("update public.events set visibility = 'private' where id = $1", [handed])),
        backed: (await refused(tx, () => tx.query("update public.events set visibility = 'private' where id = $1", [backed]))).code,
        backupAdded: (await refused(tx, () => tx.query("update public.events set backup_id = $2 where id = $1", [alone, DEV]))).code,
      };
    });
    expect(got.alone).toBe("private");
    expect(got.handed.code).toBe("23514");
    expect(got.handed.message).toContain("events_private_deadline");
    expect(got.backed).toBe("23514");
    expect(got.backupAdded).toBe("23514");
  });

  it("moved to another day, it no longer claims to count from its trigger; a new count or trigger date keeps it", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const counted = { triggerEvent: "Motion served", triggerDate: "2026-11-27", countDays: 21 };
      const dragged = await deadline(tx, counted);
      await tx.query("update public.events set start_date = '2026-12-21', end_date = '2026-12-22' where id = $1", [dragged]);
      const recounted = await deadline(tx, counted);
      await tx.query("update public.events set start_date = '2026-12-21', end_date = '2026-12-22', count_days = 24 where id = $1", [recounted]);
      const retriggered = await deadline(tx, counted);
      await tx.query("update public.events set start_date = '2026-12-21', end_date = '2026-12-22', trigger_date = '2026-11-30' where id = $1", [retriggered]);
      const retitled = await deadline(tx, counted);
      await tx.query("update public.events set title = 'Opposition papers due' where id = $1", [retitled]);
      const row = (e: string) => one("select trigger_event, trigger_date::text, count_days from public.events where id = $1", [e], tx);
      return { dragged: await row(dragged), recounted: await row(recounted), retriggered: await row(retriggered), retitled: await row(retitled) };
    });
    expect(got.dragged).toEqual({ trigger_event: "Motion served", trigger_date: "2026-11-27", count_days: null });
    expect(got.recounted).toEqual({ trigger_event: "Motion served", trigger_date: "2026-11-27", count_days: 24 });
    expect(got.retriggered).toEqual({ trigger_event: "Motion served", trigger_date: "2026-11-30", count_days: 21 });
    expect(got.retitled).toEqual({ trigger_event: "Motion served", trigger_date: "2026-11-27", count_days: 21 });
  });

  it("marking done stamps who and when from the database, whatever the request says; reopening clears both", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await deadline(tx, { backup: DEV });
      await actAs(tx, DEV);
      await tx.query("update public.events set done_at = '2020-01-01T00:00:00Z', done_by = $2 where id = $1", [e, RACHEL]);
      const done = await one<{ done_by: string; recent: boolean }>("select done_by, done_at > now() - interval '1 minute' as recent from public.events where id = $1", [e], tx);
      const forged = (await refused(tx, () => tx.query("update public.events set done_by = $2 where id = $1", [e, SAM]))).code;
      await tx.query("update public.events set done_at = null where id = $1", [e]);
      const reopened = await one("select done_at, done_by from public.events where id = $1", [e], tx);
      return { done, forged, reopened };
    });
    expect(got.done).toEqual({ done_by: DEV, recent: true });
    expect(got.forged).toBe("42501");
    expect(got.reopened).toEqual({ done_at: null, done_by: null });
  });

  it("a done deadline turned into a meeting loses its stamps", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await deadline(tx);
      await tx.query("update public.events set done_at = now() where id = $1", [e]);
      await tx.query(
        `update public.events set kind = 'meeting', all_day = false, start_date = null, end_date = null,
           starts_at = '2026-12-18T15:00:00Z', ends_at = '2026-12-18T16:00:00Z', responsible_id = null where id = $1`,
        [e],
      );
      return one("select kind, done_at, done_by from public.events where id = $1", [e], tx);
    });
    expect(got).toEqual({ kind: "meeting", done_at: null, done_by: null });
  });
});

describe("who changes a deadline", () => {
  it("the responsible and backup attorneys change it as its organizer can; a colleague who is neither can't", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await deadline(tx, { responsible: DEV, backup: PRIYA });
      const move = (due: string) => tx.query("update public.events set start_date = $2::date, end_date = $2::date + 1 where id = $1 returning id", [e, due]);
      await actAs(tx, PRIYA);
      const backup = (await move("2026-12-21")).rows.length;
      await actAs(tx, DEV);
      const responsible = (await tx.query("update public.events set done_at = now() where id = $1 returning id", [e])).rows.length;
      await actAs(tx, RACHEL);
      const colleague = (await move("2026-12-22")).rows.length;
      // Someone on it can't take themselves off and keep changing it.
      await actAs(tx, PRIYA);
      const handOff = (await refused(tx, () => tx.query("update public.events set backup_id = $2 where id = $1", [e, RACHEL]))).code;
      const due = (await one<{ d: string }>("select to_char(start_date, 'YYYY-MM-DD') as d from public.events where id = $1", [e], tx)).d;
      return { backup, responsible, colleague, handOff, due };
    });
    expect(got).toEqual({ backup: 1, responsible: 1, colleague: 0, handOff: "42501", due: "2026-12-21" });
  });

  it("a meeting is still its organizer's alone", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await id(
        `insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone)
         values ($1, 'meeting', 'Acme kickoff', false, '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'America/New_York') returning id`,
        [firm],
        tx,
      );
      await actAs(tx, DEV);
      return (await tx.query("update public.events set title = 'Renamed' where id = $1 returning id", [e])).rows.length;
    });
    expect(got).toBe(0);
  });
});

describe("deleting a deadline", () => {
  it("needs a reason, which the audit log keeps; restoring clears it and is logged too", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await deadline(tx);
      const bare = await refused(tx, () => tx.query("update public.events set deleted_at = now() where id = $1", [e]));
      const blank = (await refused(tx, () => tx.query("update public.events set deleted_at = now(), deleted_reason = '  ' where id = $1", [e]))).code;
      await tx.query("update public.events set deleted_at = now(), deleted_reason = '  Entered twice  ' where id = $1", [e]);
      const reason = (await one<{ deleted_reason: string }>("select deleted_reason from public.events where id = $1", [e], tx)).deleted_reason;
      const rewritten = (await refused(tx, () => tx.query("update public.events set deleted_reason = 'Something else' where id = $1", [e]))).code;
      await tx.query("update public.events set deleted_at = null where id = $1", [e]);
      const restored = await one("select deleted_at, deleted_reason from public.events where id = $1", [e], tx);
      const log = (
        await tx.query<{ action: string; summary: string; detail: unknown; matter_id: string; target_id: string }>(
          "select action, summary, detail, matter_id, target_id from public.audit_events where target_id = $1 order by id",
          [e],
        )
      ).rows;
      return { bare, blank, reason, rewritten, restored, log, e };
    });
    expect(got.bare).toEqual({ code: "23514", message: "Say why the deadline is being deleted." });
    expect(got.blank).toBe("23514");
    expect(got.reason).toBe("Entered twice");
    expect(got.rewritten).toBe("42501");
    expect(got.restored).toEqual({ deleted_at: null, deleted_reason: null });
    expect(got.log).toEqual([
      {
        action: "event.deadline_deleted",
        summary: "Deleted the deadline Opposition due: Entered twice",
        detail: { title: "Opposition due", reason: "Entered twice" },
        matter_id: acmeMatter,
        target_id: got.e,
      },
      { action: "event.deadline_restored", summary: "Restored the deadline Opposition due", detail: { title: "Opposition due" }, matter_id: acmeMatter, target_id: got.e },
    ]);
  });

  it("marking done and reopening are logged", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await deadline(tx);
      await tx.query("update public.events set done_at = now() where id = $1", [e]);
      await tx.query("update public.events set done_at = null where id = $1", [e]);
      return (await tx.query<{ action: string; summary: string }>("select action, summary from public.audit_events where target_id = $1 order by id", [e])).rows;
    });
    expect(got).toEqual([
      { action: "event.deadline_done", summary: "Marked Opposition due done" },
      { action: "event.deadline_reopened", summary: "Reopened Opposition due" },
    ]);
  });
});

describe("reminders", () => {
  it("reach the responsible and backup attorneys once at 7, 3 and 1 days and on the day, from 7 AM on the firm's clock", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await deadline(tx, { backup: DEV });
      const runs: Record<string, number> = {};
      for (const at of [
        "2026-12-11T11:59:00Z", // 6:59 AM in New York, 7 days out: too early
        "2026-12-11T12:00:00Z", // 7 AM: the 7-day reminder
        "2026-12-11T20:00:00Z", // later that day: nothing new
        "2026-12-13T12:00:00Z", // 5 days out: still the 7-day stage
        "2026-12-15T12:00:00Z", // 3 days
        "2026-12-16T12:00:00Z", // 2 days: still the 3-day stage
        "2026-12-17T12:00:00Z", // 1 day
        "2026-12-18T12:00:00Z", // the morning itself
        "2026-12-19T12:00:00Z", // the day after: nothing
      ]) {
        runs[at] = await job(tx, at, SAM);
      }
      return { runs, sam: await notices(tx, SAM, e), dev: await notices(tx, DEV, e), rachel: await notices(tx, RACHEL, e) };
    });
    expect(Object.values(got.runs)).toEqual([0, 2, 0, 0, 2, 0, 2, 2, 0]);
    expect(got.sam.map((n) => n.days_left)).toEqual([7, 3, 1, 0]);
    expect(got.dev.map((n) => n.days_left)).toEqual([7, 3, 1, 0]);
    expect(got.sam[0]).toEqual({ user_id: SAM, days_left: 7, object: "matter", record_id: acmeMatter });
    expect(got.rachel).toEqual([]);
  });

  it("a deadline made two days out reminds at once, and moving it out and back starts again", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await deadline(tx, { backup: DEV });
      const first = await job(tx, "2026-12-16T12:00:00Z", SAM);
      const again = await job(tx, "2026-12-16T15:00:00Z", SAM);
      await tx.query("update public.events set start_date = '2026-12-28', end_date = '2026-12-29' where id = $1", [e]);
      const away = await job(tx, "2026-12-16T16:00:00Z", SAM);
      await tx.query("update public.events set start_date = '2026-12-18', end_date = '2026-12-19' where id = $1", [e]);
      const back = await job(tx, "2026-12-16T17:00:00Z", SAM);
      return { first, again, away, back, sam: (await notices(tx, SAM, e)).map((n) => n.days_left) };
    });
    expect(got).toEqual({ first: 2, again: 0, away: 0, back: 2, sam: [2, 2] });
  });

  it("a new backup hears the current stage; a done or deleted deadline doesn't remind", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const e = await deadline(tx, { backup: DEV });
      const done = await deadline(tx, { title: "Reply due" });
      const gone = await deadline(tx, { title: "Exhibits due" });
      await tx.query("update public.events set done_at = now() where id = $1", [done]);
      await tx.query("update public.events set deleted_at = now(), deleted_reason = 'Withdrawn' where id = $1", [gone]);
      await job(tx, "2026-12-15T12:00:00Z", SAM);
      await tx.query("update public.events set backup_id = $2 where id = $1", [e, RACHEL]);
      const swapped = await job(tx, "2026-12-15T13:00:00Z", SAM);
      return {
        swapped,
        rachel: (await notices(tx, RACHEL, e)).map((n) => n.days_left),
        done: await notices(tx, SAM, done),
        gone: await notices(tx, SAM, gone),
      };
    });
    expect(got).toEqual({ swapped: 1, rachel: [3], done: [], gone: [] });
  });

  it("a walled deadline's backup off the wall gets the notice and can't read it", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const e = await deadline(tx, { matter: falcon, title: "Signing deadline", backup: DEV });
      await job(tx, "2026-12-17T12:00:00Z", PRIYA);
      await tx.exec("reset role");
      const made = (await tx.query("select user_id from public.notifications where event_id = $1 order by user_id", [e])).rows.map((r) => (r as { user_id: string }).user_id);
      await tx.exec("set local role authenticated");
      return { made, priya: (await notices(tx, PRIYA, e)).length, dev: (await notices(tx, DEV, e)).length };
    });
    expect(got.made).toEqual([PRIYA, DEV].sort());
    expect(got).toMatchObject({ priya: 1, dev: 0 });
  });

  it("the schedule and the job are the service's: members read none of it and can't run it", async () => {
    const got = await asUser(db, SAM, async (tx) => ({
      read: (await refused(tx, () => tx.query("select * from public.deadline_reminders"))).code,
      run: (await refused(tx, () => tx.query("select public.send_deadline_reminders()"))).code,
    }));
    expect(got).toEqual({ read: "42501", run: "42501" });
  });
});
