import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { daysText } from "@spector/core/messages";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 5: how long a firm keeps its messages, and legal holds. A limit deletes for good, files too, a
 * thread as a whole; a hold on a matter stops that and every other way to delete what's in its channel. Synthetic firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e1001";
const PRIYA = "00000000-0000-4000-8000-0000000e1002";
const DANIEL = "00000000-0000-4000-8000-0000000e1003";
const ADA = "00000000-0000-4000-8000-0000000e1004";
const OLU = "00000000-0000-4000-8000-0000000e1005";

let db: TestPg;
let firm: string;
let general: string;
/** Private: Rachel and Priya. */
let room: string;
/** Rachel and Priya. */
let dm: string;
let client: string;
/** Open to the firm. */
let lease: { id: string; channel: string };
/** Walled: Priya leads it, and nobody else is on it. */
let falcon: { id: string; channel: string };

const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    return fn(tx);
  });
const read = async <T>(user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => tx.query<T>(sql, params))).rows;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
const all = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
/** The refusal's code and words. */
const refused = async (user: string, sql: string, params: unknown[] = []) => {
  try {
    await read(user, sql, params);
  } catch (err) {
    return { code: (err as { code?: string }).code, message: (err as Error).message };
  }
  throw new Error("The write went through");
};

const body = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const older = (id: string, days: number) => db.query("update public.channel_messages set created_at = now() - make_interval(days => $2) where id = $1", [id, days]);
const post = async (user: string, channel: string, text: string, daysAgo = 0, files?: string[]) => {
  const [m] = await read<{ id: string }>(
    user,
    files ? "select id from public.message_post_files($1, $2::jsonb, $3, gen_random_uuid(), $4::uuid[])" : "select id from public.message_post($1, $2::jsonb, $3, gen_random_uuid())",
    [channel, body(text), text, ...(files ? [files] : [])],
  );
  if (daysAgo) await older(m!.id, daysAgo);
  return m!.id;
};
const reply = async (user: string, parent: string, text: string, daysAgo = 0, also = false) => {
  const [m] = await read<{ id: string }>(user, "select id from public.message_reply($1, $2::jsonb, $3, gen_random_uuid(), null, $4)", [parent, body(text), text, also]);
  if (daysAgo) await older(m!.id, daysAgo);
  return m!.id;
};
const upload = async (user: string, channel: string, name: string) =>
  (await read<{ id: string; storage_path: string }>(user, "select id, storage_path from public.message_file_start($1, $2, 'application/pdf', 1200, null, null)", [channel, name]))[0]!;
const left = async (channel: string) => (await all<{ body_text: string }>("select body_text from public.channel_messages where channel_id = $1 and kind = 'message' order by created_at", [channel])).map((m) => m.body_text);

const setLimit = (user: string, scope: string, days: number | null) => read(user, "select * from public.message_set_retention($1, $2, $3)", [firm, scope, days]);
/** A limit that's a day old, so it deletes. */
const limit = async (scope: string, days: number | null) => {
  await setLimit(RACHEL, scope, days);
  await db.query("update public.retention_rules set starts_at = now() - interval '1 minute' where workspace_id = $1", [firm]);
};
const sweep = async () => (await one<{ n: number }>("select public.message_sweep() as n")).n;
const hold = (user: string, matter: string, reason = "Litigation with the landlord is likely") => read<{ id: string }>(user, "select * from public.matter_place_hold($1, $2)", [matter, reason]);
const release = (user: string, matter: string) => read(user, "select public.matter_release_hold($1)", [matter]);
const audit = async (action: string) => (await all<{ summary: string; actor_label: string }>("select summary, actor_label from public.audit_events where workspace_id = $1 and action = $2 order by at, id", [firm, action])).map((r) => [r.summary, r.actor_label]);

