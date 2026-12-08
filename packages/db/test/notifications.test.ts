import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M1 Clients and matters, slice 7, task 40: notifications. You hear when someone mentions you, gives you
 * something, or changes a record you follow; never about your own changes; and only while you can see
 * the record. Hale & Ortiz LLP is synthetic; every name is invented.
 *
 * Priya leads the walled Falcon matter. Dev is an attorney off the wall. Olu is in another firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000007a1"; // owner
const SAM = "00000000-0000-4000-8000-0000000007a2"; // attorney
const PRIYA = "00000000-0000-4000-8000-0000000007a3"; // attorney, on the wall
const DEV = "00000000-0000-4000-8000-0000000007a4"; // attorney, off the wall
const OLU = "00000000-0000-4000-8000-0000000007a5"; // another firm's owner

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

interface Notice {
  kind: string;
  object: string | null;
  record_id: string | null;
  actor_id: string | null;
  activity_id: string | null;
  task_id: string | null;
  detail: string | null;
}
/** What the person acting now can read of their notices, oldest first. */
const notices = async (tx: TestTx) =>
  (
    await tx.query<Notice>(
      "select kind, object, record_id, actor_id, activity_id, task_id, detail from public.notifications order by created_at, kind, record_id",
    )
  ).rows;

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

const note = (tx: TestTx, on: { client?: string; matter?: string }, mentions: string[] = [], body = "Spoke with their general counsel about the renewal.") =>
  id(
    "insert into public.activities (workspace_id, kind, client_id, matter_id, body, mentions) values ($1, 'note', $2, $3, $4, $5::uuid[]) returning id",
    [firm, on.client ?? null, on.matter ?? null, body, mentions],
    tx,
  );
const follow = (tx: TestTx, object: "client" | "matter", record: string) =>
  tx.query("insert into public.follows (workspace_id, object, record_id) values ($1, $2, $3)", [firm, object, record]);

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
  // The walled matter is Priya's: its creator leads its team.
  falcon = await id("insert into public.matters (workspace_id, client_id, name, access, practice_area, created_by) values ($1, $2, 'Falcon acquisition', 'walled', 'Corporate', $3) returning id", [
    firm,
    falconClient,
    PRIYA,
  ]);
}, 60_000);

