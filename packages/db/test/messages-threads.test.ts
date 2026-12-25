import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 3: threads, direct messages, statuses, Later, Activity and tasks from messages. A thread is read
 * as its conversation is (private.can_read_channel), so removal hides it with everything kept about it. Synthetic firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e0c01";
const PRIYA = "00000000-0000-4000-8000-0000000e0c02";
const DANIEL = "00000000-0000-4000-8000-0000000e0c03";
const DEV = "00000000-0000-4000-8000-0000000e0c04";
const OLU = "00000000-0000-4000-8000-0000000e0c05";
const FIRM = [RACHEL, PRIYA, DANIEL, DEV];

interface Message {
  id: string;
  channel_id: string;
  thread_parent_id: string | null;
  also_in_channel: boolean;
  created_at: string;
}

let db: TestPg;
let firm: string;
let general: string;
/** Private: Rachel, Priya and Daniel. */
let room: string;
/** Rachel and Priya. */
let dm: string;
/** Priya leads it; nobody else on it. */
let falcon: string;

const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    return fn(tx);
  });
/** The refusal's code and words, with the transaction usable after. */
async function refusal(tx: TestTx, write: () => Promise<unknown>): Promise<{ code?: string; message: string }> {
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
const refusedAs = async (user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => refusal(tx, () => tx.query(sql, params)))).code;
const run = (user: string, sql: string, params: unknown[] = []) => asUser(user, (tx) => tx.query(sql, params));
const read = async <T>(user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => tx.query<T>(sql, params))).rows;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

const body = (text: string, mentions: string[] = []) =>
  JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }, ...mentions.map((id) => ({ type: "mention", attrs: { id, label: "someone" } }))] }],
  });
const COLUMNS = "id, channel_id, thread_parent_id, also_in_channel, created_at::text as created_at";
const post = async (user: string, channel: string, text: string, mentions: string[] = []) =>
  (await read<Message>(user, `select ${COLUMNS} from public.message_post($1, $2::jsonb, $3, gen_random_uuid())`, [channel, body(text, mentions), text]))[0]!;
const REPLY = `select ${COLUMNS} from public.message_reply($1, $2::jsonb, $3, coalesce($4::uuid, gen_random_uuid()), $5::uuid[], $6)`;
const reply = async (user: string, parent: string, text: string, o: { also?: boolean; mentions?: string[]; key?: string; files?: string[] } = {}) =>
  (await read<Message>(user, REPLY, [parent, body(text, o.mentions), text, o.key ?? null, o.files ?? null, o.also ?? false]))[0]!;
const refusedReply = (user: string, parent: string) => refusedAs(user, REPLY, [parent, body("hi"), "hi", null, null, false]);

const threadOf = (root: string) =>
  one<{ reply_count: number; last_reply_at: string | null; reply_authors: string[]; changed_at: string }>(
    "select reply_count, last_reply_at::text, reply_authors::text[], changed_at::text from public.channel_messages where id = $1",
    [root],
  );
const sidebarOf = async (user: string, channel: string) =>
  (await read<{ unread_count: number; mention_count: number; last_message_at: string | null; last_read_message_id: string | null }>(
    user,
    "select unread_count, mention_count, last_message_at::text, last_read_message_id from public.channel_sidebar where channel_id = $1",
    [channel],
  ))[0];
/** Who follows a thread, with how many of its replies (by others) each hasn't read. */
const followers = async (root: string) =>
  Object.fromEntries(
    (
      await db.query<{ user_id: string; unread: number }>(
        `select f.user_id, (select count(*)::int from public.channel_messages m where m.thread_parent_id = f.parent_id and m.deleted_at is null
            and m.author_id <> f.user_id and m.created_at > f.last_read_at) as unread
         from public.thread_follows f where f.parent_id = $1 and f.following`,
        [root],
      )
    ).rows.map((r) => [r.user_id, r.unread]),
  );
/** Someone out of the private channel for as long as `fn` runs. */
async function without(user: string, fn: () => Promise<void>) {
  await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, user]);
  try {
    await fn();
  } finally {
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, user]);
  }
}

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, email] of [
    [RACHEL, "rachel.lee@haleortiz.example"],
    [PRIYA, "priya.shah@haleortiz.example"],
    [DANIEL, "daniel.kim@haleortiz.example"],
    [DEV, "dev.patel@haleortiz.example"],
    [OLU, "olu.ade@brightline.example"],
  ]) await createUser(db, id!, email!);
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal'), ($1, $4, 'attorney')", [firm, PRIYA, DANIEL, DEV]);
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
  general = (await one<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [firm])).id;
  room = (await one<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'trial-team', $2) returning id", [firm, RACHEL])).id;
  await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4), ($1, $2, $5)", [room, firm, RACHEL, PRIYA, DANIEL]);
  dm = (await read<{ id: string }>(RACHEL, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, [PRIYA]]))[0]!.id;
  const client = (await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Falcon Aerospace', 'client', $2) returning id", [firm, RACHEL])).id;
  falcon = (
    await one<{ id: string }>(
      "insert into public.matters (workspace_id, client_id, name, access, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status) values ($1, $2, 'Falcon acquisition', 'walled', 'open', $3, $3, 'cleared', now(), 'signed') returning id",
      [firm, client, PRIYA],
    )
  ).id;
}, 60_000);

