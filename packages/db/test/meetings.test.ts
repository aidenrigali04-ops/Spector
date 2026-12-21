import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M7 Meetings, slice 1: meeting sessions and their notes. A session is read by whoever can open its matter; a
 * private note is its author's alone; a saved note stays one record and keeps its history. Hale & Ortiz LLP is
 * synthetic; every name is invented.
 *
 * Priya leads the walled Falcon matter. Dev is an attorney off the wall. Rachel owns the firm. Olu is in another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c7a01"; // owner, off the wall
const SAM = "00000000-0000-4000-8000-0000000c7a02"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000c7a03"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000c7a04"; // attorney, off the wall
const OLU = "00000000-0000-4000-8000-0000000c7a05"; // another firm's owner

let db: TestPg;
let firm: string;
let acme: string;
let acmeMatter: string;
let falcon: string;
let falconClient: string;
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

interface Session {
  title?: string;
  client?: string | null;
  matter?: string | null;
  starts?: string;
  ends?: string;
  organizer?: string;
  workspace?: string;
}
/** A meeting, Thursday Dec 10, 2026, 10 to 11 AM in New York (already past), unless told otherwise. */
const session = (tx: TestTx, s: Session = {}) =>
  id(
    `insert into public.meeting_sessions (workspace_id, title, client_id, matter_id, starts_at, ends_at, time_zone, organizer_id)
     values ($1, $2, $3, $4, $5, $6, 'America/New_York', coalesce($7::uuid, auth.uid())) returning id`,
    [
      s.workspace ?? firm,
      s.title ?? "Acme intake call",
      s.client === undefined ? acme : s.client,
      s.matter ?? null,
      s.starts ?? "2026-12-10T15:00:00Z",
      s.ends ?? "2026-12-10T16:00:00Z",
      s.organizer ?? null,
    ],
    tx,
  );
const note = (tx: TestTx, sessionId: string, body: string, visibility: "private" | "matter" = "private") =>
  id("insert into public.meeting_notes (session_id, workspace_id, body, visibility) values ($1, $2, $3, $4) returning id", [sessionId, firm, body, visibility], tx);
const titles = async (tx: TestTx) => (await tx.query<{ title: string }>("select title from public.meeting_sessions order by title")).rows.map((r) => r.title);
const bodies = async (tx: TestTx, sessionId: string) =>
  (await tx.query<{ body: string }>("select body from public.meeting_notes where session_id = $1 order by body", [sessionId])).rows.map((r) => r.body);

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
  const other = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1) returning id", [OLU]);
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