async function matter(name: string, lead: string, access: "open" | "walled") {
  const { id } = await one<{ id: string }>(
    "insert into public.matters (workspace_id, client_id, name, access, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status) values ($1, $2, $3, $4, 'open', $5, $5, 'cleared', now(), 'signed') returning id",
    [firm, client, name, access, lead],
  );
  return { id, channel: (await one<{ id: string }>("select id from public.channels where matter_id = $1", [id])).id };
}

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, email] of [
    [RACHEL, "rachel.lee@haleortiz.example"],
    [PRIYA, "priya.shah@haleortiz.example"],
    [DANIEL, "daniel.kim@haleortiz.example"],
    [ADA, "ada.bell@haleortiz.example"],
    [OLU, "olu.ade@brightline.example"],
  ]) await createUser(db, id!, email!);
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal'), ($1, $4, 'admin')", [firm, PRIYA, DANIEL, ADA]);
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
  general = (await one<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [firm])).id;
  room = (await one<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'trial-team', $2) returning id", [firm, RACHEL])).id;
  await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4)", [room, firm, RACHEL, PRIYA]);
  dm = (await read<{ id: string }>(RACHEL, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, [PRIYA]]))[0]!.id;
  client = (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [firm, RACHEL])).id;
  lease = await matter("Harbor lease", RACHEL, "open");
  falcon = await matter("Falcon acquisition", PRIYA, "walled");
}, 60_000);

beforeEach(async () => {
  await db.exec("delete from public.retention_rules");
  await db.exec("update public.matter_holds set released_at = now() - interval '2 days', placed_at = least(placed_at, now() - interval '3 days') where released_at is null or released_at > now() - interval '1 day'");
  await db.query("delete from public.channel_messages where workspace_id = $1", [firm]);
  await db.exec("delete from public.message_file_removals");
});