describe("replies", () => {
  it("join one thread, and its first message keeps their count, the latest time and the latest three people", async () => {
    const root = await post(RACHEL, general, "Who has the exhibit list?");
    expect(await threadOf(root.id)).toMatchObject({ reply_count: 0, last_reply_at: null, reply_authors: [] });
    const first = await reply(PRIYA, root.id, "I do.");
    expect(first).toMatchObject({ channel_id: general, thread_parent_id: root.id, also_in_channel: false });
    // A reply to a reply is in the same thread.
    const second = await reply(DANIEL, first.id, "Can I have it by 3?");
    expect(second.thread_parent_id).toBe(root.id);
    const third = await reply(RACHEL, root.id, "Yes please.");
    let thread = await threadOf(root.id);
    expect(thread).toMatchObject({ reply_count: 3, last_reply_at: third.created_at, reply_authors: [RACHEL, DANIEL, PRIYA] });
    const changed = thread.changed_at;
    const fourth = await reply(DEV, root.id, "Same here.");
    thread = await threadOf(root.id);
    expect(thread).toMatchObject({ reply_count: 4, reply_authors: [DEV, RACHEL, DANIEL] });
    // The first message moved the live cursor, so open conversations redraw the line under it.
    expect(new Date(thread.changed_at).getTime()).toBeGreaterThanOrEqual(new Date(changed).getTime());
    expect(thread.changed_at).not.toBe(changed);
    await run(DEV, "select public.message_delete($1)", [fourth.id]);
    expect(await threadOf(root.id)).toMatchObject({ reply_count: 3, last_reply_at: third.created_at, reply_authors: [RACHEL, DANIEL, PRIYA] });
    // An edit changes no count.
    await run(PRIYA, "select public.message_edit($1, $2::jsonb, 'I do, in the binder.')", [first.id, body("I do, in the binder.")]);
    expect((await threadOf(root.id)).reply_count).toBe(3);
  });

  it("outlive their first message, and can't be written to a deleted one that has none", async () => {
    const kept = await post(RACHEL, general, "Lunch on Friday?");
    const r = await reply(PRIYA, kept.id, "I'm in.");
    await run(RACHEL, "select public.message_delete($1)", [kept.id]);
    expect((await threadOf(kept.id)).reply_count).toBe(1);
    expect((await reply(DANIEL, r.id, "Me too.")).thread_parent_id).toBe(kept.id);
    const gone = await post(RACHEL, general, "Never mind");
    await run(RACHEL, "select public.message_delete($1)", [gone.id]);
    expect(await refusedReply(PRIYA, gone.id)).toBe("22023");
  });

  it("are refused where the message is closed to them, archived, or a line of the channel's own", async () => {
    const root = await post(RACHEL, room, "Strategy for Tuesday");
    expect(await refusedReply(DEV, root.id)).toBe("42501");
    expect(await refusedReply(OLU, root.id)).toBe("42501");
    await without(DANIEL, async () => expect(await refusedReply(DANIEL, root.id)).toBe("42501"));
    await run(RACHEL, "select public.channel_set_topic($1, 'Trial prep')", [room]);
    const line = await one<{ id: string }>("select id from public.channel_messages where channel_id = $1 and kind = 'topic'", [room]);
    expect(await refusedReply(RACHEL, line.id)).toBe("22023");
    await db.query("update public.channels set archived_at = now() where id = $1", [room]);
    expect(await asUser(PRIYA, (tx) => refusal(tx, () => tx.query(REPLY, [root.id, body("hi"), "hi", null, null, false])))).toMatchObject({
      code: "42501",
      message: "This channel is archived.",
    });
    await db.query("update public.channels set archived_at = null where id = $1", [room]);
    expect(await refusedAs(PRIYA, REPLY, [root.id, body(""), "", null, null, false])).toBe("22023");
    expect((await threadOf(root.id)).reply_count).toBe(0);
  });

  it("sent twice with one id are one reply, and carry files", async () => {
    const root = await post(RACHEL, room, "Send me the draft");
    const key = "00000000-0000-4000-9000-0000000e0c10";
    const a = await reply(PRIYA, root.id, "Here", { key });
    const b = await reply(PRIYA, root.id, "Here", { key });
    expect(b.id).toBe(a.id);
    expect((await threadOf(root.id)).reply_count).toBe(1);
    const file = (await read<{ id: string }>(PRIYA, "select id from public.message_file_start($1, 'draft.pdf', 'application/pdf', 10, null, null)", [room]))[0]!.id;
    const withFile = await reply(PRIYA, root.id, "", { files: [file] });
    expect(await read(DANIEL, "select message_id from public.message_files where id = $1", [file])).toEqual([{ message_id: withFile.id }]);
    expect(await read(DEV, "select 1 from public.message_files where id = $1", [file])).toEqual([]);
    // Someone else's upload, or one already sent, isn't theirs to attach.
    expect(await refusedAs(DANIEL, REPLY, [root.id, body(""), "", null, [file], false])).toBe("22023");
  });

  it("a message can't say it's also in the conversation without being a reply", async () => {
    const m = await post(RACHEL, general, "Plain");
    await expect(db.query("update public.channel_messages set also_in_channel = true where id = $1", [m.id])).rejects.toMatchObject({ code: "23514" });
  });
});