describe("meeting sessions", () => {
  it("a member reads the firm's meetings, and another firm reads none", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await session(tx, { title: "Acme intake call" });
      await session(tx, { title: "Acme strategy", matter: acmeMatter });
      await actAs(tx, DEV);
      const dev = await titles(tx);
      await actAs(tx, OLU);
      return { dev, olu: await titles(tx) };
    });
    expect(got.dev).toEqual(["Acme intake call", "Acme strategy"]);
    expect(got.olu).toEqual([]);
  });

  it("a matter's meeting carries its client, and another client is refused", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx, { client: null, matter: acmeMatter });
      const linked = await one<{ client_id: string }>("select client_id from public.meeting_sessions where id = $1", [s], tx);
      return { linked: linked.client_id, mismatch: await refused(tx, () => session(tx, { client: falconClient, matter: acmeMatter })) };
    });
    expect(got.linked).toBe(acme);
    expect(got.mismatch).toBe("23514");
  });

  it("a walled matter's meeting is read only by its team, and linking it from outside fails like a missing matter", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      await session(tx, { title: "Falcon diligence", client: null, matter: falcon });
      await actAs(tx, DEV);
      const dev = await titles(tx);
      const linkWalled = await refused(tx, () => session(tx, { client: null, matter: falcon }));
      const linkMissing = await refused(tx, () => session(tx, { client: null, matter: "00000000-0000-4000-8000-00000000dead" }));
      const linkOtherFirm = await refused(tx, () => session(tx, { client: null, matter: otherMatter }));
      await actAs(tx, RACHEL);
      return { dev, rachel: await titles(tx), linkWalled, linkMissing, linkOtherFirm };
    });
    expect(got.dev).toEqual([]);
    expect(got.rachel).toEqual([]);
    expect(got.linkWalled).toBe("23503");
    expect(got.linkMissing).toBe("23503");
    expect(got.linkOtherFirm).toBe("23503");
  });

  it("only the organizer edits a meeting; another organizer, a forged creator or a delete is refused", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const forged = await refused(tx, () => session(tx, { organizer: RACHEL }));
      await actAs(tx, DEV);
      const edited = (await tx.query("update public.meeting_sessions set title = 'Dev was here' where id = $1", [s])).affectedRows;
      const deleted = await refused(tx, () => tx.query("delete from public.meeting_sessions where id = $1", [s]));
      await actAs(tx, SAM);
      const own = (await tx.query("update public.meeting_sessions set title = 'Acme intake, moved' where id = $1", [s])).affectedRows;
      const takeover = await refused(tx, () => tx.query("update public.meeting_sessions set organizer_id = $2 where id = $1", [s, DEV]));
      return { forged, edited, deleted, own, takeover };
    });
    expect(got).toEqual({ forged: "42501", edited: 0, deleted: "42501", own: 1, takeover: "42501" });
  });

  it("a meeting ends after it starts, in a real time zone, and is created scheduled", async () => {
    const got = await asUser(db, SAM, async (tx) => ({
      backwards: await refused(tx, () => session(tx, { starts: "2026-12-10T16:00:00Z", ends: "2026-12-10T15:00:00Z" })),
      zone: await refused(tx, () =>
        tx.query("insert into public.meeting_sessions (workspace_id, title, starts_at, ends_at, time_zone) values ($1, 'x', '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'Mars/Olympus')", [firm]),
      ),
      completed: await refused(tx, () =>
        tx.query("insert into public.meeting_sessions (workspace_id, title, starts_at, ends_at, time_zone, state) values ($1, 'x', '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', 'UTC', 'completed')", [firm]),
      ),
    }));
    expect(got).toEqual({ backwards: "23514", zone: "22023", completed: "23514" });
  });

  it("completing a meeting is a person's act, stamped with who and when, and never before it starts", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const past = await session(tx);
      const future = await session(tx, { starts: "2099-01-05T15:00:00Z", ends: "2099-01-05T16:00:00Z" });
      const scheduled = await one<{ state: string; completed_by: string | null }>("select state, completed_by from public.meeting_sessions where id = $1", [past], tx);
      await tx.query("update public.meeting_sessions set state = 'completed' where id = $1", [past]);
      const done = await one<{ state: string; completed_by: string; stamped: boolean }>(
        "select state, completed_by, completed_at is not null as stamped from public.meeting_sessions where id = $1",
        [past],
        tx,
      );
      const forgedStamp = await refused(tx, () => tx.query("update public.meeting_sessions set completed_by = $2 where id = $1", [past, DEV]));
      const early = await refused(tx, () => tx.query("update public.meeting_sessions set state = 'completed' where id = $1", [future]));
      await tx.query("update public.meeting_sessions set state = 'scheduled' where id = $1", [past]);
      const reopened = await one<{ completed_by: string | null }>("select completed_by from public.meeting_sessions where id = $1", [past], tx);
      return { scheduled, done, forgedStamp, early, reopened };
    });
    expect(got.scheduled).toEqual({ state: "scheduled", completed_by: null });
    expect(got.done).toEqual({ state: "completed", completed_by: SAM, stamped: true });
    expect(got.forgedStamp).toBe("42501");
    expect(got.early).toBe("23514");
    expect(got.reopened.completed_by).toBeNull();
  });
});

