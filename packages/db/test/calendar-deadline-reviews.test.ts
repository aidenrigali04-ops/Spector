import { beforeAll, describe, expect, it } from "vitest";
import { allowSeveralFirms, asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 7a: a critical deadline stays pending until an attorney who didn't prepare it enters the same
 * date independently. A confirmation is bound to the inputs it saw. Hale & Ortiz LLP is synthetic; every name is
 * invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e7a01"; // owner
const SAM = "00000000-0000-4000-8000-0000000e7a02"; // attorney, prepares
const DEV = "00000000-0000-4000-8000-0000000e7a03"; // attorney, backup
const LEE = "00000000-0000-4000-8000-0000000e7a04"; // attorney, the matter's lead
const PAT = "00000000-0000-4000-8000-0000000e7a05"; // paralegal

let db: TestPg;
let firm: string;
let matter: string;

const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await on.query<{ id: string }>(sql, params)).rows[0]!.id;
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

/** 21 days after the complaint was served on Nov 27, 2026: Friday Dec 18, on the matter, Dev as backup. */
const counted = (tx: TestTx, over: { countDays?: number | null; due?: string; visibility?: string; backup?: string | null } = {}) =>
  id(
    `insert into public.events (workspace_id, kind, title, matter_id, all_day, start_date, end_date, time_zone, backup_id, visibility,
       rule, trigger_event, trigger_date, trigger_source, jurisdiction, count_days)
     values ($1, 'deadline', 'Answer due', $2, true, $3::date, $3::date + 1, 'America/New_York', $4, $5,
       'Fed. R. Civ. P. 12(a)(1)(A)(i)', 'Complaint served', '2026-11-27', 'Proof of service, Dkt. 4', 'S.D.N.Y.', $6) returning id`,
    [firm, matter, over.due ?? "2026-12-18", over.backup === undefined ? DEV : over.backup, over.visibility ?? "default", over.countDays === undefined ? 21 : over.countDays],
    tx,
  );

interface Review {
  state: "pending" | "confirmed" | "disagree";
  hash: string;
  inputs: Record<string, unknown>;
  preparedBy: string;
  confirmed: { date: string; by: string; inputs: Record<string, unknown> } | null;
  disagreed: { date: string; by: string } | null;
  confirmers: number;
}
const review = async (tx: TestTx, event: string) =>
  (await tx.query<{ r: Review | null }>("select public.deadline_review(e) as r from public.events e where e.id = $1", [event])).rows[0]?.r ?? null;
const confirm = async (tx: TestTx, event: string, hash: string, date: string, basis = "Counted from the proof of service: 21 days, a Friday.") =>
  (await tx.query<{ v: string }>("select public.confirm_deadline($1, $2, $3::date, $4) as v", [event, hash, date, basis])).rows[0]!.v;

beforeAll(async () => {
  db = await createTestDb();
  await allowSeveralFirms(db);
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, LEE, "lee.morgan@haleortiz.example");
  await createUser(db, PAT, "pat.quinn@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Hale & Ortiz LLP', $1, 'America/New_York') returning id", [RACHEL]);
  await db.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney'), ($1, $5, 'paralegal')",
    [firm, SAM, DEV, LEE, PAT],
  );
  const client = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  matter = await id(
    "insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by, lead_id) values ($1, $2, 'Acme supply dispute', 'open', 'Litigation', $3, $4) returning id",
    [firm, client, RACHEL, LEE],
  );
}, 60_000);