describe("a conversation and its threads", () => {
  it("a reply kept to its thread leaves the order, the unread count and the read marker alone", async () => {
    const root = await post(RACHEL, general, "Filing goes out at noon.");
    await run(PRIYA, "select public.channel_mark_read($1, $2)", [general, root.id]);
    const before = await sidebarOf(PRIYA, general);
    expect(before).toMatchObject({ unread_count: 0, last_message_at: root.created_at, last_read_message_id: root.id });
    const quiet = await reply(DANIEL, root.id, "Got it, everyone.", { mentions: ["channel"] });
    expect(await sidebarOf(PRIYA, general)).toEqual(before);
    expect((await sidebarOf(DANIEL, general))?.last_read_message_id).not.toBe(quiet.id);
    expect((await db.query("select 1 from public.message_mentions where message_id = $1", [quiet.id])).rows).toEqual([]);
    expect(await refusedAs(PRIYA, "select public.channel_mark_read($1, $2)", [general, quiet.id])).toBe("42501");

    const both = await reply(DANIEL, root.id, "Moved to 1 pm.", { also: true, mentions: ["channel"] });
    expect(await sidebarOf(PRIYA, general)).toMatchObject({ unread_count: 1, mention_count: 1, last_message_at: both.created_at });
    await run(PRIYA, "select public.channel_mark_read($1, $2)", [general, both.id]);
    expect(await sidebarOf(PRIYA, general)).toMatchObject({ unread_count: 0, last_read_message_id: both.id });
  });

  it("someone who joins starts at the newest message of the conversation, not of a thread", async () => {
    const root = await post(RACHEL, room, "Welcome packet");
    await reply(PRIYA, root.id, "Updated it.");
    await db.query("select private.channel_add_members($1, $2::uuid[])", [room, [DEV]]);
    expect(await one("select last_read_message_id from public.channel_members where channel_id = $1 and user_id = $2", [room, DEV])).toEqual({ last_read_message_id: root.id });
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, DEV]);
  });
});

