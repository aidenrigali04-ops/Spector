import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M7 Meetings, slice 2: who was invited, who attended, and each person's consent. Invited is never attended, an
 * invitation is never consent, and consent is append-only: a withdrawal is a new record with its own time.
 * Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Sam runs the meetings. Dev is an attorney. Priya leads the walled Falcon matter. Olu is in another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c7b01"; // owner
const SAM = "00000000-0000-4000-8000-0000000c7b02"; // attorney, organizer
const PRIYA = "00000000-0000-4000-8000-0000000c7b03"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000c7b04"; // attorney, off the wall
const OLU = "00000000-0000-4000-8000-0000000c7b05"; // another firm's owner

let db: TestPg;
let firm: string;
let acme: string;
let falcon: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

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

const session = (tx: TestTx, matter: string | null = null) =>
  id(
    `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone)
     values ($1, 'Acme intake call', $2, $3, '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'America/New_York') returning id`,
    [firm, matter ? null : acme, matter],
    tx,
  );
const member = (tx: TestTx, s: string, user: string, invited = true) =>
  id("insert into public.meeting_participants (session_id, workspace_id, user_id, invited) values ($1, $2, $3, $4) returning id", [s, firm, user, invited], tx);
const guest = (tx: TestTx, s: string, name: string, email: string | null, invited = true) =>
  id("insert into public.meeting_participants (session_id, workspace_id, guest_name, guest_email, invited) values ($1, $2, $3, $4, $5) returning id", [s, firm, name, email, invited], tx);
const consent = (tx: TestTx, p: string, decision: string, at: string, purpose = "transcription") =>
  tx.query("insert into public.meeting_consents (participant_id, workspace_id, purpose, decision, decided_at, notice_version) values ($1, $2, $3, $4, $5, '2026-12')", [
    p,
    firm,
    purpose,
    decision,
    at,
  ]);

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
  await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1) returning id", [OLU]);
  acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [
    firm,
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

describe("participants", () => {
  it("an invited person who didn't attend isn't counted as attended", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const dev = await member(tx, s, DEV);
      const client = await guest(tx, s, "Jordan Acme", "jordan@acme.example");
      await tx.query("update public.meeting_participants set attendance = 'attended' where id = $1", [client]);
      const counts = await one<{ invited: number; attended: number }>(
        "select count(*) filter (where invited)::int as invited, count(*) filter (where attendance = 'attended')::int as attended from public.meeting_participants where session_id = $1",
        [s],
        tx,
      );
      const marked = await one<{ attendance: string; attendance_source: string; attendance_marked_by: string }>(
        "select attendance, attendance_source, attendance_marked_by from public.meeting_participants where id = $1",
        [client],
        tx,
      );
      const devRow = await one<{ attendance: string }>("select attendance from public.meeting_participants where id = $1", [dev], tx);
      return { counts, marked, dev: devRow.attendance };
    });
    expect(got.counts).toEqual({ invited: 2, attended: 1 });
    expect(got.marked).toEqual({ attendance: "attended", attendance_source: "organizer", attendance_marked_by: SAM });
    expect(got.dev).toBe("unknown");
  });

  it("a member marks only their own attendance, as said by themself; only the organizer changes the list", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const dev = await member(tx, s, DEV);
      const client = await guest(tx, s, "Jordan Acme", null);
      await actAs(tx, DEV);
      await tx.query("update public.meeting_participants set attendance = 'attended' where id = $1", [dev]);
      const self = await one<{ attendance_source: string }>("select attendance_source from public.meeting_participants where id = $1", [dev], tx);
      const other = (await tx.query("update public.meeting_participants set attendance = 'absent' where id = $1", [client])).affectedRows;
      const add = await refused(tx, () => guest(tx, s, "Gatecrasher", null));
      const remove = (await tx.query("delete from public.meeting_participants where id = $1", [client])).affectedRows;
      const reinvite = await refused(tx, () => tx.query("update public.meeting_participants set invited = false where id = $1", [dev]));
      return { self: self.attendance_source, other, add, remove, reinvite };
    });
    expect(got).toEqual({ self: "self", other: 0, add: "42501", remove: 0, reinvite: "42501" });
  });

  it("a late joiner wasn't invited, and a member who can't open the matter can't be added", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const s = await session(tx, falcon);
      const late = await guest(tx, s, "Late banker", "banker@example.com", false);
      const row = await one<{ invited: boolean }>("select invited from public.meeting_participants where id = $1", [late], tx);
      return { invited: row.invited, walled: await refused(tx, () => member(tx, s, DEV)), outsider: await refused(tx, () => member(tx, s, OLU)) };
    });
    expect(got).toEqual({ invited: false, walled: "23514", outsider: "23514" });
  });

  it("someone is either a member or a named guest, once each", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      await guest(tx, s, "Jordan Acme", "jordan@acme.example");
      await member(tx, s, DEV);
      return {
        both: await refused(tx, () =>
          tx.query("insert into public.meeting_participants (session_id, workspace_id, user_id, guest_name) values ($1, $2, $3, 'x')", [s, firm, RACHEL]),
        ),
        neither: await refused(tx, () => tx.query("insert into public.meeting_participants (session_id, workspace_id) values ($1, $2)", [s, firm])),
        twiceGuest: await refused(tx, () => guest(tx, s, "Jordan again", "JORDAN@acme.example")),
        twiceMember: await refused(tx, () => member(tx, s, DEV)),
        badEmail: await refused(tx, () => guest(tx, s, "No email", "not-an-email")),
      };
    });
    expect(got).toEqual({ both: "23514", neither: "23514", twiceGuest: "23505", twiceMember: "23505", badEmail: "23514" });
  });
});