describe("meeting notes", () => {
  it("a private note is invisible to everyone else, the firm's owner included", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx, { matter: acmeMatter });
      await note(tx, s, "Client may settle below 40k");
      await note(tx, s, "Next step: document request", "matter");
      const sam = await bodies(tx, s);
      await actAs(tx, DEV);
      const dev = await bodies(tx, s);
      await actAs(tx, RACHEL);
      const rachel = await bodies(tx, s);
      const history = (await tx.query("select body from public.meeting_note_revisions")).rows.length;
      await actAs(tx, OLU);
      return { sam, dev, rachel, history, olu: await bodies(tx, s) };
    });
    expect(got.sam).toEqual(["Client may settle below 40k", "Next step: document request"]);
    expect(got.dev).toEqual(["Next step: document request"]);
    expect(got.rachel).toEqual(["Next step: document request"]);
    expect(got.history).toBe(0);
    expect(got.olu).toEqual([]);
  });

  it("a note saved and reopened is one record, and each save is kept in its history", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const n = await note(tx, s, "First draft");
      await tx.query("update public.meeting_notes set body = 'Second draft' where id = $1", [n]);
      await tx.query("update public.meeting_notes set body = 'Second draft' where id = $1", [n]); // unchanged: no new revision
      await tx.query("update public.meeting_notes set visibility = 'matter' where id = $1", [n]);
      const reopened = await one<{ count: number; body: string; revision: number; visibility: string }>(
        "select count(*) over ()::int as count, body, revision, visibility from public.meeting_notes where session_id = $1",
        [s],
        tx,
      );
      const history = (
        await tx.query<{ revision: number; body: string; visibility: string }>("select revision, body, visibility from public.meeting_note_revisions where note_id = $1 order by revision", [n])
      ).rows;
      await actAs(tx, DEV);
      const devHistory = (await tx.query("select 1 from public.meeting_note_revisions where note_id = $1", [n])).rows.length;
      return { reopened, history, devHistory };
    });
    expect(got.reopened).toEqual({ count: 1, body: "Second draft", revision: 3, visibility: "matter" });
    expect(got.history).toEqual([
      { revision: 1, body: "First draft", visibility: "private" },
      { revision: 2, body: "Second draft", visibility: "private" },
      { revision: 3, body: "Second draft", visibility: "matter" },
    ]);
    expect(got.devHistory).toBe(0);
  });

  it("only the author writes a note, and its history can't be written or changed", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const n = await note(tx, s, "Shared summary", "matter");
      await actAs(tx, DEV);
      const edited = (await tx.query("update public.meeting_notes set body = 'Dev was here' where id = $1", [n])).affectedRows;
      const forged = await refused(tx, () =>
        tx.query("insert into public.meeting_notes (session_id, workspace_id, author_id, body) values ($1, $2, $3, 'as Sam')", [s, firm, SAM]),
      );
      // Dev can add his own note to a meeting he reads.
      await note(tx, s, "Dev's own note");
      await actAs(tx, SAM);
      const rewrite = await refused(tx, () => tx.query("update public.meeting_note_revisions set body = 'rewritten' where note_id = $1", [n]));
      const insertHistory = await refused(tx, () =>
        tx.query("insert into public.meeting_note_revisions (note_id, revision, workspace_id, author_id, body, visibility) values ($1, 9, $2, $3, 'x', 'private')", [n, firm, SAM]),
      );
      const moveNote = await refused(tx, () => tx.query("update public.meeting_notes set author_id = $2 where id = $1", [n, DEV]));
      return { edited, forged, rewrite, insertHistory, moveNote, mine: await bodies(tx, s) };
    });
    expect(got).toEqual({ edited: 0, forged: "42501", rewrite: "42501", insertHistory: "42501", moveNote: "42501", mine: ["Shared summary"] });
  });

  it("a note on a walled meeting can't be written or read from outside the wall", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      const s = await session(tx, { client: null, matter: falcon });
      await note(tx, s, "Falcon target has two liens", "matter");
      await actAs(tx, DEV);
      return { read: await bodies(tx, s), write: await refused(tx, () => note(tx, s, "Peeking")) };
    });
    expect(got).toEqual({ read: [], write: "42501" });
  });
});