describe("a critical deadline", () => {
  it("is critical when counted, can be ticked when typed, and starts pending with its preparer stamped", async () => {
    await asUser(db, SAM, async (tx) => {
      const answer = await counted(tx);
      const r = (await review(tx, answer))!;
      expect(r).toMatchObject({ state: "pending", preparedBy: SAM, confirmed: null, disagreed: null, confirmers: 3 });
      expect(r.inputs).toEqual({
        triggerEvent: "Complaint served",
        triggerDate: "2026-11-27",
        triggerSource: "Proof of service, Dkt. 4",
        jurisdiction: "S.D.N.Y.",
        rule: "Fed. R. Civ. P. 12(a)(1)(A)(i)",
        countDays: 21,
        due: "2026-12-18",
      });
      expect(r.hash).toMatch(/^[0-9a-f]{32}$/);

      // A counted one can't be unticked; a typed one is critical only when ticked.
      await tx.query("update public.events set critical = false where id = $1", [answer]);
      expect((await tx.query<{ critical: boolean }>("select critical from public.events where id = $1", [answer])).rows[0]!.critical).toBe(true);
      const typed = await counted(tx, { countDays: null });
      expect(await review(tx, typed)).toBeNull();
      await tx.query("update public.events set critical = true where id = $1", [typed]);
      expect((await review(tx, typed))!.state).toBe("pending");

      // Another kind keeps none of it, and the preparer isn't taken from the request.
      const call = await id(
        `insert into public.events (workspace_id, kind, title, all_day, starts_at, ends_at, time_zone, critical, prepared_by)
         values ($1, 'meeting', 'Call', false, '2026-12-15T15:00:00Z', '2026-12-15T16:00:00Z', 'America/New_York', true, $2) returning id`,
        [firm, SAM],
        tx,
      );
      expect((await tx.query("select critical, prepared_by from public.events where id = $1", [call])).rows[0]).toEqual({ critical: false, prepared_by: null });
      await tx.query("update public.events set prepared_by = $2 where id = $1", [answer, DEV]);
      expect((await review(tx, answer))!.preparedBy).toBe(SAM);
    });
  });
});