describe("notifications", () => {
  it("a mention reaches whoever is mentioned, and never the author", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const activity = await note(tx, { client: acme }, [RACHEL, SAM]);
      const sam = await notices(tx);
      await actAs(tx, RACHEL);
      return { activity, sam, rachel: await notices(tx) };
    });
    expect(got.sam).toEqual([]);
    expect(got.rachel).toEqual([{ kind: "mention", object: "client", record_id: acme, actor_id: SAM, activity_id: got.activity, task_id: null, detail: null }]);
  });

  it("someone else's note on a followed record reaches its followers, and a mention wins over a follow", async () => {
    const got = await asUser(db, RACHEL, async (tx) => {
      await follow(tx, "client", acme);
      await follow(tx, "matter", acmeMatter);
      await actAs(tx, DEV);
      await follow(tx, "client", acme);
      await actAs(tx, SAM);
      await follow(tx, "matter", acmeMatter);
      const activity = await note(tx, { client: acme, matter: acmeMatter }, [RACHEL]);
      const sam = await notices(tx);
      await actAs(tx, RACHEL);
      const rachel = await notices(tx);
      await actAs(tx, DEV);
      return { activity, sam, rachel, dev: await notices(tx) };
    });
    expect(got.sam).toEqual([]);
    expect(got.rachel).toEqual([expect.objectContaining({ kind: "mention", object: "matter", record_id: acmeMatter, activity_id: got.activity })]);
    expect(got.dev).toEqual([expect.objectContaining({ kind: "activity", object: "client", record_id: acme, actor_id: SAM, activity_id: got.activity })]);
  });

  it("a mention added in an edit reaches only the newly mentioned", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const activity = await note(tx, { client: acme }, [RACHEL]);
      await tx.query("update public.activities set mentions = $2::uuid[], body = body || ' Dev, can you take the call?' where id = $1", [activity, [RACHEL, DEV]]);
      await actAs(tx, RACHEL);
      const rachel = await notices(tx);
      await actAs(tx, DEV);
      return { rachel, dev: await notices(tx) };
    });
    expect(got.rachel).toHaveLength(1);
    expect(got.dev).toEqual([expect.objectContaining({ kind: "mention", actor_id: SAM })]);
  });

  it("giving someone a client, a matter, a place on its team or a task tells them; giving it to yourself doesn't", async () => {
    const got = await asUser(db, RACHEL, async (tx) => {
      await tx.query("update public.clients set responsible_id = $2 where id = $1", [acme, SAM]);
      await tx.query("update public.clients set originating_id = $2 where id = $1", [acme, SAM]);
      await tx.query("update public.matters set lead_id = $2 where id = $1", [acmeMatter, DEV]);
      await tx.query("update public.matters set lead_id = $2 where id = $1", [acmeMatter, RACHEL]);
      await tx.query("insert into public.matter_team (matter_id, workspace_id, user_id, role) values ($1, $2, $3, 'member')", [acmeMatter, firm, PRIYA]);
      const task = await id("insert into public.tasks (workspace_id, title, assignee_id, matter_id) values ($1, 'Draft the answer', $2, $3) returning id", [firm, PRIYA, acmeMatter], tx);
      await tx.query("insert into public.tasks (workspace_id, title, matter_id) values ($1, 'Read the complaint', $2)", [firm, acmeMatter]);
      const loose = await id("insert into public.tasks (workspace_id, title, assignee_id) values ($1, 'Renew the bar card', $2) returning id", [firm, DEV], tx);
      await tx.query("update public.tasks set assignee_id = $2 where id = $1", [task, DEV]);
      const rachel = await notices(tx);
      await actAs(tx, SAM);
      const sam = await notices(tx);
      await actAs(tx, DEV);
      const dev = await notices(tx);
      await actAs(tx, PRIYA);
      return { task, loose, rachel, sam, dev, priya: await notices(tx) };
    });
    expect(got.rachel).toEqual([]);
    expect(got.sam).toEqual([expect.objectContaining({ kind: "assigned", object: "client", record_id: acme, actor_id: RACHEL })]);
    expect(got.dev).toEqual([
      expect.objectContaining({ kind: "assigned", object: "matter", record_id: acmeMatter }),
      expect.objectContaining({ kind: "task", object: "matter", record_id: acmeMatter, task_id: got.task }),
      expect.objectContaining({ kind: "task", object: null, record_id: null, task_id: got.loose }),
    ]);
    expect(got.priya).toEqual([
      expect.objectContaining({ kind: "task", object: "matter", record_id: acmeMatter, task_id: got.task }),
      expect.objectContaining({ kind: "team", object: "matter", record_id: acmeMatter, actor_id: RACHEL }),
    ]);
  });

  it("a followed matter moving to another stage tells its followers, with the stage's name as it was", async () => {
    const at = async (name: string) =>
      id(
        "select s.id from public.pipeline_stages s join public.pipelines p on p.id = s.pipeline_id where p.workspace_id = $1 and p.kind = 'intake' and s.name = $2",
        [firm, name],
      );
    const [lead, consultation] = [await at("New lead"), await at("Consultation")];
    const got = await asUser(db, DEV, async (tx) => {
      await follow(tx, "matter", acmeMatter);
      await actAs(tx, SAM);
      await follow(tx, "matter", acmeMatter);
      const moved = (await one<{ answer: unknown }>("select public.move_matter($1, $2, $3) as answer", [acmeMatter, consultation, lead], tx)).answer;
      await tx.query("update public.pipeline_stages set name = 'First meeting' where id = $1", [consultation]);
      const sam = await notices(tx);
      await actAs(tx, DEV);
      return { moved, sam, dev: await notices(tx) };
    });
    expect(got.moved).toEqual({ moved: true });
    expect(got.sam).toEqual([]);
    expect(got.dev).toEqual([expect.objectContaining({ kind: "stage", object: "matter", record_id: acmeMatter, actor_id: SAM, detail: "Consultation" })]);
  });

  it("a notice is only as readable as its record: walled off, it's gone, and so is its unread count", async () => {
    const got = await asUser(db, PRIYA, async (tx) => {
      await note(tx, { matter: falcon }, [DEV], "Falcon's board meets Thursday.");
      await actAs(tx, DEV);
      const walled = await notices(tx);
      const unread = await one<{ n: number }>("select count(*)::int as n from public.notifications where read_at is null", [], tx);
      await actAs(tx, PRIYA);
      await tx.query("insert into public.matter_team (matter_id, workspace_id, user_id, role) values ($1, $2, $3, 'member')", [falcon, firm, DEV]);
      await actAs(tx, DEV);
      return { walled, unread: unread.n, onTheTeam: await notices(tx) };
    });
    expect(got.walled).toEqual([]);
    expect(got.unread).toBe(0);
    // On the team, the matter is his to read, and so is what was said to him about it.
    expect(got.onTheTeam.map((n) => n.kind)).toEqual(["mention", "team"]);
  });

  it("a notice made while its matter was open is gone once the matter is walled, back on its team, and gone again off it", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await note(tx, { matter: acmeMatter }, [DEV], "Dev, the expert report is in.");
      await actAs(tx, DEV);
      const open = await notices(tx);
      const unread = async () => (await one<{ n: number }>("select count(*)::int as n from public.notifications where read_at is null", [], tx)).n;
      // Rachel made the matter, so she leads its team and may wall it.
      await actAs(tx, RACHEL);
      await tx.query("update public.matters set access = 'walled' where id = $1", [acmeMatter]);
      await actAs(tx, DEV);
      const walled = { seen: await notices(tx), unread: await unread() };
      await actAs(tx, RACHEL);
      await tx.query("insert into public.matter_team (matter_id, workspace_id, user_id, role) values ($1, $2, $3, 'member')", [acmeMatter, firm, DEV]);
      await actAs(tx, DEV);
      const onTeam = (await notices(tx)).map((n) => n.kind);
      await actAs(tx, RACHEL);
      const removed = await tx.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [acmeMatter, DEV]);
      await actAs(tx, DEV);
      return { open, walled, onTeam, removed: removed.affectedRows, off: { seen: await notices(tx), unread: await unread() } };
    });
    expect(got.open).toEqual([expect.objectContaining({ kind: "mention", object: "matter", record_id: acmeMatter })]);
    expect(got.walled).toEqual({ seen: [], unread: 0 });
    expect(got.onTeam).toEqual(["mention", "team"]);
    expect(got.removed).toBe(1);
    expect(got.off).toEqual({ seen: [], unread: 0 });
  });

  it("a note on a person names the person", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const lena = await id("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Lena', 'Marsh', $2) returning id", [firm, SAM], tx);
      await tx.query("insert into public.activities (workspace_id, kind, person_id, body, mentions) values ($1, 'note', $2, 'Rachel, Lena called about the invoice.', $3::uuid[])", [
        firm,
        lena,
        [RACHEL],
      ]);
      await actAs(tx, RACHEL);
      return { lena, seen: await notices(tx) };
    });
    expect(got.seen).toEqual([expect.objectContaining({ kind: "mention", object: "person", record_id: got.lena, actor_id: SAM })]);
  });

  it("a deleted note or task takes its notices with it", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      const activity = await note(tx, { client: acme }, [RACHEL]);
      const task = await id("insert into public.tasks (workspace_id, title, assignee_id, client_id) values ($1, 'Send the engagement letter', $2, $3) returning id", [firm, RACHEL, acme], tx);
      await actAs(tx, RACHEL);
      const before = await notices(tx);
      await actAs(tx, SAM);
      await tx.query("update public.activities set deleted_at = now() where id = $1", [activity]);
      await tx.query("update public.tasks set deleted_at = now() where id = $1", [task]);
      await actAs(tx, RACHEL);
      return { before, after: await notices(tx) };
    });
    expect(got.before).toHaveLength(2);
    expect(got.after).toEqual([]);
  });

  it("the recipient marks a notice read and changes nothing else; no one else reads or changes it", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await note(tx, { client: acme }, [RACHEL]);
      await actAs(tx, RACHEL);
      const read = await tx.query("update public.notifications set read_at = now() where read_at is null");
      const kind = await refused(tx, () => tx.query("update public.notifications set kind = 'team'"));
      const insert = await refused(tx, () =>
        tx.query("insert into public.notifications (workspace_id, user_id, kind, object, record_id) values ($1, $2, 'assigned', 'client', $3)", [firm, RACHEL, acme]),
      );
      const remove = await refused(tx, () => tx.query("delete from public.notifications"));
      await actAs(tx, DEV);
      const dev = await notices(tx);
      const devUpdate = await tx.query("update public.notifications set read_at = null");
      await actAs(tx, OLU);
      const olu = await notices(tx);
      await actAs(tx, RACHEL);
      const left = await one<{ read: boolean }>("select read_at is not null as read from public.notifications", [], tx);
      return { read: read.affectedRows, kind, insert, remove, dev, devUpdate: devUpdate.affectedRows, olu, left: left.read };
    });
    expect(got.read).toBe(1);
    expect(got.kind).toBe("42501");
    expect(got.insert).toBe("42501");
    expect(got.remove).toBe("42501");
    expect(got.dev).toEqual([]);
    expect(got.devUpdate).toBe(0);
    expect(got.olu).toEqual([]);
    expect(got.left).toBe(true);
  });

  it("a kind of notice turned off is never made; preferences are each member's own", async () => {
    const got = await asUser(db, RACHEL, async (tx) => {
      await tx.query("insert into public.notification_preferences (workspace_id, mentions, assignments, follows) values ($1, false, true, false)", [firm]);
      await follow(tx, "client", acme);
      await actAs(tx, SAM);
      const others = await tx.query("select * from public.notification_preferences");
      const theirs = await refused(tx, () =>
        tx.query("insert into public.notification_preferences (workspace_id, user_id, mentions) values ($1, $2, true)", [firm, RACHEL]),
      );
      await note(tx, { client: acme }, [RACHEL]);
      await note(tx, { client: acme });
      await tx.query("update public.clients set responsible_id = $2 where id = $1", [acme, RACHEL]);
      await actAs(tx, RACHEL);
      return { others: others.rows, theirs, rachel: await notices(tx) };
    });
    expect(got.others).toEqual([]);
    expect(got.theirs).toBe("42501");
    expect(got.rachel).toEqual([expect.objectContaining({ kind: "assigned", object: "client" })]);
  });

  it("no one writes a preference into a firm they're not in, or changes or deletes a colleague's", async () => {
    const got = await asUser(db, RACHEL, async (tx) => {
      await tx.query("insert into public.notification_preferences (workspace_id, mentions) values ($1, false)", [firm]);
      await actAs(tx, SAM);
      const update = await tx.query("update public.notification_preferences set mentions = true");
      const remove = await tx.query("delete from public.notification_preferences");
      await actAs(tx, OLU);
      const outsider = await refused(tx, () => tx.query("insert into public.notification_preferences (workspace_id, mentions) values ($1, false)", [firm]));
      await actAs(tx, RACHEL);
      const rachel = await one<{ mentions: boolean }>("select mentions from public.notification_preferences", [], tx);
      return { update: update.affectedRows, remove: remove.affectedRows, outsider, mentions: rachel.mentions };
    });
    expect(got).toEqual({ update: 0, remove: 0, outsider: "42501", mentions: false });
  });

  it("only a trigger makes a notice: called directly, notify does nothing", async () => {
    const got = await asUser(db, SAM, async (tx) => {
      await tx.query("select private.notify($1, $2, 'assigned', 'client', $3, null, null, null, $4)", [firm, RACHEL, acme, SAM]);
      await actAs(tx, RACHEL);
      return notices(tx);
    });
    expect(got).toEqual([]);
  });

  it("a change with no one behind it notifies no one", async () => {
    await db.query("update public.clients set responsible_id = $2 where id = $1", [acme, DEV]);
    const dev = await asUser(db, DEV, notices);
    await db.query("update public.clients set responsible_id = null where id = $1", [acme]);
    expect(dev).toEqual([]);
  });
});
