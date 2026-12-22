import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { createTestDb, createUser, seedTestFirm, type TestPg, type TestTx } from "./harness";

/**
 * @mentions and Assign to in document comments (M4 Slice 4, Task 21), on the seeded firm (Marrow & Lisle).
 * Bellhaven's contract dispute is open to Dana, Sam and Priya; the Ridgeway acquisition is walled and Priya is
 * walled off it. A mention notifies whoever is newly named, as a notice only they read and only while they can
 * read the document; assigning a thread makes an M1 task that resolving the thread completes.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
const OUTSIDER = "00000000-0000-4000-8000-0000000007c2";
const ANCHOR = { quote: "pay rent", prefix: "The Tenant shall ", suffix: ".", from: 17, to: 25 };

let pg: TestPg;
let open: string; // a document on Bellhaven's open matter
let secret: string; // a document on the walled matter

async function one<T>(sql: string, params: unknown[], on: TestTx = pg): Promise<T> {
  return (await on.query<T>(sql, params)).rows[0]!;
}

/** As a signed-in member, kept. A statement that fails keeps nothing. */
async function kept<T>(who: string, fn: (tx: TestTx) => Promise<T>): Promise<T> {
  let result!: T;
  let failed: { error: unknown } | null = null;
  await pg
    .transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
      try {
        result = await fn(tx);
      } catch (error) {
        failed = { error };
        throw error;
      }
    })
    .catch((error: unknown) => {
      throw failed ? failed.error : error;
    });
  return result;
}

const outcome = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string; message?: string }) => `${e.code ?? "no code"} ${e.message ?? ""}`.trim(),
  );

const add = (tx: TestTx, doc: string, body: string, mentions: string[] = [], assignee: string | null = null) =>
  one<{ id: string }>("select public.document_comment_add($1, $2::jsonb, $3, $4::uuid[], $5) id", [
    doc,
    JSON.stringify(ANCHOR),
    body,
    mentions,
    assignee,
  ], tx).then((r) => r.id);

/** The comment notices about `comment`, as the database holds them: who got one, from whom. */
const notices = (comment: string) =>
  pg
    .query<{ user_id: string; actor_id: string; object: string; record_id: string }>(
      "select user_id, actor_id, object, record_id from public.notifications where kind = 'comment' and document_comment_id = $1 order by user_id",
      [comment],
    )
    .then((r) => r.rows);

/** The notices `who` can read about `comment`. */
const readable = (who: string, comment: string) =>
  kept(who, (tx) =>
    tx
      .query<{ id: string }>("select id from public.notifications where document_comment_id = $1", [comment])
      .then((r) => r.rows.length),
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  const insert = (client: string, matter: string, title: string) =>
    one<{ id: string }>(
      "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, $4, $5, $5) returning id",
      [firm, client, matter, title, dana],
    ).then((r) => r.id);
  open = await insert(SEED.clients.bellhaven, SEED.matters.contractDispute, "Bellhaven demand");
  secret = await insert(SEED.clients.ridgeway, SEED.matters.ridgewayAcquisition, "Ridgeway SPA markup");
  await createUser(pg, OUTSIDER, "owner@eastgate.example");
});

