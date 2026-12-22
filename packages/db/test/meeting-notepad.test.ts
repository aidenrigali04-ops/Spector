import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M7 Meetings redesign, R2: the notepad. A note keeps its editor document beside its text, and a change to the
 * document alone is a save that counts; a private note's document is its author's alone. A meeting keeps one of
 * five templates. A person's role in a meeting is said by whoever runs it, never by the person. Hale & Ortiz LLP is
 * synthetic; every name is invented.
 */
const RACHEL = "00000000-0000-4000-8000-0000000c7f01"; // owner
const SAM = "00000000-0000-4000-8000-0000000c7f02"; // attorney, runs the meeting
const DEV = "00000000-0000-4000-8000-0000000c7f03"; // attorney, in it
const NY = "America/New_York";

let db: TestPg;
let firm: string;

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

const session = (tx: TestTx) =>
  id(
    `insert into public.meeting_sessions (workspace_id, title, starts_at, ends_at, time_zone)
     values ($1, 'Settlement strategy call', '2026-12-10T15:00:00Z', '2026-12-10T16:00:00Z', $2) returning id`,
    [firm, NY],
    tx,
  );
const doc = (text: string, heading = false) => ({
  type: "doc",
  content: [{ type: heading ? "heading" : "paragraph", ...(heading ? { attrs: { level: 2 } } : {}), content: [{ type: "text", text }] }],
});
const note = (tx: TestTx, s: string, body: string, visibility: "private" | "matter", d: object | null) =>
  id("insert into public.meeting_notes (session_id, workspace_id, body, visibility, doc) values ($1, $2, $3, $4, $5) returning id", [s, firm, body, visibility, d], tx);
const noteRow = (tx: TestTx, n: string) =>
  tx.query<{ revision: number; doc: { content: { type: string }[] } | null }>("select revision, doc from public.meeting_notes where id = $1", [n]).then((r) => r.rows[0]);

beforeAll(async () => {
  db = await createTestDb();
  await createUser(db, RACHEL, "rachel.lee@haleortiz.example");
  await createUser(db, SAM, "sam.okafor@haleortiz.example");
  await createUser(db, DEV, "dev.patel@haleortiz.example");
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'attorney')", [firm, SAM, DEV]);
}, 60_000);

describe("a note's document", () => {
  it("is kept beside its text, and a change to the document alone is a save", async () => {
    await asUser(db, SAM, async (tx) => {
      const n = await note(tx, await session(tx), "Where things stand", "matter", doc("Where things stand"));
      expect((await noteRow(tx, n))!.revision).toBe(1);
      // The same words, now a heading: kept, and counted.
      await tx.query("update public.meeting_notes set doc = $2 where id = $1", [n, doc("Where things stand", true)]);
      const after = (await noteRow(tx, n))!;
      expect(after.revision).toBe(2);
      expect(after.doc!.content[0]!.type).toBe("heading");
      // Nothing changed: not a save.
      await tx.query("update public.meeting_notes set doc = $2 where id = $1", [n, doc("Where things stand", true)]);
      expect((await noteRow(tx, n))!.revision).toBe(2);
    });
  });

  it("refuses anything but a document object", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      expect(await refused(tx, () => tx.query("insert into public.meeting_notes (session_id, workspace_id, body, doc) values ($1, $2, 'x', '[1, 2]')", [s, firm]))).toBe("23514");
    });
  });

  it("of a private note is its author's alone", async () => {
    await asUser(db, SAM, async (tx) => {
      const n = await note(tx, await session(tx), "Rhea's floor is $240k", "private", doc("Rhea's floor is $240k"));
      await actAs(tx, DEV);
      expect(await noteRow(tx, n)).toBeUndefined();
    });
  });
});

describe("a meeting's template", () => {
  it("is one of the five, set by its organizer", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      await tx.query("update public.meeting_sessions set template = 'deposition_prep' where id = $1", [s]);
      expect((await one<{ template: string }>("select template from public.meeting_sessions where id = $1", [s], tx)).template).toBe("deposition_prep");
      expect(await refused(tx, () => tx.query("update public.meeting_sessions set template = 'karaoke' where id = $1", [s]))).toBe("23514");
      await actAs(tx, DEV);
      const r = await tx.query("update public.meeting_sessions set template = 'client_intake' where id = $1", [s]);
      expect(r.affectedRows ?? 0).toBe(0);
    });
  });
});

describe("a person's role", () => {
  it("is said by whoever runs the meeting, and never by the person", async () => {
    await asUser(db, SAM, async (tx) => {
      const s = await session(tx);
      const dev = await id("insert into public.meeting_participants (session_id, workspace_id, user_id) values ($1, $2, $3) returning id", [s, firm, DEV], tx);
      const rhea = await id(
        "insert into public.meeting_participants (session_id, workspace_id, guest_name, guest_email, role) values ($1, $2, 'Rhea Bell', 'rhea@bellhaven.example', 'client') returning id",
        [s, firm],
        tx,
      );
      await tx.query("update public.meeting_participants set role = 'opposing_counsel' where id = $1", [rhea]);
      expect((await one<{ role: string }>("select role from public.meeting_participants where id = $1", [rhea], tx)).role).toBe("opposing_counsel");
      expect(await refused(tx, () => tx.query("update public.meeting_participants set role = 'judge' where id = $1", [rhea]))).toBe("23514");
      // Dev may mark his own attendance, but not say who he is.
      await actAs(tx, DEV);
      await tx.query("update public.meeting_participants set attendance = 'attended' where id = $1", [dev]);
      expect(await refused(tx, () => tx.query("update public.meeting_participants set role = 'client' where id = $1", [dev]))).toBe("42501");
    });
  });
});
