import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M2 Calendar, slice 7b: an amended scheduling order, entered by hand, approved as one group, with its history kept.
 * Hale & Ortiz LLP is synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e7b01"; // owner
const SAM = "00000000-0000-4000-8000-0000000e7b02"; // attorney, organizes the hearings
const DEV = "00000000-0000-4000-8000-0000000e7b03"; // attorney
const PAT = "00000000-0000-4000-8000-0000000e7b05"; // paralegal

let db: TestPg;
let firm: string;
let matter: string;
let walled: string;

const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await on.query<{ id: string }>(sql, params)).rows[0]!.id;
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

/** A hearing at 10 AM in New York on `day`, on the matter, organized by whoever is acting. */
const hearing = (tx: TestTx, title: string, day: string, on = matter) =>
  id(
    `insert into public.events (workspace_id, kind, title, matter_id, all_day, starts_at, ends_at, time_zone)
     values ($1, 'hearing', $2, $3, false, ($4::date + time '10:00') at time zone 'America/New_York', ($4::date + time '11:00') at time zone 'America/New_York', 'America/New_York')
     returning id`,
    [firm, title, on, day],
    tx,
  );
/** A deadline counted `days` from the hearing on `trigger`, due on `due`. */
const deadline = (tx: TestTx, title: string, due: string, trigger: string, days: number) =>
  id(
    `insert into public.events (workspace_id, kind, title, matter_id, all_day, start_date, end_date, time_zone, trigger_event, trigger_date, count_days)
     values ($1, 'deadline', $2, $3, true, $4::date, $4::date + 1, 'America/New_York', 'Pretrial hearing', $5, $6) returning id`,
    [firm, title, matter, due, trigger, days],
    tx,
  );
const prepare = async (tx: TestTx, changes: unknown[], on = matter, kind = "supersedes") =>
  (
    await tx.query<{ id: string }>("select public.prepare_schedule_change($1, 'Amended scheduling order', '2027-01-04', 'Scheduling order of Oct 2, 2026', $2, $3) as id", [
      on,
      kind,
      JSON.stringify(changes),
    ])
  ).rows[0]!.id;
const apply = async (tx: TestTx, change: string) => (await tx.query<{ n: number }>("select public.apply_schedule_change($1) as n", [change])).rows[0]!.n;
const dayOf = async (tx: TestTx, event: string) =>
  (await tx.query<{ day: string }>("select to_char(private.deadline_due(e), 'YYYY-MM-DD') as day from public.events e where e.id = $1", [event])).rows[0]!.day;

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  await createUser(db, PAT, "pat.quinn@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by, timezone) values ('org', 'Hale & Ortiz LLP', $1, 'America/New_York') returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'paralegal')", [firm, SAM, DEV, PAT]);
  const client = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [
    firm,
    RACHEL,
  ]);
  matter = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme supply dispute', 'open', 'Litigation', $3) returning id", [
    firm,
    client,
    RACHEL,
  ]);
  walled = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme board inquiry', 'walled', 'Corporate', $3) returning id", [
    firm,
    client,
    SAM,
  ]);
}, 60_000);