describe("document comment mentions", () => {
  it("tells each member a comment mentions, once, on the document's matter, and keeps only members", async () => {
    const id = await kept(dana, (tx) =>
      add(tx, open, "@Sam and @Priya, please check.", [sam, priya, sam, OUTSIDER, dana]),
    );
    const row = await one<{ mentions: string[] }>("select mentions from public.document_comments where id = $1", [id]);
    expect(row.mentions).toEqual([sam, priya, dana]);
    const sent = await notices(id);
    expect(sent.map((n) => n.user_id).sort()).toEqual([sam, priya].sort());
    expect(sent.every((n) => n.actor_id === dana && n.object === "matter" && n.record_id === SEED.matters.contractDispute)).toBe(true);
    expect(await readable(sam, id)).toBe(1);
    expect(await readable(dana, id)).toBe(0);
  });

  it("a reply's mentions notify too, and an edit tells only whoever it newly mentions", async () => {
    const id = await kept(dana, (tx) => add(tx, open, "First.", []));
    const answer = await kept(sam, (tx) =>
      one<{ id: string }>("select public.document_comment_reply($1, $2, $3::uuid[]) id", [id, "@Dana Okafor yes", [dana]], tx),
    );
    expect((await notices(answer.id)).map((n) => n.user_id)).toEqual([dana]);

    await kept(sam, (tx) =>
      tx.query("select public.document_comment_edit($1, $2, $3::uuid[])", [answer.id, "@Dana and @Priya yes", [dana, priya]]),
    );
    expect((await notices(answer.id)).map((n) => n.user_id).sort()).toEqual([dana, priya].sort());
  });

  it("someone walled off the document reads no notice of it", async () => {
    const id = await kept(dana, (tx) => add(tx, secret, "@Priya see this", [priya, sam]));
    expect(await readable(priya, id)).toBe(0);
    expect(await readable(sam, id)).toBe(1);
  });

  it("whoever has turned mentions off isn't told", async () => {
    await pg.query(
      "insert into public.notification_preferences (workspace_id, user_id, mentions) values ($1, $2, false) on conflict (workspace_id, user_id) do update set mentions = false",
      [firm, priya],
    );
    const id = await kept(dana, (tx) => add(tx, open, "@Priya again", [priya]));
    expect(await notices(id)).toEqual([]);
    await pg.query("update public.notification_preferences set mentions = true where workspace_id = $1 and user_id = $2", [firm, priya]);
  });

  it("deleting a comment takes its notices with it", async () => {
    const id = await kept(dana, (tx) => add(tx, open, "@Sam gone soon", [sam]));
    expect(await notices(id)).toHaveLength(1);
    await kept(dana, (tx) => tx.query("select public.document_comment_delete($1)", [id]));
    expect(await notices(id)).toEqual([]);
  });
});

