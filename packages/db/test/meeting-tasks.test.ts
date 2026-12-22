import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M7 Meetings, slice 4: a line of a meeting's notes becomes a task. The same words are one task; an existing task can
 * be linked once; the task stays on the meeting's client and matter; and only someone who can open the meeting, and
 * read the note, makes one. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Sam runs the meetings. Priya and Dev are attorneys who can open the Acme matter.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c7d01"; // owner
const SAM = "00000000-0000-4000-8000-0000000c7d02";
const PRIYA = "00000000-0000-4000-8000-0000000c7d03";
const DEV = "00000000-0000-4000-8000-0000000c7d04";

let db: TestPg;
let firm: string;
let acme: string;
let acmeMatter: string;
let otherMatter: string;

async function one<T>(sql: string, params: unknown[] = [], on: TestPg | TestTx = db): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}
const id = async (sql: string, params: unknown[], on: TestPg | TestTx = db) => (await one<{ id: string }>(sql, params, on)).id;
/** Who the rest of the transaction acts as (each asUser block is rolled back at its end). */
const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);

async function refused(tx: TestTx, write: () => Promise<unknown>): Promise<{ code?: string; message?: string }> {
  await tx.query("savepoint refused");
  try {
    await write();
  } catch (err) {
    await tx.query("rollback to savepoint refused");
    return err as { code?: string; message?: string };
  }
  await tx.query("release savepoint refused");
  throw new Error("The write went through");
}

const meeting = (tx: TestTx, matter: string = acmeMatter) =>
  id(
    `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id)
     values ($1, 'Acme strategy meeting', $2, $3, '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'America/New_York', auth.uid()) returning id`,
    [firm, acme, matter],
    tx,
  );
const note = (tx: TestTx, session: string, body: string, visibility: "private" | "matter" = "matter") =>
  id("insert into public.meeting_notes (session_id, workspace_id, body, visibility) values ($1, $2, $3, $4) returning id", [session, firm, body, visibility], tx);

interface TaskIn {
  title?: string;
  meeting?: string | null;
  note?: string | null;
  words?: string | null;
  matter?: string | null;
  assignee?: string;
  commitment?: "firm" | "client";
  sourceKey?: string | null;
}
const task = (tx: TestTx, t: TaskIn = {}) =>
  id(
    `insert into public.tasks (workspace_id, title, client_id, matter_id, assignee_id, due_at, meeting_id, meeting_note_id, from_text, source_key, commitment)
     values ($1, $2, $3, $4, coalesce($5::uuid, auth.uid()), '2026-12-14T14:00:00Z', $6, $7, $8, $9, $10) returning id`,
    [
      firm,
      t.title ?? "Send the supply agreement",
      acme,
      t.matter === undefined ? acmeMatter : t.matter,
      t.assignee ?? null,
      t.meeting ?? null,
      t.note ?? null,
      t.words ?? null,
      t.sourceKey ?? (t.meeting ? "anything" : null),
      t.commitment ?? "firm",
    ],
    tx,
  );
const taskRow = (tx: TestTx, t: string) =>
  one<{ meeting_id: string | null; meeting_note_id: string | null; from_text: string | null; source_key: string | null; commitment: string; matter_id: string }>(
    "select meeting_id, meeting_note_id, from_text, source_key, commitment, matter_id from public.tasks where id = $1",
    [t],
    tx,
  );

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, PRIYA, "priya.shah@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney'), ($1, $4, 'attorney')", [firm, SAM, PRIYA, DEV]);
  acme = await id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Acme Supply Co', 'client', $2) returning id", [firm, RACHEL]);
  acmeMatter = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme supply dispute', 'open', 'Litigation', $3) returning id", [
    firm,
    acme,
    RACHEL,
  ]);
  otherMatter = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Acme lease review', 'open', 'Real estate', $3) returning id", [
    firm,
    acme,
    RACHEL,
  ]);
}, 60_000);