describe("an amended scheduling order", () => {
  it("moves a hearing and the deadline that depends on it, keeps the other hearing, adds a deadline, once each, with history", async () => {
    await asUser(db, SAM, async (tx) => {
      const first = await hearing(tx, "Pretrial hearing", "2027-01-12");
      const second = await hearing(tx, "Status conference", "2027-01-20");
      const brief = await deadline(tx, "Pretrial brief due", "2027-01-05", "2027-01-12", -7);

      const change = await prepare(tx, [
        { event: first, date: "2027-01-19" },
        { event: brief, date: "2027-01-12" },
        { event: second, date: "2027-01-20" },
        { title: "Expert reports due", date: "2027-01-26" },
      ]);
      const listed = await tx.query("select adds, title, to_char(old_date, 'YYYY-MM-DD') as was, to_char(new_date, 'YYYY-MM-DD') as now from public.schedule_change_rows where change_id = $1 order by position", [change]);
      expect(listed.rows).toEqual([
        { adds: false, title: "Pretrial hearing", was: "2027-01-12", now: "2027-01-19" },
        { adds: false, title: "Pretrial brief due", was: "2027-01-05", now: "2027-01-12" },
        { adds: true, title: "Expert reports due", was: null, now: "2027-01-26" },
      ]);
      // Nothing moves until it's approved.
      expect(await dayOf(tx, first)).toBe("2027-01-12");

      expect(await apply(tx, change)).toBe(3);
      const moved = await tx.query<{ starts_at: string }>("select to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI') as starts_at from public.events where id = $1", [first]);
      expect(moved.rows[0]!.starts_at).toBe("2027-01-19T15:00");
      expect(await dayOf(tx, second)).toBe("2027-01-20");
      expect(await dayOf(tx, brief)).toBe("2027-01-12");
      // The brief no longer keeps its count, and as a critical deadline it waits for its check again.
      const b = await tx.query("select count_days, critical, public.deadline_review(e) ->> 'state' as review from public.events e where id = $1", [brief]);
      expect(b.rows[0]).toEqual({ count_days: null, critical: true, review: "pending" });
      const added = await tx.query<{ id: string }>("select id from public.events where matter_id = $1 and title = 'Expert reports due' and deleted_at is null", [matter]);
      expect(added.rows).toHaveLength(1);
      expect(await dayOf(tx, added.rows[0]!.id)).toBe("2027-01-26");

      const kept = await tx.query("select state, decided_by from public.schedule_changes where id = $1", [change]);
      expect(kept.rows[0]).toEqual({ state: "applied", decided_by: SAM });
      expect((await refused(tx, () => apply(tx, change))).code).toBe("55000");
      const audit = await tx.query<{ action: string }>("select action from public.audit_events where target_id = $1", [change]);
      expect(audit.rows.map((a) => a.action)).toEqual(["event.schedule_change_applied"]);
    });
  });

  it("stays pending, saying which, when an event changed after it was prepared", async () => {
    await asUser(db, SAM, async (tx) => {
      const first = await hearing(tx, "Pretrial hearing", "2027-02-09");
      const change = await prepare(tx, [{ event: first, date: "2027-02-16" }]);
      await tx.query("update public.events set location = 'Courtroom 4B' where id = $1", [first]);
      const no = await refused(tx, () => apply(tx, change));
      expect(no.code).toBe("40001");
      expect(no.message).toBe("Changed since the order was prepared: Pretrial hearing. Prepare it again.");
      expect((await tx.query("select state from public.schedule_changes where id = $1", [change])).rows[0]).toEqual({ state: "pending" });
      expect(await dayOf(tx, first)).toBe("2027-02-09");
    });
  });

  it("is approved only by someone who may change every event in it, and rejected by them or its preparer", async () => {
    await asUser(db, SAM, async (tx) => {
      const first = await hearing(tx, "Pretrial hearing", "2027-03-09");
      await actAs(tx, DEV);
      const own = await hearing(tx, "Dev's site inspection", "2027-03-10");
      const change = await prepare(tx, [
        { event: first, date: "2027-03-16" },
        { event: own, date: "2027-03-17" },
      ]);
      const no = await refused(tx, () => apply(tx, change));
      expect(no).toEqual({ code: "42501", message: "Only someone who may change every event approves the order. You may not change: Pretrial hearing." });
      await actAs(tx, PAT);
      expect((await refused(tx, () => apply(tx, change))).code).toBe("42501");
      expect((await refused(tx, () => tx.query("select public.reject_schedule_change($1)", [change]))).code).toBe("42501");

      // Dev, who prepared it, withdraws it; nothing moved.
      await actAs(tx, DEV);
      await tx.query("select public.reject_schedule_change($1, 'Wrong order')", [change]);
      expect((await tx.query("select state, decided_note from public.schedule_changes where id = $1", [change])).rows[0]).toEqual({ state: "rejected", decided_note: "Wrong order" });
      expect(await dayOf(tx, first)).toBe("2027-03-09");
      expect((await refused(tx, () => apply(tx, change))).code).toBe("55000");

      // A deadline with no backup is still refused to someone who isn't its organizer or responsible attorney.
      await actAs(tx, SAM);
      const due = await deadline(tx, "Pretrial memorandum due", "2027-03-23", "2027-03-09", 14);
      expect((await tx.query<{ backup_id: string | null }>("select backup_id from public.events where id = $1", [due])).rows[0]!.backup_id).toBeNull();
      await actAs(tx, DEV);
      const theirs = await prepare(tx, [{ event: due, date: "2027-03-30" }]);
      expect(await refused(tx, () => apply(tx, theirs))).toEqual({
        code: "42501",
        message: "Only someone who may change every event approves the order. You may not change: Pretrial memorandum due.",
      });
      expect(await dayOf(tx, due)).toBe("2027-03-23");
    });
  });

  it("refuses an order that changes nothing, a repeating event, another matter's event, and a direct write", async () => {
    await asUser(db, SAM, async (tx) => {
      const first = await hearing(tx, "Pretrial hearing", "2027-04-13");
      expect((await refused(tx, () => prepare(tx, [{ event: first, date: "2027-04-13" }]))).message).toBe("Nothing changes: give at least one new date or new deadline.");
      const weekly = await id(
        `insert into public.events (workspace_id, kind, title, matter_id, all_day, starts_at, ends_at, time_zone, recurrence)
         values ($1, 'meeting', 'Team sync', $2, false, '2027-04-13T14:00:00Z', '2027-04-13T15:00:00Z', 'America/New_York', 'FREQ=WEEKLY;BYDAY=TU') returning id`,
        [firm, matter],
        tx,
      );
      expect((await refused(tx, () => prepare(tx, [{ event: weekly, date: "2027-04-20" }]))).message).toBe("Team sync repeats: change it on the calendar.");
      const elsewhere = await hearing(tx, "Board interview", "2027-04-14", walled);
      expect((await refused(tx, () => prepare(tx, [{ event: elsewhere, date: "2027-04-21" }]))).message).toBe("An event listed isn't on this matter.");
      expect(
        (
          await refused(tx, () =>
            tx.query("insert into public.schedule_changes (workspace_id, matter_id, order_title, order_date, kind) values ($1, $2, 'Mine', '2027-04-01', 'adds')", [firm, matter]),
          )
        ).code,
      ).toBe("42501");
    });
  });

  it("a walled matter's orders are its team's alone", async () => {
    await asUser(db, SAM, async (tx) => {
      const interview = await hearing(tx, "Board interview", "2027-05-11", walled);
      const change = await prepare(tx, [{ event: interview, date: "2027-05-18" }], walled, "adds");
      await actAs(tx, DEV);
      expect((await tx.query("select 1 from public.schedule_changes where id = $1", [change])).rows).toEqual([]);
      expect((await tx.query("select 1 from public.schedule_change_rows where change_id = $1", [change])).rows).toEqual([]);
      expect((await refused(tx, () => prepare(tx, [{ title: "Anything", date: "2027-05-20" }], walled))).code).toBe("P0002");
      expect((await refused(tx, () => apply(tx, change))).code).toBe("P0002");
    });
  });
});