describe("assigning a comment", () => {
  it("makes a task for someone it mentions, on the document's matter, told once as the task", async () => {
    const id = await kept(dana, (tx) => add(tx, open, "@Sam Reyes please redline clause 4.", [sam], sam));
    const row = await one<{ assignee_id: string; task_id: string }>(
      "select assignee_id, task_id from public.document_comments where id = $1",
      [id],
    );
    expect(row.assignee_id).toBe(sam);
    const task = await one<{ assignee_id: string; matter_id: string; client_id: string; title: string; notes: string; created_by: string }>(
      "select assignee_id, matter_id, client_id, title, notes, created_by from public.tasks where id = $1",
      [row.task_id],
    );
    expect(task).toMatchObject({
      assignee_id: sam,
      matter_id: SEED.matters.contractDispute,
      client_id: SEED.clients.bellhaven,
      title: "@Sam Reyes please redline clause 4.",
      notes: "From a comment on “Bellhaven demand”.",
      created_by: dana,
    });
    expect(await notices(id)).toEqual([]);
    const told = await pg.query("select 1 from public.notifications where kind = 'task' and task_id = $1 and user_id = $2", [row.task_id, sam]);
    expect(told.rows).toHaveLength(1);
  });

  it("can't assign someone the comment doesn't mention", async () => {
    expect(await outcome(kept(dana, (tx) => add(tx, open, "Please look.", [], sam)))).toBe("P0001 not_mentioned");
    expect(await outcome(kept(dana, (tx) => add(tx, open, "@Owner", [OUTSIDER], OUTSIDER)))).toBe("P0001 not_mentioned");
  });

  it("can't assign someone who can't open the document, unless a live cover of a team matter lets them read it", async () => {
    // Walled off: no cover opens a walled matter.
    expect(await outcome(kept(dana, (tx) => add(tx, secret, "@Priya Natarajan look.", [priya], priya)))).toBe("P0001 not_reader");
    // Bellhaven's lease renewal is Dana and Priya's team matter: Sam reads it only while he covers it.
    const team = await one<{ id: string }>(
      "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Renewal', $4, $4) returning id",
      [firm, SEED.clients.bellhaven, SEED.matters.leaseRenewal, dana],
    );
    expect(await outcome(kept(dana, (tx) => add(tx, team.id, "@Sam Reyes look.", [sam], sam)))).toBe("P0001 not_reader");
    const covering = async (who: string, matter: string) => {
      const { id } = await one<{ id: string }>(
        "insert into public.covers (workspace_id, principal_id, substitute_id, granted_by, expires_at) values ($1, $2, $3, $2, now() + interval '1 day') returning id",
        [firm, dana, who],
      );
      await pg.query("insert into public.cover_matters (cover_id, matter_id, workspace_id) values ($1, $2, $3)", [id, matter, firm]);
      return id;
    };
    const covers = [await covering(sam, SEED.matters.leaseRenewal), await covering(priya, SEED.matters.ridgewayAcquisition)];
    try {
      expect(await outcome(kept(dana, (tx) => add(tx, team.id, "@Sam Reyes look.", [sam], sam)))).toBe("ok");
      expect(await outcome(kept(dana, (tx) => add(tx, secret, "@Priya Natarajan look.", [priya], priya)))).toBe("P0001 not_reader");
    } finally {
      await pg.query("delete from public.covers where id = any($1::uuid[])", [covers]);
    }
  });

  it("deleting the thread, or its document for good, deletes its task if it isn't done", async () => {
    const taskOf = async (comment: string) =>
      (await one<{ task_id: string }>("select task_id from public.document_comments where id = $1", [comment])).task_id;
    const deleted = async (task: string) =>
      (await one<{ deleted_at: string | null }>("select deleted_at from public.tasks where id = $1", [task])).deleted_at;

    const openOne = await kept(dana, (tx) => add(tx, open, "@Sam Reyes check the dates.", [sam], sam));
    const doneOne = await kept(dana, (tx) => add(tx, open, "@Sam Reyes check the parties.", [sam], sam));
    const [openTask, doneTask] = [await taskOf(openOne), await taskOf(doneOne)];
    await pg.query("update public.tasks set completed_at = now(), completed_by = $2 where id = $1", [doneTask, sam]);
    await kept(dana, (tx) => tx.query("select public.document_comment_delete($1)", [openOne]));
    await kept(dana, (tx) => tx.query("select public.document_comment_delete($1)", [doneOne]));
    expect(await deleted(openTask)).not.toBeNull();
    expect(await deleted(doneTask)).toBeNull();
    // Sam's notice of the task goes with it.
    expect(await kept(sam, (tx) => tx.query("select 1 from public.notifications where task_id = $1", [openTask]).then((r) => r.rows.length))).toBe(0);

    const doc = await one<{ id: string }>(
      "insert into public.documents (workspace_id, client_id, matter_id, title, owner_id, created_by) values ($1, $2, $3, 'Purged', $4, $4) returning id",
      [firm, SEED.clients.bellhaven, SEED.matters.contractDispute, dana],
    );
    const onPurged = await taskOf(await kept(dana, (tx) => add(tx, doc.id, "@Sam Reyes file it.", [sam], sam)));
    await pg.query("delete from public.documents where id = $1", [doc.id]);
    expect(await deleted(onPurged)).not.toBeNull();
  });

  it("resolving the thread completes its task, and a reply that reopens it opens the task again", async () => {
    const id = await kept(dana, (tx) => add(tx, open, "@Sam Reyes check the dates.", [sam], sam));
    const { task_id } = await one<{ task_id: string }>("select task_id from public.document_comments where id = $1", [id]);
    const done = () => one<{ completed_at: string | null; completed_by: string | null }>(
      "select completed_at, completed_by from public.tasks where id = $1",
      [task_id],
    );
    await kept(sam, (tx) => tx.query("select public.document_comment_resolve($1, true)", [id]));
    expect(await done()).toMatchObject({ completed_by: sam });
    expect((await done()).completed_at).not.toBeNull();
    await kept(dana, (tx) => tx.query("select public.document_comment_reply($1, $2, '{}')", [id, "Not yet."]));
    expect(await done()).toEqual({ completed_at: null, completed_by: null });
    await kept(dana, (tx) => tx.query("select public.document_comment_resolve($1, true)", [id]));
    await kept(dana, (tx) => tx.query("select public.document_comment_resolve($1, false)", [id]));
    expect((await done()).completed_at).toBeNull();
  });

  it("a reply to an open thread leaves a task done elsewhere alone, and only a reader can settle a thread's task", async () => {
    const id = await kept(dana, (tx) => add(tx, secret, "@Sam Reyes look.", [sam], sam));
    const { task_id } = await one<{ task_id: string }>("select task_id from public.document_comments where id = $1", [id]);
    await pg.query("update public.tasks set completed_at = now(), completed_by = $2 where id = $1", [task_id, sam]);
    await kept(dana, (tx) => tx.query("select public.document_comment_reply($1, $2, '{}')", [id, "Thanks."]));
    expect((await one<{ completed_at: string | null }>("select completed_at from public.tasks where id = $1", [task_id])).completed_at).not.toBeNull();
    expect(await outcome(kept(priya, (tx) => tx.query("select private.document_comment_task_done($1, false)", [id])))).toMatch(/^P0002/);
  });
});