describe("a limit", () => {
  it("is set by an owner or admin, read by everyone in the firm, and starts a day later", async () => {
    await setLimit(ADA, "direct", 365);
    const [rule] = await read<{ days: number; hours: number; set_by: string }>(DANIEL, "select days, round(extract(epoch from starts_at - now()) / 3600)::int as hours, set_by from public.retention_rules where scope = 'direct'");
    expect(rule).toEqual({ days: 365, hours: 24, set_by: ADA });
    expect(await refused(PRIYA, "select public.message_set_retention($1, 'direct', 30)", [firm])).toMatchObject({ code: "42501" });
    expect(await refused(OLU, "select public.message_set_retention($1, 'direct', 30)", [firm])).toMatchObject({ code: "42501" });
    expect(await read(OLU, "select 1 from public.retention_rules")).toEqual([]);
    for (const [scope, days] of [["direct", 0], ["direct", 40000], ["huddles", 30]]) expect(await refused(RACHEL, "select public.message_set_retention($1, $2, $3)", [firm, scope, days])).toMatchObject({ code: "22023" });
    expect(await refused(RACHEL, "insert into public.retention_rules (workspace_id, scope, days) values ($1, 'public', 1)", [firm])).toMatchObject({ code: "42501" });
  });

  it("goes in the audit log, in words, once for each change", async () => {
    await db.exec("delete from public.retention_rules");
    await setLimit(ADA, "records", 2555);
    await setLimit(ADA, "records", 2555);
    await setLimit(RACHEL, "direct", 90);
    await setLimit(RACHEL, "direct", null);
    expect((await audit("messages.retention_changed")).slice(-3)).toEqual([
      ["Set messages in client and matter channels to be deleted after 7 years", "ada.bell"],
      ["Set direct messages to be deleted after 90 days", "rachel.lee"],
      ["Set direct messages to be kept forever", "rachel.lee"],
    ]);
    for (const days of [1, 30, 365, 400, 730]) expect((await one<{ t: string }>("select private.days_text($1) as t", [days])).t).toBe(daysText(days));
  });

  it("deletes nothing until it starts, and then what's past it, in its own kind of conversation only", async () => {
    await post(RACHEL, general, "Old in general", 40);
    await post(RACHEL, general, "New in general", 20);
    await post(RACHEL, room, "Old in the room", 40);
    await post(RACHEL, dm, "Old between us", 40);
    await post(RACHEL, lease.channel, "Old in the matter", 40);
    await setLimit(RACHEL, "public", 30);
    expect(await sweep()).toBe(0);
    await limit("public", 30);
    expect(await sweep()).toBe(1);
    expect(await left(general)).toEqual(["New in general"]);
    expect([...(await left(room)), ...(await left(dm)), ...(await left(lease.channel))]).toEqual(["Old in the room", "Old between us", "Old in the matter"]);
    await limit("private", 30);
    await limit("direct", 30);
    await limit("records", 30);
    expect(await sweep()).toBe(3);
    expect([...(await left(room)), ...(await left(dm)), ...(await left(lease.channel))]).toEqual([]);
    await limit("public", null);
    await older((await one<{ id: string }>("select id from public.channel_messages where body_text = 'New in general'")).id, 9000);
    expect(await sweep()).toBe(0);
  });

  it("takes a thread as a whole, once its last reply is past it", async () => {
    const live = await post(RACHEL, general, "Asked long ago", 100);
    await reply(PRIYA, live, "Answered long ago", 90);
    await reply(PRIYA, live, "Answered lately", 5);
    const done = await post(RACHEL, general, "Settled long ago", 100);
    await reply(PRIYA, done, "Agreed", 90, true);
    await limit("public", 30);
    expect(await sweep()).toBe(1);
    expect(await left(general)).toEqual(["Asked long ago", "Answered long ago", "Answered lately"]);
  });

  it("keeps a thread as long as a reply that was deleted would have kept it", async () => {
    const root = await post(RACHEL, general, "Asked long ago", 100);
    const late = await reply(PRIYA, root, "Taken back", 5);
    await read(PRIYA, "select public.message_delete($1)", [late]);
    await limit("public", 30);
    expect(await sweep()).toBe(0);
  });

  it("takes everything kept about a message, and queues its files to be removed", async () => {
    const file = await upload(RACHEL, general, "old.pdf");
    const old = await post(RACHEL, general, "Read this", 0, [file.id]);
    await read(RACHEL, "select public.message_edit($1, $2::jsonb, 'Read this one')", [old, body("Read this one")]);
    await read(PRIYA, "select public.message_react($1, '👍', true)", [old]);
    await read(PRIYA, "select public.message_pin($1, true)", [old]);
    await read(PRIYA, "select public.message_save($1, 'in_progress')", [old]);
    const deleted = await post(RACHEL, general, "Never mind");
    await read(RACHEL, "select public.message_delete($1)", [deleted]);
    await older(old, 40);
    await older(deleted, 40);
    const kept = await upload(RACHEL, general, "new.pdf");
    await post(RACHEL, general, "And this", 0, [kept.id]);
    // One that was scheduled is kept a second time, with what it said.
    const at = (text: string, when: string) => read<{ id: string }>(RACHEL, `select id from public.message_schedule($1, $2::jsonb, $3, now() + interval '${when}')`, [general, body(text), text]);
    const [due] = await at("Said at nine", "1 hour");
    await at("Still to say", "2 hours");
    await db.query("update public.scheduled_messages set send_at = now() - interval '1 minute' where id = $1", [due!.id]);
    await read(RACHEL, "select public.message_send_due()");
    await older((await one<{ id: string }>("select sent_message_id as id from public.scheduled_messages where id = $1", [due!.id])).id, 40);
    await limit("public", 30);
    expect(await sweep()).toBe(3);
    expect(await all("select body_text from public.scheduled_messages")).toEqual([{ body_text: "Still to say" }]);
    for (const table of ["message_edits", "message_reactions", "message_pins", "saved_messages"]) expect(await all(`select 1 from public.${table}`), table).toEqual([]);
    expect(await all("select storage_path from public.message_file_removals")).toEqual([{ storage_path: file.storage_path }]);
    expect(await all("select id from public.message_files where message_id is not null")).toEqual([{ id: kept.id }]);
    expect(await refused(RACHEL, "select 1 from public.message_file_removals")).toMatchObject({ code: "42501" });
  });

  it("leaves what you'd read read, and what you hadn't unread", async () => {
    const unread = async (user: string) => (await read<{ n: number }>(user, "select unread_count as n from public.channel_sidebar where channel_id = $1", [general]))[0]!.n;
    const mark = (user: string, id: string | null) => db.query("update public.channel_members set last_read_message_id = $3 where channel_id = $1 and user_id = $2", [general, user, id]);
    // An old question with a late reply stays, from before the last message both have read.
    const kept = await post(RACHEL, general, "Asked first", 100);
    await reply(RACHEL, kept, "And again", 5);
    const seen = await post(RACHEL, general, "Read by both", 50);
    await post(RACHEL, general, "Not read yet", 10);
    await mark(PRIYA, seen);
    const first = await post(RACHEL, general, "The oldest", 200);
    await mark(DANIEL, first);
    expect([await unread(PRIYA), await unread(DANIEL)]).toEqual([1, 3]);
    await limit("public", 30);
    expect(await sweep()).toBe(2);
    // Daniel hadn't read "Asked first": of the three he hadn't, one is gone.
    expect([await unread(PRIYA), await unread(DANIEL)]).toEqual([1, 2]);
  });

  it("says what it would take today, to an owner or admin", async () => {
    const root = await post(RACHEL, dm, "One", 40);
    await reply(PRIYA, root, "Two", 40);
    const gone = await post(RACHEL, dm, "Three", 40);
    await read(RACHEL, "select public.message_delete($1)", [gone]);
    await post(RACHEL, dm, "New");
    await post(PRIYA, falcon.channel, "Behind the wall", 40);
    await post(RACHEL, lease.channel, "In the open", 40);
    await hold(RACHEL, lease.id);
    const preview = (scope: string, days: number, user = ADA) => read(user, "select messages, conversations, held from public.message_retention_preview($1, $2, $3)", [firm, scope, days]);
    expect(await preview("direct", 30)).toEqual([{ messages: 2, conversations: 1, held: 0 }]);
    expect(await preview("direct", 365)).toEqual([{ messages: 0, conversations: 0, held: 0 }]);
    expect(await preview("records", 30)).toEqual([{ messages: 1, conversations: 1, held: 1 }]);
    // A hold behind a wall isn't told of, to an owner either.
    await db.query("insert into public.matter_holds (workspace_id, matter_id, reason, placed_by) values ($1, $2, 'Subpoena', $3)", [firm, falcon.id, PRIYA]);
    expect(await preview("records", 30)).toEqual([{ messages: 0, conversations: 0, held: 1 }]);
    expect(await refused(PRIYA, "select * from public.message_retention_preview($1, 'direct', 30)", [firm])).toMatchObject({ code: "42501" });
  });

  it("is asked for again at each conversation, so one taken back meanwhile takes no more", async () => {
    const other = (await one<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'open', 'lunch', $2) returning id", [firm, RACHEL])).id;
    await post(RACHEL, general, "Old in general", 40);
    await post(RACHEL, other, "Old at lunch", 40);
    await limit("public", 30);
    // Someone else's change, as the first conversation is done.
    await db.exec(`create function pg_temp.taken_back() returns trigger language plpgsql as $$ begin update public.retention_rules set days = null; return null; end $$;
      create trigger taken_back after delete on public.channel_messages for each statement execute function pg_temp.taken_back()`);
    try {
      expect(await sweep()).toBe(1);
    } finally {
      await db.exec("drop trigger taken_back on public.channel_messages");
    }
    expect([...(await left(general)), ...(await left(other))]).toHaveLength(1);
    await db.query("delete from public.channels where id = $1", [other]);
  });

  it("is carried out by the server alone", async () => {
    expect(await refused(RACHEL, "select public.message_sweep()")).toMatchObject({ code: "42501" });
  });
});