describe("where a date came from", () => {
  const LINE = "2. Expert reports are due\nJanuary 26, 2027, and no later.";
  const PAGE = `SCHEDULING ORDER\n\n1. Discovery closes on January 19, 2027.\n${LINE}`;
  /** A document read to its end, as the server leaves it. */
  const document = async (tx: TestTx, on: string, by: string, sha: string) => {
    const file = await id(
      `insert into public.evidence_files (workspace_id, matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by)
       values ($1, $2, 'Scheduling order.pdf', repeat($3, 64), 100, 'application/pdf', 'x', $4) returning id`,
      [firm, on, sha, by],
      tx,
    );
    await tx.query("insert into public.evidence_pages (file_id, workspace_id, matter_id, page_no, text, text_source, quality) values ($1, $2, $3, 2, $4, 'layer', 'ok')", [file, firm, on, PAGE]);
    return file;
  };
  const sources = async (tx: TestTx, change: string) =>
    (
      await tx.query(
        `select r.title, s.file_id as file, s.page_no as page, s.sentence from public.schedule_change_rows r
         left join public.schedule_change_sources s on s.row_id = r.id where r.change_id = $1 order by r.position`,
        [change],
      )
    ).rows;
  /** On the open matter, on the walled one (Sam's), and removed: filed before anyone signs in, and gone with the test. */
  const withDocuments = (who: string, run: (tx: TestTx, file: { open: string; walled: string }) => Promise<void>) =>
    db.transaction(async (tx) => {
      const file = { open: await document(tx, matter, RACHEL, "a"), walled: await document(tx, walled, SAM, "b") };
      await tx.query("set local role authenticated");
      await actAs(tx, who);
      await run(tx, file);
      await tx.rollback();
    });

  it("is kept with the row, word for word, and only where it was given", async () => {
    await withDocuments(PAT, async (tx, file) => {
      const change = await prepare(tx, [{ title: "Expert reports due", date: "2027-01-26", source: { file: file.open, page: 2, sentence: LINE } }, { title: "Call the client", date: "2027-01-27" }, { title: "Reply due", date: "2027-01-28", source: null }]);
      expect(await sources(tx, change)).toEqual([
        { title: "Expert reports due", file: file.open, page: 2, sentence: LINE },
        { title: "Call the client", file: null, page: null, sentence: null },
        { title: "Reply due", file: null, page: null, sentence: null },
      ]);
      // It stays once the group is applied, and for whoever approves it.
      await actAs(tx, DEV);
      expect(await apply(tx, change)).toBe(3);
      expect((await sources(tx, change))[0]).toMatchObject({ page: 2, sentence: LINE });
    });
  });

  it("is refused, and the group with it, when the words aren't on that page of a document of this matter", async () => {
    await withDocuments(SAM, async (tx, file) => {
      const good = { file: file.open, page: 2, sentence: LINE };
      for (const source of [
        { ...good, sentence: "Expert reports are due February 26, 2027." },
        { ...good, page: 1 },
        { ...good, sentence: "" },
        { ...good, sentence: " " },
        { ...good, sentence: undefined },
        { ...good, page: "two" },
        { ...good, file: "not a file" },
        { ...good, file: matter },
        // Sam reads this one, but it's another matter's.
        { ...good, file: file.walled },
        "Scheduling order.pdf",
      ]) {
        const no = await refused(tx, () => prepare(tx, [{ title: "Expert reports due", date: "2027-01-26", source }]));
        expect([source, no]).toEqual([source, { code: "23514", message: "The document a date came from has changed. Read it again." }]);
      }
      expect((await tx.query("select 1 from public.schedule_changes")).rows).toHaveLength(0);
    });
  });

  it("isn't written or changed directly, nor kept by calling what keeps it", async () => {
    await withDocuments(SAM, async (tx, file) => {
      const change = await prepare(tx, [{ title: "Expert reports due", date: "2027-01-26" }]);
      const line = await id("select id from public.schedule_change_rows where change_id = $1", [change], tx);
      const source = JSON.stringify({ file: file.open, page: 2, sentence: LINE });
      expect((await refused(tx, () => tx.query("insert into public.schedule_change_sources values ($1, $2, $3, 2, 'x')", [line, firm, file.open]))).code).toBe("42501");
      expect((await refused(tx, () => tx.query("update public.schedule_change_sources set sentence = 'x'"))).code).toBe("42501");
      expect((await refused(tx, () => tx.query("select private.keep_schedule_change_source($1, $2, $3::jsonb)", [line, matter, source]))).code).toBe("42501");
    });
  });

  it("isn't seen by anyone who can't read the document, and goes with it, while the row and its date stay", async () => {
    await withDocuments(SAM, async (tx, file) => {
      const change = await prepare(tx, [{ title: "Expert reports due", date: "2027-01-26", source: { file: file.open, page: 2, sentence: LINE } }]);
      const onWalled = await prepare(tx, [{ title: "Board minutes due", date: "2027-01-26", source: { file: file.walled, page: 2, sentence: LINE } }], walled);
      const count = async () => (await tx.query<{ n: number }>("select count(*)::int as n from public.schedule_change_sources")).rows[0]!.n;
      expect(await count()).toBe(2);
      // Dev is outside the wall: neither the group nor its sentence.
      await actAs(tx, DEV);
      expect(await count()).toBe(1);
      expect(await sources(tx, onWalled)).toEqual([]);
      // Whatever lets somebody see the row, the sentence asks for the document too.
      await tx.query("reset role");
      await tx.query("create policy only_for_this_test on public.schedule_change_rows for select to authenticated using (true)");
      await tx.query("set local role authenticated");
      expect(await sources(tx, onWalled)).toEqual([{ title: "Board minutes due", file: null, page: null, sentence: null }]);
      // Removed, and put back.
      const remove = (at: string) => tx.query(`update public.evidence_files set removed_at = ${at} where id = $1`, [file.open]);
      const kept = { title: "Expert reports due", file: null, page: null, sentence: null };
      await remove("now()");
      expect(await sources(tx, change)).toEqual([kept]);
      await remove("null");
      expect(await sources(tx, change)).toMatchObject([{ sentence: LINE }]);
      // Deleted for good.
      await tx.query("reset role");
      await tx.query("delete from public.evidence_files where id = $1", [file.open]);
      expect(await sources(tx, change)).toEqual([kept]);
      expect(await apply(tx, change)).toBe(1);
    });
  });
});