describe("a line becomes one task", () => {
  it("keeps the meeting, the note and the words, and its fingerprint is the database's", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await meeting(tx);
      const n = await note(tx, s, "Priya to send the supply agreement by Monday.");
      const t = await task(tx, { meeting: s, note: n, words: "Priya to send the supply agreement by Monday.", assignee: PRIYA, commitment: "client", sourceKey: "made up" });
      const row = await taskRow(tx, t);
      expect(row).toMatchObject({ meeting_id: s, meeting_note_id: n, from_text: "Priya to send the supply agreement by Monday.", commitment: "client", matter_id: acmeMatter });
      expect(row.source_key).toBe(await one<{ k: string }>("select private.meeting_line_key($1) as k", ["priya to send the supply agreement by monday."], tx).then((r) => r.k));
      // Priya sees it as hers, as with any task.
      await actAs(tx, PRIYA);
      expect((await tx.query("select 1 from public.tasks where id = $1 and assignee_id = $2", [t, PRIYA])).rows).toHaveLength(1);
    });
  });

  it("the same words again, in another case or spacing, are the one task already there, until it's deleted", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await meeting(tx);
      const first = await task(tx, { meeting: s, words: "Call the expert witness" });
      expect((await refused(tx, () => task(tx, { meeting: s, words: "  call  the EXPERT witness " }))).code).toBe("23505");
      // A different meeting may say the same thing.
      await task(tx, { meeting: await meeting(tx), words: "Call the expert witness" });
      await tx.query("update public.tasks set deleted_at = now() where id = $1", [first]);
      await task(tx, { meeting: s, words: "Call the expert witness" });
    });
  });

  it("an existing task links to a line once, and the link and words never change", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await meeting(tx);
      const t = await task(tx, { title: "Draft the reply brief" });
      await tx.query("update public.tasks set meeting_id = $2, from_text = 'Draft the reply brief', source_key = 'x' where id = $1", [t, s]);
      expect((await taskRow(tx, t)).meeting_id).toBe(s);
      const other = await meeting(tx);
      expect((await refused(tx, () => tx.query("update public.tasks set meeting_id = $2 where id = $1", [t, other]))).code).toBe("42501");
      expect((await refused(tx, () => tx.query("update public.tasks set from_text = 'Something else' where id = $1", [t]))).code).toBe("42501");
      expect((await refused(tx, () => tx.query("update public.tasks set meeting_id = null, source_key = null, from_text = null where id = $1", [t]))).code).toBe("42501");
      // Its own fields still change, as with any task.
      await tx.query("update public.tasks set title = 'Draft and file the reply brief', completed_at = now(), completed_by = auth.uid() where id = $1", [t]);
    });
  });
});

describe("it stays where the meeting is", () => {
  it("a task from a meeting is on the meeting's matter, made or moved", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await meeting(tx);
      const wrong = await refused(tx, () => task(tx, { meeting: s, words: "Review the lease", matter: otherMatter }));
      expect(wrong).toMatchObject({ code: "23514", message: "A task from a meeting is on the meeting's client and matter." });
      const t = await task(tx, { meeting: s, words: "Review the lease" });
      expect((await refused(tx, () => tx.query("update public.tasks set matter_id = $2 where id = $1", [t, otherMatter]))).code).toBe("23514");
      // When the meeting moves, its task may follow.
      await tx.query("update public.meeting_sessions set matter_id = $2 where id = $1", [s, otherMatter]);
      await tx.query("update public.tasks set matter_id = $2 where id = $1", [t, otherMatter]);
      expect((await taskRow(tx, t)).matter_id).toBe(otherMatter);
    });
  });

  it("a note is linked only with its own meeting", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await meeting(tx);
      const n = await note(tx, await meeting(tx), "Elsewhere");
      expect((await refused(tx, () => task(tx, { meeting: s, note: n, words: "Elsewhere" }))).code).toBe("23503");
      expect((await refused(tx, () => task(tx, { note: n }))).code).toBe("23514");
    });
  });

  it("deleting the note keeps the task and its words", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await meeting(tx);
      const n = await note(tx, s, "File the motion");
      const t = await task(tx, { meeting: s, note: n, words: "File the motion" });
      // Members don't delete notes; emptying the trash does, as the system.
      await tx.query("reset role");
      await tx.query("delete from public.meeting_notes where id = $1", [n]);
      await tx.query("set local role authenticated");
      expect(await taskRow(tx, t)).toMatchObject({ meeting_id: s, meeting_note_id: null, from_text: "File the motion" });
    });
  });
});

describe("only those who can open the meeting and read the note", () => {
  it("a colleague's private note isn't a source; a shared one, or one's own, is", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await meeting(tx);
      const secret = await note(tx, s, "Settle at no more than the reserve", "private");
      const shared = await note(tx, s, "Ask the client for the invoices");
      await actAs(tx, DEV);
      expect((await refused(tx, () => task(tx, { meeting: s, note: secret, words: "Settle at no more than the reserve" }))).code).toBe("23503");
      await task(tx, { meeting: s, note: shared, words: "Ask the client for the invoices" });
      await actAs(tx, SAM);
      await task(tx, { meeting: s, note: secret, words: "Settle at no more than the reserve" });
    });
  });

  it("someone who sees the matter but not the meeting (a private event's) can't link to it", async () => {
    await asUser(db, SAM, async (tx) => {
      const e = await id(
        `insert into public.events (workspace_id, kind, title, matter_id, all_day, starts_at, ends_at, time_zone, visibility)
         values ($1, 'meeting', 'Acme: settlement authority', $2, false, '2027-03-09T15:00:00Z', '2027-03-09T16:00:00Z', 'America/New_York', 'private') returning id`,
        [firm, acmeMatter],
        tx,
      );
      const s = (await one<{ id: string }>("select public.meeting_for_event($1) as id", [e], tx)).id;
      await task(tx, { meeting: s, words: "Get the client's authority in writing" });
      await actAs(tx, DEV);
      const err = await refused(tx, () => task(tx, { meeting: s, words: "Anything at all" }));
      expect(err).toMatchObject({ code: "23503", message: "That meeting can't be found." });
    });
  });
});