describe("confirming", () => {
  it("only an attorney who didn't prepare it, against what they saw; matching dates confirm, and nothing else writes a review", async () => {
    await asUser(db, SAM, async (tx) => {
      const answer = await counted(tx);
      const { hash } = (await review(tx, answer))!;
      expect(await refused(tx, () => confirm(tx, answer, hash, "2026-12-18"))).toBe("42501");

      await actAs(tx, PAT);
      expect(await refused(tx, () => confirm(tx, answer, hash, "2026-12-18"))).toBe("42501");

      await actAs(tx, DEV);
      expect(await refused(tx, () => confirm(tx, answer, "0".repeat(32), "2026-12-18"))).toBe("55000");
      expect(await refused(tx, () => confirm(tx, answer, hash, "2026-12-18", "  "))).toBe("23514");
      const typed = await counted(tx, { countDays: null, backup: null });
      const typedHash = (await tx.query<{ h: string }>("select md5(private.deadline_inputs(e)::text) as h from public.events e where e.id = $1", [typed])).rows[0]!.h;
      expect(await refused(tx, () => confirm(tx, typed, typedHash, "2026-12-18"))).toBe("23514");

      expect(await confirm(tx, answer, hash, "2026-12-18")).toBe("confirmed");
      const r = (await review(tx, answer))!;
      expect(r.state).toBe("confirmed");
      expect(r.confirmed).toMatchObject({ date: "2026-12-18", by: DEV });

      // Kept as written, and written only by confirm_deadline.
      expect(
        await refused(tx, () =>
          tx.query(
            `insert into public.deadline_reviews (workspace_id, event_id, inputs, inputs_hash, proposed_date, independent_date, basis, reviewer_id)
             values ($1, $2, '{}', $3, '2026-12-18', '2026-12-18', 'Mine', $4)`,
            [firm, answer, hash, DEV],
          ),
        ),
      ).toBe("42501");
      expect(await refused(tx, () => tx.query("update public.deadline_reviews set basis = 'Changed' where event_id = $1", [answer]))).toBe("42501");
      const audit = await tx.query<{ action: string }>("select action from public.audit_events where target_id = $1", [answer]);
      expect(audit.rows.map((a) => a.action)).toContain("event.deadline_confirmed");
    });
  });

  it("a different date stays pending as a disagreement and tells the responsible, backup and lead attorneys", async () => {
    await asUser(db, SAM, async (tx) => {
      const answer = await counted(tx);
      const { hash } = (await review(tx, answer))!;
      await actAs(tx, RACHEL);
      expect(await confirm(tx, answer, hash, "2026-12-21", "Served by mail: three more days.")).toBe("disagree");
      const r = (await review(tx, answer))!;
      expect(r.state).toBe("disagree");
      expect(r.disagreed).toMatchObject({ date: "2026-12-21", by: RACHEL });
      expect(r.confirmed).toBeNull();
      expect((await tx.query("select 1 from public.notifications where event_id = $1", [answer])).rows).toEqual([]);
      for (const who of [SAM, DEV, LEE]) {
        await actAs(tx, who);
        const got = await tx.query<{ actor_id: string; object: string }>("select actor_id, object from public.notifications where event_id = $1 and kind = 'deadline_review'", [answer]);
        expect(got.rows).toEqual([{ actor_id: RACHEL, object: "matter" }]);
      }

      // A later matching date confirms it.
      await actAs(tx, DEV);
      expect(await confirm(tx, answer, hash, "2026-12-18")).toBe("confirmed");
      expect((await review(tx, answer))!).toMatchObject({ state: "confirmed", disagreed: null });
    });
  });

  it("changed inputs undo the confirmation, keep what was confirmed, and make whoever changed them the preparer", async () => {
    await asUser(db, SAM, async (tx) => {
      const answer = await counted(tx);
      await actAs(tx, DEV);
      const before = (await review(tx, answer))!.hash;
      await confirm(tx, answer, before, "2026-12-18");

      // The trigger moves to Nov 30: 21 days on is Monday Dec 21.
      await tx.query("update public.events set trigger_date = '2026-11-30', start_date = '2026-12-21', end_date = '2026-12-22' where id = $1", [answer]);
      const r = (await review(tx, answer))!;
      expect(r.state).toBe("pending");
      expect(r.preparedBy).toBe(DEV);
      expect(r.confirmed).toMatchObject({ date: "2026-12-18", by: DEV, inputs: { triggerDate: "2026-11-27", due: "2026-12-18" } });
      expect(r.inputs).toMatchObject({ triggerDate: "2026-11-30", due: "2026-12-21" });

      // Dev changed it, so Dev can't confirm it now; the old hash can't either.
      expect(await refused(tx, () => confirm(tx, answer, r.hash, "2026-12-21"))).toBe("42501");
      await actAs(tx, SAM);
      expect(await refused(tx, () => confirm(tx, answer, before, "2026-12-21"))).toBe("55000");
      expect(await confirm(tx, answer, r.hash, "2026-12-21")).toBe("confirmed");

      // A title or a note isn't an input.
      await tx.query("update public.events set title = 'Answer to the complaint due', description = 'Draft by Dec 14' where id = $1", [answer]);
      expect((await review(tx, answer))!).toMatchObject({ state: "confirmed", preparedBy: DEV });
    });
  });

  it("a deadline the reviewer can't read isn't there, nor are its reviews", async () => {
    await asUser(db, SAM, async (tx) => {
      const own = await counted(tx, { visibility: "private", backup: null });
      const { hash } = (await review(tx, own))!;
      await actAs(tx, DEV);
      expect(await refused(tx, () => confirm(tx, own, hash, "2026-12-18"))).toBe("P0002");
      await actAs(tx, RACHEL);
      expect(await refused(tx, () => confirm(tx, own, hash, "2026-12-18"))).toBe("P0002");
      expect((await tx.query("select 1 from public.deadline_reviews where event_id = $1", [own])).rows).toEqual([]);
    });
  });

  it("with no one else who may confirm, it says so", async () => {
    const solo = await id("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Quinn Solo Practice', $1, 'America/New_York') returning id", [PAT]);
    await asUser(db, PAT, async (tx) => {
      const lone = await id(
        `insert into public.events (workspace_id, kind, title, all_day, start_date, end_date, time_zone, trigger_event, trigger_date, count_days)
         values ($1, 'deadline', 'Reply due', true, '2026-12-18', '2026-12-19', 'America/New_York', 'Opposition served', '2026-12-04', 14) returning id`,
        [solo],
        tx,
      );
      expect((await review(tx, lone))!).toMatchObject({ state: "pending", confirmers: 0 });
    });
  });
});
