import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 1, task 7: the change cursor, typing and presence that live delivery reads. Synthetic firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e0a01";
const PRIYA = "00000000-0000-4000-8000-0000000e0a02";
const DANIEL = "00000000-0000-4000-8000-0000000e0a03";
const OLU = "00000000-0000-4000-8000-0000000e0a04";

let db: TestPg;
let firm: string;
let other: string;
let general: string;
let room: string;

const actAs = (tx: TestTx, user: string) => tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await actAs(tx, user);
    return fn(tx);
  });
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
const body = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, email] of [
    [RACHEL, "rachel.lee@haleortiz.example"],
    [PRIYA, "priya.shah@haleortiz.example"],
    [DANIEL, "daniel.kim@haleortiz.example"],
    [OLU, "olu.ade@brightline.example"],
  ]) await createUser(db, id!, email!);
  firm = (await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).rows[0]!.id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal')", [firm, PRIYA, DANIEL]);
  other = (await db.query<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1) returning id", [OLU])).rows[0]!.id;
  general = (await db.query<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [firm])).rows[0]!.id;
  room = (await db.query<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'trial-team', $2) returning id", [firm, RACHEL])).rows[0]!.id;
  await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4)", [room, firm, RACHEL, PRIYA]);
}, 60_000);

describe("the change cursor", () => {
  it("moves forward when a message is posted, edited and deleted", async () => {
    const posted = await asUser(RACHEL, async (tx) =>
      (await tx.query<{ id: string; changed_at: string }>("select id, changed_at from public.message_post($1, $2::jsonb, 'draft', gen_random_uuid())", [general, body("draft")])).rows[0]!,
    );
    const edited = await asUser(RACHEL, async (tx) =>
      (await tx.query<{ changed_at: string }>("select changed_at from public.message_edit($1, $2::jsonb, 'final')", [posted.id, body("final")])).rows[0]!,
    );
    expect(new Date(edited.changed_at).getTime()).toBeGreaterThan(new Date(posted.changed_at).getTime());
    await asUser(RACHEL, (tx) => tx.query("select public.message_delete($1)", [posted.id]));
    const deleted = (await db.query<{ changed_at: string }>("select changed_at from public.channel_messages where id = $1", [posted.id])).rows[0]!;
    expect(new Date(deleted.changed_at).getTime()).toBeGreaterThan(new Date(edited.changed_at).getTime());
  });
});

describe("typing", () => {
  it("shows to the conversation's readers only, refuses a non-member of a private channel, and clears", async () => {
    await asUser(PRIYA, (tx) => tx.query("select public.channel_set_typing($1, true)", [room]));
    expect((await asUser(RACHEL, (tx) => tx.query("select user_id from public.channel_typing where channel_id = $1", [room]))).rows).toEqual([{ user_id: PRIYA }]);
    expect((await asUser(DANIEL, (tx) => tx.query("select 1 from public.channel_typing where channel_id = $1", [room]))).rows).toHaveLength(0);
    expect((await asUser(OLU, (tx) => tx.query("select 1 from public.channel_typing"))).rows).toHaveLength(0);
    await asUser(DANIEL, async (tx) => expect(await refused(tx, () => tx.query("select public.channel_set_typing($1, true)", [room]))).toBe("42501"));
    await asUser(PRIYA, (tx) => tx.query("select public.channel_set_typing($1, false)", [room]));
    expect((await db.query("select 1 from public.channel_typing where channel_id = $1", [room])).rows).toHaveLength(0);
  });

  it("stops reaching someone the moment they're removed", async () => {
    await asUser(RACHEL, (tx) => tx.query("select public.channel_set_typing($1, true)", [room]));
    expect((await asUser(PRIYA, (tx) => tx.query("select 1 from public.channel_typing where channel_id = $1", [room]))).rows).toHaveLength(1);
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, PRIYA]);
    expect((await asUser(PRIYA, (tx) => tx.query("select 1 from public.channel_typing where channel_id = $1", [room]))).rows).toHaveLength(0);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, PRIYA]);
  });
});

describe("presence", () => {
  it("shows to colleagues in the firm and to nobody else, and only you report your own", async () => {
    await asUser(PRIYA, (tx) => tx.query("select public.member_report_presence($1, 'active')", [firm]));
    await asUser(PRIYA, (tx) => tx.query("select public.member_report_presence($1, 'away')", [firm]));
    expect((await asUser(DANIEL, (tx) => tx.query("select user_id, state from public.member_presence where workspace_id = $1", [firm]))).rows).toEqual([
      { user_id: PRIYA, state: "away" },
    ]);
    expect((await asUser(OLU, (tx) => tx.query("select 1 from public.member_presence where workspace_id = $1", [firm]))).rows).toHaveLength(0);
    await asUser(OLU, async (tx) => expect(await refused(tx, () => tx.query("select public.member_report_presence($1, 'active')", [firm]))).toBe("42501"));
    await asUser(PRIYA, async (tx) => expect(await refused(tx, () => tx.query("select public.member_report_presence($1, 'busy')", [firm]))).toBe("22023"));
    void other;
  });
});
