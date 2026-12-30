import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, createUser, ON_REAL_POSTGRES, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages: a group message opened again with somebody who has joined the firm again goes on as a new one. The old
 * one stays with those in it. Synthetic firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e1101";
const PRIYA = "00000000-0000-4000-8000-0000000e1102";
const DANIEL = "00000000-0000-4000-8000-0000000e1103"; // leaves and joins again
const NOOR = "00000000-0000-4000-8000-0000000e1104";

let db: TestPg;
let firm: string;
/** Rachel, Priya and Daniel, opened by Rachel. */
let group: string;

const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    return fn(tx);
  });
const read = async <T>(user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => tx.query<T>(sql, params))).rows;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
const says = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => e.message);

const body = (text: string, mention?: string) =>
  JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }, ...(mention ? [{ type: "mention", attrs: { id: mention, label: "someone" } }] : [])] }] });
const post = async (user: string, channel: string, text: string, mention?: string) =>
  (await read<{ id: string }>(user, "select id from public.message_post($1, $2::jsonb, $3, gen_random_uuid())", [channel, body(text, mention), text]))[0]!.id;
const open = async (user: string, people: string[]) => (await read<{ id: string }>(user, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, people]))[0]!.id;
const sidebar = async (user: string) =>
  (await read<{ id: string; unread: number }>(user, "select channel_id as id, unread_count as unread from public.channel_sidebar where kind in ('dm', 'group_dm')")).map((r) => [r.id, r.unread] as const);
const shown = async (user: string, id: string) => (await sidebar(user)).find(([c]) => c === id)?.[1];
const found = async (user: string, words: string) =>
  (await read<{ message_id: string }>(user, "select message_id from public.message_search($1, false, $2, null, null, null, null, null, null, null, null, null, true, 20, 0)", [firm, `${words}:*`])).length;
const readAll = (user: string, id: string) => read(user, "select public.channel_mark_read($1, (select m.id from public.channel_messages m where m.channel_id = $1 order by m.created_at desc, m.id desc limit 1))", [id]);

const comes = () => db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal')", [firm, DANIEL]);
const leaves = () => db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, DANIEL]);

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, email] of [
    [RACHEL, "rachel.lee@haleortiz.example"],
    [PRIYA, "priya.shah@haleortiz.example"],
    [DANIEL, "daniel.kim@haleortiz.example"],
    [NOOR, "noor.haddad@haleortiz.example"],
  ]) await createUser(db, id!, email!);
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal'), ($1, $4, 'attorney')", [firm, PRIYA, DANIEL, NOOR]);
}, 60_000);

beforeEach(async () => {
  await db.query("delete from public.channels where kind in ('dm', 'group_dm')");
  group = await open(RACHEL, [PRIYA, DANIEL]);
});

describe("a group somebody has come back to", () => {
  it("goes on as a new one with everybody, whoever opens it", async () => {
    for (const who of [RACHEL, DANIEL]) {
      await db.query("delete from public.channels where kind = 'group_dm'");
      group = await open(RACHEL, [PRIYA, DANIEL]);
      await post(PRIYA, group, "The lease is signed");
      await leaves();
      await comes();
      const next = await open(who, [RACHEL, PRIYA, DANIEL]);
      expect(next).not.toBe(group);
      expect(await one("select replaced_by, archived_at is not null as closed from public.channels where id = $1", [group])).toEqual({ replaced_by: next, closed: true });
      expect((await one<{ who: string[] }>("select array_agg(user_id::text order by user_id) as who from public.channel_members where channel_id = $1", [next])).who).toEqual([RACHEL, PRIYA, DANIEL]);
      // It's the one there is for them now.
      for (const again of [RACHEL, PRIYA, DANIEL]) expect(await open(again, [RACHEL, PRIYA, DANIEL])).toBe(next);
      await post(DANIEL, next, "Hello again");
      expect(await open(PRIYA, [RACHEL, DANIEL])).toBe(next);
    }
  });

  it("is the same group while nobody has left it, or nothing was said in it", async () => {
    await leaves();
    await comes();
    expect(await open(RACHEL, [PRIYA, DANIEL])).toBe(group);
    await post(RACHEL, group, "Hello");
    expect(await open(DANIEL, [PRIYA, RACHEL])).toBe(group);
  });

  it("goes on as a new one when what was said has been deleted", async () => {
    const m = await post(PRIYA, group, "Not for here");
    await read(PRIYA, "select public.message_delete($1)", [m]);
    await leaves();
    await comes();
    expect(await open(RACHEL, [PRIYA, DANIEL])).not.toBe(group);
  });

  it("can go on more than once", async () => {
    const ids = [group];
    for (let i = 0; i < 2; i++) {
      await post(PRIYA, ids.at(-1)!, `Round ${i}`);
      await leaves();
      await comes();
      ids.push(await open(RACHEL, [PRIYA, DANIEL]));
    }
    expect(new Set(ids).size).toBe(3);
    const next = await db.query<{ id: string; next: string | null }>("select id, replaced_by as next from public.channels where id = any($1::uuid[])", [ids]);
    expect(new Map(next.rows.map((r) => [r.id, r.next]))).toEqual(new Map([[ids[0], ids[1]], [ids[1], ids[2]], [ids[2], null]]));
  });

  it("a conversation of two is always the same one", async () => {
    const two = await open(RACHEL, [DANIEL]);
    const m = await post(RACHEL, two, "Between us");
    await leaves();
    await comes();
    expect(await open(RACHEL, [DANIEL])).toBe(two);
    expect(await read(DANIEL, "select id from public.channel_messages where channel_id = $1", [two])).toEqual([{ id: m }]);
  });
});