describe("consent", () => {
  it("a withdrawn consent shows as withdrawn with its time, and the record before it stays", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const client = await guest(tx, s, "Jordan Acme", "jordan@acme.example");
      await consent(tx, client, "granted", "2026-12-10T14:55:00Z");
      await consent(tx, client, "withdrawn", "2026-12-10T15:20:00Z");
      const latest = await one<{ decision: string; decided_at: string; recorded_by: string }>(
        `select decision, to_json(decided_at) #>> '{}' as decided_at, recorded_by from public.meeting_consents
         where participant_id = $1 and purpose = 'transcription' order by decided_at desc limit 1`,
        [client],
        tx,
      );
      const history = (await tx.query("select decision from public.meeting_consents where participant_id = $1 order by decided_at", [client])).rows;
      return { latest, history };
    });
    expect(got.latest).toEqual({ decision: "withdrawn", decided_at: "2026-12-10T15:20:00+00:00", recorded_by: SAM });
    expect(got.history).toEqual([{ decision: "granted" }, { decision: "withdrawn" }]);
  });

  it("consent can't be changed or removed, and a person with a record can't be taken off", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const client = await guest(tx, s, "Jordan Acme", null);
      await consent(tx, client, "granted", "2026-12-10T14:55:00Z");
      return {
        edit: await refused(tx, () => tx.query("update public.meeting_consents set decision = 'refused' where participant_id = $1", [client])),
        erase: await refused(tx, () => tx.query("delete from public.meeting_consents where participant_id = $1", [client])),
        remove: await refused(tx, () => tx.query("delete from public.meeting_participants where id = $1", [client])),
      };
    });
    expect(got).toEqual({ edit: "42501", erase: "42501", remove: "23503" });
  });

  it("only consent that was given can be withdrawn, decisions run forward in time, and none is in the future", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const client = await guest(tx, s, "Jordan Acme", null);
      const never = await refused(tx, () => consent(tx, client, "withdrawn", "2026-12-10T15:00:00Z"));
      await consent(tx, client, "refused", "2026-12-10T15:00:00Z");
      const afterRefusal = await refused(tx, () => consent(tx, client, "withdrawn", "2026-12-10T15:05:00Z"));
      const backdated = await refused(tx, () => consent(tx, client, "granted", "2026-12-10T14:00:00Z"));
      const future = await refused(tx, () => consent(tx, client, "granted", "2099-01-01T00:00:00Z"));
      // Each purpose stands alone: sharing was never asked, so it can't be withdrawn either.
      await consent(tx, client, "granted", "2026-12-10T15:10:00Z", "ai_use");
      const otherPurpose = await refused(tx, () => consent(tx, client, "withdrawn", "2026-12-10T15:11:00Z", "sharing"));
      return { never, afterRefusal, backdated, future, otherPurpose };
    });
    expect(got).toEqual({ never: "23514", afterRefusal: "23514", backdated: "23514", future: "23514", otherPurpose: "23514" });
  });

  it("the organizer or the person themself records consent, with themself as recorder; others read it", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const dev = await member(tx, s, DEV);
      const client = await guest(tx, s, "Jordan Acme", null);
      await actAs(tx, DEV);
      await consent(tx, dev, "granted", "2026-12-10T15:00:00Z");
      const forClient = await refused(tx, () => consent(tx, client, "granted", "2026-12-10T15:00:00Z"));
      // Naming someone else as the recorder doesn't stick: the database writes who recorded it.
      const forged = (
        await tx.query<{ recorded_by: string }>(
          "insert into public.meeting_consents (participant_id, workspace_id, purpose, decision, notice_version, recorded_by) values ($1, $2, 'sharing', 'granted', '2026-12', $3) returning recorded_by",
          [dev, firm, SAM],
        )
      ).rows[0]!.recorded_by;
      await actAs(tx, RACHEL);
      const rachelReads = (await tx.query("select distinct recorded_by from public.meeting_consents where participant_id = $1", [dev])).rows;
      await actAs(tx, OLU);
      const oluReads = (await tx.query("select 1 from public.meeting_consents")).rows.length;
      return { forClient, forged, rachelReads, oluReads };
    });
    expect(got).toEqual({ forClient: "42501", forged: DEV, rachelReads: [{ recorded_by: DEV }], oluReads: 0 });
  });

  it("a walled meeting's people and consent are invisible outside the wall", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const s = await session(tx, falcon);
      const banker = await guest(tx, s, "Banker", null);
      await consent(tx, banker, "granted", "2026-12-10T15:00:00Z");
      await actAs(tx, DEV);
      return {
        people: (await tx.query("select 1 from public.meeting_participants where session_id = $1", [s])).rows.length,
        consents: (await tx.query("select 1 from public.meeting_consents where participant_id = $1", [banker])).rows.length,
        record: await refused(tx, () => consent(tx, banker, "withdrawn", "2026-12-10T15:30:00Z")),
      };
    });
    expect(got).toEqual({ people: 0, consents: 0, record: "42501" });
  });
});