describe("following a thread", () => {
  it("whoever starts it, writes in it or is mentioned in it does; nobody else", async () => {
    const root = await post(RACHEL, general, "Need a cite check by", [PRIYA]);
    expect(await followers(root.id)).toEqual({});
    await reply(DANIEL, root.id, "On it.");
    // Rachel started it and Priya was named in it; Daniel has read his own.
    expect(await followers(root.id)).toEqual({ [RACHEL]: 1, [PRIYA]: 1, [DANIEL]: 0 });
    await reply(DANIEL, root.id, "Can you take the last two?", { mentions: [DEV] });
    // Dev follows from the reply that named them on, not from the start.
    expect(await followers(root.id)).toEqual({ [RACHEL]: 2, [PRIYA]: 2, [DANIEL]: 0, [DEV]: 1 });
    expect(await read(PRIYA, "select user_id from public.thread_follows where parent_id = $1", [root.id])).toEqual([{ user_id: PRIYA }]);
    expect(await read(OLU, "select 1 from public.thread_follows")).toEqual([]);
  });

  it("in a direct message, everyone does", async () => {
    const root = await post(RACHEL, dm, "Can you cover the hearing?");
    await reply(RACHEL, root.id, "It's at 9.");
    expect(await followers(root.id)).toEqual({ [RACHEL]: 0, [PRIYA]: 1 });
  });

  it("someone an edit mentions follows from that reply on", async () => {
    const root = await post(RACHEL, general, "Who has the exhibits?");
    await reply(PRIYA, root.id, "Not me.");
    const answer = await reply(PRIYA, root.id, "Ask Daniel.");
    expect((await followers(root.id))[DANIEL]).toBeUndefined();
    await run(PRIYA, "select public.message_edit($1, $2::jsonb, $3)", [answer.id, body("Ask Daniel.", [DANIEL]), "Ask Daniel."]);
    expect((await followers(root.id))[DANIEL]).toBe(1);
  });

  it("stopping holds when they're mentioned again, and ends when they reply", async () => {
    const root = await post(RACHEL, general, "Snack order");
    await reply(PRIYA, root.id, "Pretzels");
    await run(PRIYA, "select public.thread_set_following($1, false)", [root.id]);
    await reply(DANIEL, root.id, "Salted?", { mentions: [PRIYA] });
    expect(await followers(root.id)).toEqual({ [RACHEL]: 2, [DANIEL]: 0 });
    await reply(PRIYA, root.id, "Yes");
    expect(await followers(root.id)).toEqual({ [RACHEL]: 3, [DANIEL]: 1, [PRIYA]: 0 });
    // Anyone who can read it may follow it, by any message in it, from now on.
    await run(DEV, "select public.thread_set_following($1, true)", [root.id]);
    expect((await followers(root.id))[DEV]).toBe(0);
    expect(await refusedAs(OLU, "select public.thread_set_following($1, true)", [root.id])).toBe("42501");
  });

  it("reading moves forward only, and marking unread goes back to the message", async () => {
    const root = await post(RACHEL, general, "Three things");
    const [a, b, c] = [await reply(PRIYA, root.id, "one"), await reply(PRIYA, root.id, "two"), await reply(PRIYA, root.id, "three")];
    const unread = async () => (await followers(root.id))[RACHEL];
    expect(await unread()).toBe(3);
    await run(RACHEL, "select public.thread_mark_read($1)", [b.id]);
    expect(await unread()).toBe(1);
    await run(RACHEL, "select public.thread_mark_read($1)", [a.id]);
    expect(await unread()).toBe(1);
    await run(RACHEL, "select public.thread_mark_read($1)", [c.id]);
    expect(await unread()).toBe(0);
    await run(RACHEL, "select public.message_mark_unread($1, true)", [b.id]);
    expect(await unread()).toBe(2);
    // Someone who didn't follow it does once they mark part of it unread.
    await run(DEV, "select public.message_mark_unread($1, true)", [c.id]);
    expect((await followers(root.id))[DEV]).toBe(1);
    expect(await refusedAs(OLU, "select public.message_mark_unread($1, true)", [c.id])).toBe("42501");
    expect(await refusedAs(OLU, "select public.thread_mark_read($1)", [c.id])).toBe("42501");
  });

  it("closes with the conversation", async () => {
    const root = await post(RACHEL, room, "Witness order");
    await reply(PRIYA, root.id, "Expert first.");
    await reply(DANIEL, root.id, "Agreed.");
    const mine = () => read(PRIYA, "select 1 from public.thread_follows where parent_id = $1", [root.id]);
    expect(await mine()).toHaveLength(1);
    await without(PRIYA, async () => {
      expect(await mine()).toHaveLength(0);
      expect(await read(PRIYA, "select 1 from public.channel_messages where thread_parent_id = $1", [root.id])).toEqual([]);
      expect(await refusedAs(PRIYA, "select public.thread_set_following($1, true)", [root.id])).toBe("42501");
    });
    expect(await mine()).toHaveLength(1);
  });
});

describe("marking a conversation unread", () => {
  it("puts the marker before the message, and before everything when it's the first", async () => {
    const quiet = (await read<{ id: string }>(RACHEL, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, [DANIEL]]))[0]!.id;
    const [a, b] = [await post(RACHEL, quiet, "First"), await post(RACHEL, quiet, "Second")];
    await run(DANIEL, "select public.channel_mark_read($1, $2)", [quiet, b.id]);
    expect((await sidebarOf(DANIEL, quiet))?.unread_count).toBe(0);
    await run(DANIEL, "select public.message_mark_unread($1, false)", [b.id]);
    expect(await sidebarOf(DANIEL, quiet)).toMatchObject({ unread_count: 1, last_read_message_id: a.id });
    await run(DANIEL, "select public.message_mark_unread($1, false)", [a.id]);
    expect(await sidebarOf(DANIEL, quiet)).toMatchObject({ unread_count: 2, last_read_message_id: null });
    expect(await refusedAs(DEV, "select public.message_mark_unread($1, false)", [a.id])).toBe("42501");
  });

  it("is refused in words to a reader who isn't in the channel: nothing there counts as unread", async () => {
    const said = await post(RACHEL, general, "For the whole firm");
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [general, DEV]);
    const { code, message } = await asUser(DEV, (tx) => refusal(tx, () => tx.query("select public.message_mark_unread($1, false)", [said.id])));
    expect([code, message]).toEqual(["22023", expect.stringContaining("Post in it to join.")]);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [general, firm, DEV]);
  });

  it("a reply shown in both places is marked where the reader is", async () => {
    const root = await post(RACHEL, general, "Room 4 or 5?");
    const both = await reply(PRIYA, root.id, "Room 5.", { also: true });
    await run(RACHEL, "select public.channel_mark_read($1, $2)", [general, both.id]);
    await run(RACHEL, "select public.thread_mark_read($1)", [both.id]);
    await run(RACHEL, "select public.message_mark_unread($1, false)", [both.id]);
    expect(await sidebarOf(RACHEL, general)).toMatchObject({ unread_count: 1, last_read_message_id: root.id });
    expect((await followers(root.id))[RACHEL]).toBe(0);
    await run(RACHEL, "select public.channel_mark_read($1, $2)", [general, both.id]);
    await run(RACHEL, "select public.message_mark_unread($1, true)", [both.id]);
    expect((await sidebarOf(RACHEL, general))?.unread_count).toBe(0);
    expect((await followers(root.id))[RACHEL]).toBe(1);
  });
});