describe("the old group, for whoever came back", () => {
  it("shows nothing of itself: not its messages, files, pins, mentions, people, name or place in the new one", async () => {
    const m = await post(PRIYA, group, "Settlement figure", DANIEL);
    const file = (await read<{ id: string }>(PRIYA, "select id from public.message_file_start($1, 'offer.pdf', 'application/pdf', 1200, null, null)", [group]))[0]!.id;
    await read(PRIYA, "select id from public.message_post_files($1, $2::jsonb, 'The offer', gen_random_uuid(), $3::uuid[])", [group, body("The offer"), [file]]);
    await read(PRIYA, "select public.message_pin($1, true)", [m]);
    await read(PRIYA, "select id from public.message_reply($1, $2::jsonb, 'In a thread', gen_random_uuid(), null, false)", [m, body("In a thread")]);
    expect(await found(DANIEL, "settlement")).toBe(1);
    await leaves();
    await post(PRIYA, group, "While they were out");
    await comes();

    const sees = async (user: string) =>
      Promise.all(
        [
          "select 1 from public.channels where id = $1",
          "select 1 from public.channels where replaced_by is not null and $1::uuid is not null",
          "select 1 from public.channel_members where channel_id = $1",
          "select 1 from public.channel_messages where channel_id = $1",
          "select 1 from public.message_files where channel_id = $1",
          "select 1 from public.message_pins where channel_id = $1",
          "select 1 from public.message_mentions where channel_id = $1",
          "select 1 from public.thread_follows where channel_id = $1",
          "select 1 from public.channel_sidebar where channel_id = $1",
        ].map(async (sql) => (await read(user, sql, [group])).length > 0),
      );
    for (const opened of [false, true]) {
      if (opened) await open(RACHEL, [PRIYA, DANIEL]);
      expect(await sees(DANIEL), `opened: ${opened}`).toEqual(Array(9).fill(false));
      expect(await found(DANIEL, "settlement") + await found(DANIEL, "while")).toBe(0);
      expect(await read(DANIEL, "select * from private.activity_found($1, false, 50)", [firm])).toEqual([]);
    }
    expect(await sees(PRIYA)).toEqual([true, true, true, true, true, true, true, true, true]);
    expect(await says(post(DANIEL, group, "Hello?"))).toBe("That conversation isn't open to you.");
    const next = await open(DANIEL, [RACHEL, PRIYA]);
    expect(await read(DANIEL, "select 1 from public.channel_messages where channel_id = $1", [next])).toEqual([]);
    expect(await read(DANIEL, "select last_message_at from public.channels where id = $1", [next])).toEqual([{ last_message_at: null }]);
  });
});