describe("a legal hold", () => {
  it("is placed and released by an owner or admin who can open the matter, one at a time", async () => {
    expect(await refused(PRIYA, "select public.matter_place_hold($1, 'x')", [falcon.id])).toMatchObject({ code: "42501", message: "Only an owner or admin can place a legal hold." });
    // Rachel owns the firm, and the wall holds for her too.
    expect(await refused(RACHEL, "select public.matter_place_hold($1, 'x')", [falcon.id])).toMatchObject({ code: "42501", message: "That matter isn't open to you." });
    expect(await refused(OLU, "select public.matter_place_hold($1, 'x')", [lease.id])).toMatchObject({ code: "42501" });
    expect(await refused(RACHEL, "select public.matter_place_hold($1, '  ')", [lease.id])).toMatchObject({ code: "22023" });
    expect(await refused(RACHEL, "select public.matter_place_hold($1, $2)", [lease.id, "x".repeat(501)])).toMatchObject({ code: "22001" });
    await hold(RACHEL, lease.id, "  The landlord wrote  ");
    expect(await read(DANIEL, "select reason, placed_by, released_at from public.matter_holds where matter_id = $1 and released_at is null", [lease.id])).toEqual([{ reason: "The landlord wrote", placed_by: RACHEL, released_at: null }]);
    expect(await read(OLU, "select 1 from public.matter_holds")).toEqual([]);
    expect(await refused(ADA, "select public.matter_place_hold($1, 'Again')", [lease.id])).toMatchObject({ code: "22023", message: "This matter is already on legal hold." });
    expect(await refused(DANIEL, "select public.matter_release_hold($1)", [lease.id])).toMatchObject({ code: "42501" });
    await release(ADA, lease.id);
    expect(await refused(ADA, "select public.matter_release_hold($1)", [lease.id])).toMatchObject({ code: "22023" });
    // It can be placed again, and the first one stays on record.
    await hold(ADA, lease.id);
    expect((await all("select 1 from public.matter_holds where matter_id = $1", [lease.id])).length).toBeGreaterThan(1);
  });

  it("is read only by who can open its matter, wall and all", async () => {
    await db.query("insert into public.matter_holds (workspace_id, matter_id, reason, placed_by) values ($1, $2, 'Subpoena', $3)", [firm, falcon.id, PRIYA]);
    expect(await read(PRIYA, "select reason from public.matter_holds where matter_id = $1 and released_at is null", [falcon.id])).toEqual([{ reason: "Subpoena" }]);
    expect(await read(RACHEL, "select 1 from public.matter_holds where matter_id = $1", [falcon.id])).toEqual([]);
  });

  it("goes in the audit log, behind the matter's wall", async () => {
    await hold(RACHEL, lease.id);
    await release(ADA, lease.id);
    const label = (await one<{ l: string }>("select name || ' (' || number || ')' as l from public.matters where id = $1", [lease.id])).l;
    expect((await audit("matter.hold_placed")).at(-1)).toEqual([`Put ${label} on legal hold`, "rachel.lee"]);
    expect((await audit("matter.hold_released")).at(-1)).toEqual([`Released the legal hold on ${label}`, "ada.bell"]);
    expect(await one("select count(*)::int as n from public.audit_events where action = 'matter.hold_placed' and matter_id is null")).toEqual({ n: 0 });
  });

  it("keeps everything in its matter's channel from being deleted, by a person or by a limit", async () => {
    const mine = await post(RACHEL, lease.channel, "The walkthrough is Tuesday", 40);
    await hold(RACHEL, lease.id);
    for (const user of [RACHEL, ADA]) expect(await refused(user, "select public.message_delete($1)", [mine])).toMatchObject({ code: "42501", message: "This matter is on legal hold, so nothing in its channel can be deleted." });
    await limit("records", 30);
    expect(await sweep()).toBe(0);
    // An edit keeps what it said before, so it's still allowed.
    await read(RACHEL, "select public.message_edit($1, $2::jsonb, 'The walkthrough is Wednesday')", [mine, body("The walkthrough is Wednesday")]);
    expect(await all("select body_text from public.message_edits where message_id = $1", [mine])).toEqual([{ body_text: "The walkthrough is Tuesday" }]);
    // Other channels go on as before.
    const other = await post(RACHEL, general, "Elsewhere");
    await read(RACHEL, "select public.message_delete($1)", [other]);
  });

  it("released, lets its limit delete again a day later", async () => {
    await post(RACHEL, lease.channel, "Long past the limit", 40);
    await limit("records", 30);
    await hold(RACHEL, lease.id);
    await release(RACHEL, lease.id);
    expect(await sweep()).toBe(0);
    await db.query("update public.matter_holds set placed_at = placed_at - interval '3 days', released_at = now() - interval '25 hours' where matter_id = $1 and released_at > now() - interval '1 hour'", [lease.id]);
    expect(await sweep()).toBe(1);
  });

  it("keeps the matter from being deleted, one or many at a time, and for good", async () => {
    await hold(RACHEL, lease.id);
    expect(await refused(RACHEL, "update public.matters set deleted_at = now() where id = $1", [lease.id])).toMatchObject({ code: "P0001", message: "on_hold" });
    const [bulk] = await read<{ r: { deleted: string[]; refused: { id: string; reason: string }[] } }>(RACHEL, "select public.bulk_delete('matter', $1::uuid[]) as r", [[lease.id]]);
    expect(bulk!.r).toMatchObject({ deleted: [], refused: [{ id: lease.id, reason: "on_hold" }] });
    await expect(db.query("delete from public.matters where id = $1", [lease.id])).rejects.toMatchObject({ message: "on_hold" });
    await release(RACHEL, lease.id);
    await read(RACHEL, "update public.matters set deleted_at = now() where id = $1", [lease.id]);
    expect(await refused(RACHEL, "select public.matter_place_hold($1, 'Too late')", [lease.id])).toMatchObject({ code: "22023", message: "This matter was deleted. Restore it first." });
    await read(RACHEL, "update public.matters set deleted_at = null where id = $1", [lease.id]);
  });

  it("doesn't stop a matter being closed, once a lawyer says why it stays, or opened again", async () => {
    const { id } = await matter("Harbor sublease", RACHEL, "open");
    await db.query("update public.matters set practice_area = 'Real estate', fee_terms = 'hourly' where id = $1", [id]);
    const answer = (kind: string, what: string, why: string | null = null, seen: string | null = null) => read(RACHEL, "select public.answer_closing_check($1, $2, $3, $4, $5)", [id, kind, what, why, seen]);
    const close = async () => (await read<{ r: unknown }>(RACHEL, "select public.close_matter($1) as r", [id]))[0]!.r;
    await hold(RACHEL, id);
    for (const kind of ["held_money", "closing_letter", "originals"]) await answer(kind, "done");
    expect(await close()).toEqual({ closed: false, reason: "unsettled", left: ["hold"] });
    const { checks } = (await read<{ r: { checks: { kind: string; seen: string }[] } }>(RACHEL, "select public.matter_closing($1) as r", [id]))[0]!.r;
    await answer("hold", "exception", "It outlasts the matter", checks.find((c) => c.kind === "hold")!.seen);
    const held = () => one("select m.status, count(h.id)::int as holds from public.matters m left join public.matter_holds h on h.matter_id = m.id and h.released_at is null where m.id = $1 group by m.id", [id]);
    expect(await close()).toEqual({ closed: true });
    expect(await held()).toEqual({ status: "closed", holds: 1 });
    expect(await read(RACHEL, "select public.reopen_matter($1, 'The landlord appealed') as r", [id])).toEqual([{ r: { reopened: true } }]);
    expect(await held()).toEqual({ status: "open", holds: 1 });
  });
});

describe("the files for an export", () => {
  it("are all that were sent, a deleted message's too, for an owner or admin who can open the matter", async () => {
    const a = await upload(DANIEL, lease.channel, "a.pdf");
    const b = await upload(DANIEL, lease.channel, "b.pdf");
    await upload(DANIEL, lease.channel, "never sent.pdf");
    await post(DANIEL, lease.channel, "First", 0, [a.id]);
    const gone = await post(DANIEL, lease.channel, "Second", 0, [b.id]);
    await read(DANIEL, "select public.message_delete($1)", [gone]);
    const files = (user: string, matterId: string) => read<{ name: string }>(user, "select name from public.message_export_files($1) order by name", [matterId]);
    expect(await files(ADA, lease.id)).toEqual([{ name: "a.pdf" }, { name: "b.pdf" }]);
    expect(await refused(DANIEL, "select * from public.message_export_files($1)", [lease.id])).toMatchObject({ code: "42501" });
    expect(await refused(RACHEL, "select * from public.message_export_files($1)", [falcon.id])).toMatchObject({ code: "42501" });
  });
});