describe("drafts in threads", () => {
  it("are kept apart from the conversation's, one for each thread", async () => {
    const [x, y] = [await post(RACHEL, room, "Topic X"), await post(RACHEL, room, "Topic Y")];
    const inX = await reply(DANIEL, x.id, "about X");
    const save = (text: string, thread?: string) =>
      thread
        ? run(PRIYA, "select public.message_save_draft($1, $2, '[]'::jsonb, $3)", [room, text, thread])
        : run(PRIYA, "select public.message_save_draft($1, $2, '[]'::jsonb)", [room, text]);
    const mine = () => read<{ text: string; thread_parent_id: string | null }>(PRIYA, "select text, thread_parent_id from public.message_drafts order by text");
    await save("a: the channel's");
    await save("b: on X", x.id);
    await save("c: on Y", y.id);
    await save("c: on Y, again", y.id);
    expect(await mine()).toEqual([
      { text: "a: the channel's", thread_parent_id: null },
      { text: "b: on X", thread_parent_id: x.id },
      { text: "c: on Y, again", thread_parent_id: y.id },
    ]);
    await save("", x.id);
    expect((await mine()).map((d) => d.text)).toEqual(["a: the channel's", "c: on Y, again"]);
    expect(await read(DANIEL, "select 1 from public.message_drafts")).toEqual([]);
    // Only under a thread's first message, in its own conversation.
    expect(await refusedAs(PRIYA, "select public.message_save_draft($1, 'x', '[]'::jsonb, $2)", [room, inX.id])).toBe("22023");
    expect(await refusedAs(PRIYA, "select public.message_save_draft($1, 'x', '[]'::jsonb, $2)", [general, x.id])).toBe("22023");
    await without(PRIYA, async () => expect(await mine()).toEqual([]));
    await save("", y.id);
    await save("");
    expect(await mine()).toEqual([]);
  });
});