describe("the old group, for those in it", () => {
  const goOn = async () => {
    await leaves();
    await comes();
    return open(RACHEL, [PRIYA, DANIEL]);
  };

  it("they read and search it, and nobody posts, replies or schedules in it", async () => {
    const m = await post(PRIYA, group, "Settlement figure");
    await read(PRIYA, "select id from public.message_schedule($1, $2::jsonb, 'Later', now() + interval '1 hour')", [group, body("Later")]);
    const next = await goOn();
    expect(await read(PRIYA, "select replaced_by as v from public.channels where id = $1", [group])).toEqual([{ v: next }]);
    expect(await found(PRIYA, "settlement")).toBe(1);
    const refusal = "This conversation goes on in a new group. Send it there.";
    expect(await read(PRIYA, "select author_id, body_text from public.channel_messages where channel_id = $1 and kind = 'archived'", [group])).toEqual([
      { author_id: RACHEL, body_text: "started a new group with the same people" },
    ]);
    expect(await says(post(PRIYA, group, "One more thing"))).toBe(refusal);
    expect(await says(read(PRIYA, "select id from public.message_reply($1, $2::jsonb, 'x', gen_random_uuid(), null, false)", [m, body("x")]))).toBe(refusal);
    // What was scheduled for it isn't sent on: its writer hears why.
    await db.query("update public.scheduled_messages set send_at = now() - interval '1 minute' where channel_id = $1", [group]);
    await read(PRIYA, "select public.message_send_due()");
    expect(await one("select sent_at, failure from public.scheduled_messages where channel_id = $1", [group])).toEqual({ sent_at: null, failure: refusal });
    expect(await read(PRIYA, "select 1 from public.channel_messages where channel_id = $1", [next])).toEqual([]);
  });

  it("it stays in their sidebar until they've read it and the new one is there", async () => {
    await post(PRIYA, group, "The lease is signed");
    await post(PRIYA, group, "And witnessed");
    const next = await goOn();
    // Rachel opened the new one, and has two to read in the old. Priya has read the old, and nothing is said in the new yet.
    expect([await shown(RACHEL, group), await shown(RACHEL, next)]).toEqual([2, 0]);
    expect([await shown(PRIYA, group), await shown(PRIYA, next)]).toEqual([0, undefined]);
    await readAll(RACHEL, group);
    expect(await shown(RACHEL, group)).toBeUndefined();

    await post(RACHEL, next, "Welcome back");
    expect([await shown(PRIYA, group), await shown(PRIYA, next)]).toEqual([undefined, 1]);
    expect([await shown(DANIEL, group), await shown(DANIEL, next)]).toEqual([undefined, 1]);
  });

  it("Mark all as read reads it too", async () => {
    await post(PRIYA, group, "The lease is signed");
    await goOn();
    expect(await shown(RACHEL, group)).toBe(1);
    await read(RACHEL, "select public.message_mark_all_read($1, now())", [firm]);
    expect(await shown(RACHEL, group)).toBeUndefined();
  });

  it("what each had set for it comes along, and whoever came back starts with nothing set", async () => {
    await post(PRIYA, group, "The lease is signed");
    await db.query("insert into public.channel_prefs (channel_id, user_id, notify, muted) values ($1, $2, 'mentions', true), ($1, $3, 'all', true)", [group, PRIYA, DANIEL]);
    const next = await goOn();
    expect((await db.query("select user_id, notify, muted from public.channel_prefs where channel_id = $1", [next])).rows).toEqual([{ user_id: PRIYA, notify: "mentions", muted: true }]);
  });

  it("what they were writing comes along, also from a page still open on the old one, and a reply stays with its thread", async () => {
    const m = await post(PRIYA, group, "The lease is signed");
    const save = (user: string, channel: string, text: string, thread: string | null = null) => read(user, "select public.message_save_draft($1, $2, '[]'::jsonb, $3)", [channel, text, thread]);
    const drafts = async (user: string) => (await read<{ channel: string; thread: string | null; text: string }>(user, "select channel_id as channel, thread_parent_id as thread, text from public.message_drafts order by text")).map((d) => [d.channel, d.thread, d.text]);
    await save(PRIYA, group, "Shall we");
    await save(PRIYA, group, "In reply", m);
    await save(DANIEL, group, "From before");
    const next = await goOn();
    expect(await drafts(PRIYA)).toEqual([[group, m, "In reply"], [next, null, "Shall we"]]);
    // Whoever came back starts with nothing written.
    expect(await drafts(DANIEL)).toEqual([]);
    expect(await one("select count(*)::int as n from public.message_drafts where channel_id = $1 and user_id = $2", [next, DANIEL])).toEqual({ n: 0 });

    // The old page saves once more, and then again: the last of it is kept, once.
    await save(PRIYA, group, "Shall we meet");
    await save(PRIYA, group, "Shall we meet at 3?");
    expect(await drafts(PRIYA)).toEqual([[group, m, "In reply"], [next, null, "Shall we meet at 3?"]]);
    // What's begun in the new one stays, before it.
    await save(PRIYA, next, "Welcome back.");
    await save(PRIYA, group, "Shall we meet at 3?");
    expect(await drafts(PRIYA)).toEqual([[group, m, "In reply"], [next, null, "Welcome back.\n\nShall we meet at 3?"]]);
    await save(PRIYA, group, "");
    expect(await drafts(PRIYA)).toEqual([[group, m, "In reply"], [next, null, "Welcome back."]]);
  });

  it.runIf(ON_REAL_POSTGRES)("two people opening it at once get the same new one", async () => {
    await post(PRIYA, group, "The lease is signed");
    await leaves();
    await comes();
    const ids = await Promise.all([RACHEL, PRIYA, DANIEL, RACHEL].map((who) => open(who, [RACHEL, PRIYA, DANIEL])));
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).not.toBe(group);
  });
});