describe("direct messages", () => {
  const open = async (user: string, people: string[]) => (await read<{ id: string }>(user, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, people]))[0]!.id;
  const shown = async (user: string, channel: string) => (await sidebarOf(user, channel)) !== undefined;

  it("open the same conversation from either side, however often", async () => {
    const id = await open(DEV, [PRIYA]);
    expect(await open(DEV, [PRIYA, DEV, PRIYA])).toBe(id);
    expect(await open(PRIYA, [DEV])).toBe(id);
    expect(await one("select kind::text from public.channels where id = $1", [id])).toEqual({ kind: "dm" });
    const three = await open(PRIYA, [DEV, DANIEL]);
    expect(three).not.toBe(id);
    expect(await open(DANIEL, [PRIYA, DEV])).toBe(three);
    expect(await one("select kind::text from public.channels where id = $1", [three])).toEqual({ kind: "group_dm" });
    expect(await open(DEV, [])).toBe(await open(DEV, [DEV]));
  });

  it("show to the other person once something is said, and never to anyone else", async () => {
    const id = await open(DANIEL, [DEV]);
    expect(await shown(DANIEL, id)).toBe(true);
    expect(await shown(DEV, id)).toBe(false);
    const m = await post(DANIEL, id, "Quick question");
    expect(await shown(DEV, id)).toBe(true);
    // Not even an owner of the firm.
    expect(await shown(RACHEL, id)).toBe(false);
    expect(await read(RACHEL, "select 1 from public.channels where id = $1", [id])).toEqual([]);
    expect(await read(RACHEL, "select 1 from public.channel_messages where id = $1", [m.id])).toEqual([]);
  });

  it("keep whom they were opened with when one of them leaves the firm, and never become a note", async () => {
    const people = async (user: string, id: string) => (await read<{ who: string[] }>(user, "select dm_members::text[] as who from public.channel_sidebar where channel_id = $1", [id]))[0]?.who;
    const [note, two, three] = [await open(DEV, []), await open(DEV, [DANIEL]), await open(DEV, [DANIEL, PRIYA])];
    for (const id of [note, two, three]) await post(DEV, id, "Hello");
    await db.query("begin");
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, DANIEL]);
    expect([await one<{ n: number }>("select count(*)::int as n from public.channel_members where channel_id = $1", [two])]).toEqual([{ n: 1 }]);
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [DEV]);
    const seen = (await db.query<{ id: string; who: string[] }>("select channel_id as id, dm_members::text[] as who from public.channel_sidebar where channel_id = any($1::uuid[])", [[note, two, three]])).rows;
    await db.query("rollback");
    expect(Object.fromEntries(seen.map((r) => [r.id, r.who]))).toEqual({ [note]: [], [two]: [DANIEL], [three]: [PRIYA, DANIEL].sort() });
    expect(await people(DEV, two)).toEqual([DANIEL]);
  });

  it("are for the firm's own people, up to nine of them", async () => {
    expect(await refusedAs(RACHEL, "select public.channel_open_dm($1, $2::uuid[])", [firm, [OLU]])).toBe("22023");
    expect(await refusedAs(OLU, "select public.channel_open_dm($1, $2::uuid[])", [firm, [RACHEL]])).toBe("42501");
    const many = Array.from({ length: 9 }, (_, i) => `00000000-0000-4000-8000-0000000e0d${String(i).padStart(2, "0")}`);
    for (const [i, id] of many.entries()) await createUser(db, id, `temp${i}@haleortiz.example`);
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) select $1, unnest($2::uuid[]), 'attorney'", [firm, many]);
    expect(await asUser(RACHEL, (tx) => refusal(tx, () => tx.query("select public.channel_open_dm($1, $2::uuid[])", [firm, many])))).toEqual({
      code: "22023",
      message: "A group message can have up to nine people, you included.",
    });
    const nine = await open(RACHEL, many.slice(1));
    // Someone who leaves the firm leaves it, and is back in it once they return.
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firm, many[8]]);
    const size = async () => (await one<{ n: number }>("select count(*)::int as n from public.channel_members where channel_id = $1", [nine])).n;
    expect(await size()).toBe(8);
    await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney')", [firm, many[8]]);
    expect(await open(RACHEL, many.slice(1))).toBe(nine);
    expect(await size()).toBe(9);
    await db.query("delete from public.workspace_members where workspace_id = $1 and user_id = any ($2::uuid[])", [firm, many]);
  });
});

describe("statuses", () => {
  const set = (user: string, emoji: string, text: string, until: string | null = null) => run(user, "select public.member_set_status($1, $2, $3, $4::timestamptz)", [firm, emoji, text, until]);
  const statusOf = (reader: string) => read(reader, "select emoji, text, clears_at is not null as clears, away from public.member_status where user_id = $1", [PRIYA]);

  it("are set and cleared by their person, and read by the firm", async () => {
    await set(PRIYA, "🏛️", "  In court  ", "2030-01-01T17:00:00Z");
    expect(await statusOf(DANIEL)).toEqual([{ emoji: "🏛️", text: "In court", clears: true, away: false }]);
    expect(await statusOf(OLU)).toEqual([]);
    await run(PRIYA, "select public.member_set_away($1, true)", [firm]);
    expect(await statusOf(DANIEL)).toEqual([{ emoji: "🏛️", text: "In court", clears: true, away: true }]);
    // Clearing the status leaves them away, and takes its time with it.
    await set(PRIYA, "", "", "2030-01-01T17:00:00Z");
    expect(await statusOf(DANIEL)).toEqual([{ emoji: null, text: null, clears: false, away: true }]);
    await run(PRIYA, "select public.member_set_away($1, false)", [firm]);
    expect(await statusOf(DANIEL)).toEqual([{ emoji: null, text: null, clears: false, away: false }]);
  });

  it("are short, one emoji, and only for someone in the firm", async () => {
    expect(await refusedAs(PRIYA, "select public.member_set_status($1, '📅', 'In a meeting', now() - interval '1 minute')", [firm])).toBe("22023");
    const SET = "select public.member_set_status($1, $2, $3, null)";
    expect(await refusedAs(PRIYA, SET, [firm, "", "x".repeat(101)])).toBe("22001");
    expect(await refusedAs(PRIYA, SET, [firm, "<b>", "hi"])).toBe("23514");
    expect(await refusedAs(OLU, SET, [firm, "🎉", "hi"])).toBe("42501");
    expect(await refusedAs(OLU, "select public.member_set_away($1, true)", [firm])).toBe("42501");
    expect(await refusedAs(PRIYA, "insert into public.member_status (workspace_id, user_id, text) values ($1, $2, 'not me')", [firm, DANIEL])).toBe("42501");
  });
});

describe("Later", () => {
  const save = (user: string, id: string, state: string | null) => run(user, "select public.message_save($1, $2)", [id, state]);
  const later = (user: string) => read<{ message_id: string; state: string; due: boolean | null }>(user, "select message_id, state, remind_at <= now() as due from public.saved_messages");

  it("keeps a message for one person, in the state they put it in, until they take it out", async () => {
    const m = await post(RACHEL, general, "New billing codes");
    await save(PRIYA, m.id, "in_progress");
    await save(PRIYA, m.id, "in_progress");
    expect(await later(PRIYA)).toEqual([{ message_id: m.id, state: "in_progress", due: null }]);
    expect(await later(RACHEL)).toEqual([]);
    await run(PRIYA, "select public.message_remind($1, now() + interval '1 hour')", [m.id]);
    expect(await later(PRIYA)).toEqual([{ message_id: m.id, state: "in_progress", due: false }]);
    // What's done isn't reminded about.
    await save(PRIYA, m.id, "completed");
    expect(await later(PRIYA)).toEqual([{ message_id: m.id, state: "completed", due: null }]);
    await save(PRIYA, m.id, "archived");
    expect((await later(PRIYA))[0]!.state).toBe("archived");
    expect(await refusedAs(PRIYA, "select public.message_save($1, 'someday')", [m.id])).toBe("22023");
    await save(PRIYA, m.id, null);
    expect(await later(PRIYA)).toEqual([]);
  });

  it("a reminder saves the message, puts a finished one back in progress, and comes off by itself", async () => {
    const m = await post(RACHEL, general, "Renewals are due");
    await save(PRIYA, m.id, "completed");
    await run(PRIYA, "select public.message_remind($1, now() + interval '20 minutes')", [m.id]);
    expect(await later(PRIYA)).toEqual([{ message_id: m.id, state: "in_progress", due: false }]);
    await run(PRIYA, "select public.message_remind($1, null)", [m.id]);
    expect(await later(PRIYA)).toEqual([{ message_id: m.id, state: "in_progress", due: null }]);
    expect(await refusedAs(PRIYA, "select public.message_remind($1, now() - interval '1 minute')", [m.id])).toBe("22023");
    expect(await refusedAs(PRIYA, "select public.message_remind($1, now() + interval '400 days')", [m.id])).toBe("22023");
    await save(PRIYA, m.id, null);
  });

  it("is refused for what they can't read, and empties with the conversation", async () => {
    const m = await post(RACHEL, room, "Settlement range");
    expect(await refusedAs(DEV, "select public.message_save($1, 'in_progress')", [m.id])).toBe("42501");
    expect(await refusedAs(OLU, "select public.message_remind($1, now() + interval '1 hour')", [m.id])).toBe("42501");
    await save(DANIEL, m.id, "in_progress");
    expect(await later(DANIEL)).toHaveLength(1);
    await without(DANIEL, async () => expect(await later(DANIEL)).toEqual([]));
    await save(DANIEL, m.id, null);
  });
});

describe("Activity", () => {
  it("remembers when each person last looked, for them alone", async () => {
    const seen = async (user: string) => (await read<{ at: string }>(user, "select activity_seen_at::text as at from public.message_prefs"))[0]?.at;
    await run(PRIYA, "select public.message_see_activity($1)", [firm]);
    const first = await seen(PRIYA);
    expect(first).toBeTruthy();
    await run(PRIYA, "select public.message_see_activity($1)", [firm]);
    expect(new Date((await seen(PRIYA))!).getTime()).toBeGreaterThanOrEqual(new Date(first!).getTime());
    expect(await seen(DANIEL)).toBeUndefined();
    expect(await refusedAs(OLU, "select public.message_see_activity($1)", [firm])).toBe("42501");
  });
});

describe("tasks from messages", () => {
  const LINK = "select public.message_link_task($1, $2, $3::timestamptz)";
  const SHARE = "select id, body_text, body::text as body, thread_parent_id from public.message_share_task($1, $2, gen_random_uuid())";
  const task = async (by: string, title: string, assignee: string, matter: string | null = null) =>
    (await read<{ id: string }>(by, "insert into public.tasks (workspace_id, title, assignee_id, matter_id) values ($1, $2, $3, $4) returning id", [firm, title, assignee, matter]))[0]!.id;
  const links = (reader: string, message: string) =>
    read<{ task_id: string; linked_by: string; v: string }>(reader, "select task_id, linked_by, message_version::text as v from public.message_tasks where message_id = $1", [message]);

  it("keep the version they were made from and who linked them, once", async () => {
    const m = await post(RACHEL, general, "Someone should call the clerk.");
    const t = await task(RACHEL, "Call the clerk", DANIEL);
    await run(RACHEL, LINK, [m.id, t, m.created_at]);
    await run(PRIYA, LINK, [m.id, t, m.created_at]);
    expect(await links(DANIEL, m.id)).toEqual([{ task_id: t, linked_by: RACHEL, v: m.created_at }]);
    expect(await links(OLU, m.id)).toEqual([]);
    // An edited message is read again first; what's linked then carries the new version.
    await run(RACHEL, "select public.message_edit($1, $2::jsonb, 'Someone should email the clerk.')", [m.id, body("Someone should email the clerk.")]);
    const u = await task(RACHEL, "Email the clerk", DANIEL);
    expect(await refusedAs(RACHEL, LINK, [m.id, u, m.created_at])).toBe("22023");
    const { v } = await one<{ v: string }>("select edited_at::text as v from public.channel_messages where id = $1", [m.id]);
    await run(RACHEL, LINK, [m.id, u, v]);
    expect((await links(RACHEL, m.id)).find((l) => l.task_id === u)!.v).toBe(v);
  });

  it("are never a direct message's, nor a deleted message's", async () => {
    const m = await post(RACHEL, dm, "Between us");
    const t = await task(RACHEL, "Something private", RACHEL);
    expect(await refusedAs(RACHEL, LINK, [m.id, t, m.created_at])).toBe("22023");
    const gone = await post(RACHEL, general, "Oops");
    await run(RACHEL, "select public.message_delete($1)", [gone.id]);
    expect(await refusedAs(RACHEL, LINK, [gone.id, t, gone.created_at])).toBe("42501");
    const closed = await post(RACHEL, room, "In the room");
    expect(await refusedAs(DEV, LINK, [closed.id, t, closed.created_at])).toBe("42501");
  });

  it("stay behind the matter's wall: linking, owning and seeing one", async () => {
    const m = await post(PRIYA, general, "The board wants an answer.");
    const walled = await task(PRIYA, "Falcon board memo", PRIYA, falcon);
    // Dev can't open it, so linking it says it isn't there.
    expect(await refusedAs(DEV, LINK, [m.id, walled, m.created_at])).toBe("42501");
    await run(PRIYA, LINK, [m.id, walled, m.created_at]);
    expect(await links(PRIYA, m.id)).toHaveLength(1);
    expect(await links(DEV, m.id)).toEqual([]);
    // An owner who couldn't open what they're given is refused.
    const given = await task(PRIYA, "Falcon data room", DEV, falcon);
    expect(await asUser(PRIYA, (tx) => refusal(tx, () => tx.query(LINK, [m.id, given, m.created_at])))).toEqual({
      code: "22023",
      message: "The owner can't open this task's client or matter. Pick someone who can.",
    });
    // Checking as other people leaves the caller themselves.
    expect(
      await asUser(PRIYA, async (tx) => {
        await tx.query("select private.task_hidden_from($1, $2::uuid[])", [walled, FIRM]);
        return (await tx.query<{ me: string }>("select auth.uid() as me")).rows[0]!.me;
      }),
    ).toBe(PRIYA);
    expect(await refusedAs(DEV, "select private.task_hidden_from($1, $2::uuid[])", [walled, FIRM])).toBe("42501");
  });

  it("telling the thread posts one reference, and is refused with a count when someone there couldn't open it", async () => {
    const m = await post(RACHEL, room, "Exhibit 12 needs a sponsor.");
    const open = await task(PRIYA, "Find a sponsor for exhibit 12", PRIYA);
    const walled = await task(PRIYA, "Falcon exhibit 12", PRIYA, falcon);
    expect(await refusedAs(PRIYA, SHARE, [m.id, open])).toBe("22023");
    await run(PRIYA, LINK, [m.id, open, m.created_at]);
    await run(PRIYA, LINK, [m.id, walled, m.created_at]);
    // Rachel and Daniel read the channel and are outside the wall; Dev doesn't read it, so isn't counted.
    expect(await asUser(PRIYA, (tx) => refusal(tx, () => tx.query(SHARE, [m.id, walled])))).toEqual({
      code: "22023",
      message: "2 people who read this channel can't open the task, so nothing was posted.",
    });
    expect((await threadOf(m.id)).reply_count).toBe(0);
    const told = (await read<{ id: string; body_text: string; body: string; thread_parent_id: string }>(PRIYA, SHARE, [m.id, open]))[0]!;
    expect(told).toMatchObject({ body_text: "Linked a task to this message.", thread_parent_id: m.id });
    expect(told.body).not.toContain("sponsor");
    expect(await links(DANIEL, told.id)).toMatchObject([{ task_id: open }]);
    expect((await read<{ id: string }>(RACHEL, SHARE, [m.id, open]))[0]!.id).toBe(told.id);
    expect((await threadOf(m.id)).reply_count).toBe(1);
  });
});
