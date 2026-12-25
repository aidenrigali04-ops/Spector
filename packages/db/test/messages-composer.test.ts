import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 2: reactions, pins, the topic, drafts, scheduled sends and files. Every read goes through
 * private.can_read_channel, so removal hides each of them at once. Synthetic firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e0b01";
const PRIYA = "00000000-0000-4000-8000-0000000e0b02";
const DANIEL = "00000000-0000-4000-8000-0000000e0b03";
const OLU = "00000000-0000-4000-8000-0000000e0b04";

let db: TestPg;
let firm: string;
let general: string;
let room: string;
let dm: string;

const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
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
const post = (user: string, channel: string, text: string) =>
  asUser(user, async (tx) => (await tx.query<{ id: string }>("select id from public.message_post($1, $2::jsonb, $3, gen_random_uuid())", [channel, body(text), text])).rows[0]!.id);
const count = async (user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => tx.query(sql, params))).rows.length;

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
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
  general = (await db.query<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [firm])).rows[0]!.id;
  room = (await db.query<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'trial-team', $2) returning id", [firm, RACHEL])).rows[0]!.id;
  await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4)", [room, firm, RACHEL, PRIYA]);
  dm = (await db.query<{ id: string }>("insert into public.channels (workspace_id, kind, dm_key, created_by) values ($1, 'dm', $2, $3) returning id", [firm, [RACHEL, PRIYA].sort().join(","), RACHEL])).rows[0]!.id;
  await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4)", [dm, firm, RACHEL, PRIYA]);
}, 60_000);

describe("reactions", () => {
  it("adds once per person and emoji, removes, moves the live cursor, and refuses non-emoji", async () => {
    const id = await post(RACHEL, general, "Filed.");
    const before = (await db.query<{ changed_at: string }>("select changed_at from public.channel_messages where id = $1", [id])).rows[0]!.changed_at;
    await asUser(PRIYA, async (tx) => {
      await tx.query("select public.message_react($1, '👍', true)", [id]);
      await tx.query("select public.message_react($1, '👍', true)", [id]);
      await tx.query("select public.message_react($1, '🎉', true)", [id]);
    });
    await asUser(DANIEL, (tx) => tx.query("select public.message_react($1, '👍', true)", [id]));
    expect(await count(RACHEL, "select 1 from public.message_reactions where message_id = $1", [id])).toBe(3);
    const after = (await db.query<{ changed_at: string }>("select changed_at from public.channel_messages where id = $1", [id])).rows[0]!.changed_at;
    expect(new Date(after).getTime()).toBeGreaterThan(new Date(before).getTime());
    await asUser(PRIYA, (tx) => tx.query("select public.message_react($1, '🎉', false)", [id]));
    expect(await count(RACHEL, "select 1 from public.message_reactions where message_id = $1", [id])).toBe(2);
    await asUser(PRIYA, async (tx) => {
      expect(await refused(tx, () => tx.query("select public.message_react($1, '<b>', true)", [id]))).toBe("23514");
      expect(await refused(tx, () => tx.query("select public.message_react($1, 'thumbsup', true)", [id]))).toBe("23514");
    });
    await asUser(OLU, async (tx) => expect(await refused(tx, () => tx.query("select public.message_react($1, '👍', true)", [id]))).toBe("42501"));
  });

  it("in a private channel, reach its members only, and stop reaching someone removed", async () => {
    const id = await post(RACHEL, room, "Strategy call at 4.");
    await asUser(PRIYA, (tx) => tx.query("select public.message_react($1, '👀', true)", [id]));
    expect(await count(DANIEL, "select 1 from public.message_reactions where message_id = $1", [id])).toBe(0);
    await asUser(DANIEL, async (tx) => expect(await refused(tx, () => tx.query("select public.message_react($1, '👀', true)", [id]))).toBe("42501"));
    expect(await count(PRIYA, "select 1 from public.message_reactions where message_id = $1", [id])).toBe(1);
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, PRIYA]);
    expect(await count(PRIYA, "select 1 from public.message_reactions where message_id = $1", [id])).toBe(0);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, PRIYA]);
  });

  it("refuses a deleted message", async () => {
    const id = await post(RACHEL, general, "oops");
    await asUser(RACHEL, (tx) => tx.query("select public.message_delete($1)", [id]));
    await asUser(PRIYA, async (tx) => expect(await refused(tx, () => tx.query("select public.message_react($1, '👍', true)", [id]))).toBe("22023"));
  });
});

describe("pins", () => {
  it("pin and unpin, readable by the conversation only, and a delete drops the pin", async () => {
    const id = await post(RACHEL, room, "Exhibit list v3");
    await asUser(PRIYA, (tx) => tx.query("select public.message_pin($1, true)", [id]));
    expect(await count(RACHEL, "select 1 from public.message_pins where channel_id = $1", [room])).toBe(1);
    expect(await count(DANIEL, "select 1 from public.message_pins where channel_id = $1", [room])).toBe(0);
    await asUser(DANIEL, async (tx) => expect(await refused(tx, () => tx.query("select public.message_pin($1, true)", [id]))).toBe("42501"));
    await asUser(RACHEL, (tx) => tx.query("select public.message_delete($1)", [id]));
    expect(await count(RACHEL, "select 1 from public.message_pins where message_id = $1", [id])).toBe(0);
    const kept = await post(RACHEL, room, "Keep this");
    await asUser(RACHEL, (tx) => tx.query("select public.message_pin($1, true)", [kept]));
    await asUser(RACHEL, (tx) => tx.query("select public.message_pin($1, false)", [kept]));
    expect(await count(RACHEL, "select 1 from public.message_pins where message_id = $1", [kept])).toBe(0);
  });
});

describe("the topic", () => {
  it("is set with a line in the channel, cleared, capped, and refused in a direct message", async () => {
    await asUser(PRIYA, (tx) => tx.query("select public.channel_set_topic($1, '  Trial prep for Bellhaven  ')", [room]));
    expect((await db.query("select topic from public.channels where id = $1", [room])).rows[0]).toEqual({ topic: "Trial prep for Bellhaven" });
    const line = (await db.query<{ body_text: string }>("select body_text from public.channel_messages where channel_id = $1 and kind = 'topic' order by created_at desc limit 1", [room])).rows[0]!;
    expect(line.body_text).toContain("set the topic: Trial prep for Bellhaven");
    await asUser(PRIYA, async (tx) => {
      expect(await refused(tx, () => tx.query("select public.channel_set_topic($1, $2)", [room, "x".repeat(251)]))).toBe("22001");
      expect(await refused(tx, () => tx.query("select public.channel_set_topic($1, 'hi')", [dm]))).toBe("22023");
    });
    await asUser(DANIEL, async (tx) => expect(await refused(tx, () => tx.query("select public.channel_set_topic($1, 'mine')", [room]))).toBe("42501"));
    await asUser(PRIYA, (tx) => tx.query("select public.channel_set_topic($1, '')", [room]));
    expect((await db.query("select topic from public.channels where id = $1", [room])).rows[0]).toEqual({ topic: null });
  });
});

describe("drafts", () => {
  it("are their writer's alone, deleted by saving empty, and hidden once the conversation closes to them", async () => {
    await asUser(PRIYA, (tx) => tx.query("select public.message_save_draft($1, 'half a thought', '[]'::jsonb)", [room]));
    await asUser(PRIYA, (tx) => tx.query("select public.message_save_draft($1, 'the whole thought', $2::jsonb)", [room, JSON.stringify([{ id: RACHEL, label: "Rachel" }])]));
    expect((await asUser(PRIYA, (tx) => tx.query("select text from public.message_drafts"))).rows).toEqual([{ text: "the whole thought" }]);
    expect(await count(RACHEL, "select 1 from public.message_drafts")).toBe(0);
    await asUser(DANIEL, async (tx) => expect(await refused(tx, () => tx.query("select public.message_save_draft($1, 'peek', '[]'::jsonb)", [room]))).toBe("42501"));
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, PRIYA]);
    expect(await count(PRIYA, "select 1 from public.message_drafts")).toBe(0);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, PRIYA]);
    await asUser(PRIYA, (tx) => tx.query("select public.message_save_draft($1, '', '[]'::jsonb)", [room]));
    expect((await db.query("select 1 from public.message_drafts where user_id = $1", [PRIYA])).rows).toHaveLength(0);
  });
});

describe("scheduled sends", () => {
  it("go out as their author when due, once, and are their author's alone to see or cancel", async () => {
    const s = await asUser(PRIYA, async (tx) =>
      (await tx.query<{ id: string }>("select id from public.message_schedule($1, $2::jsonb, 'Morning, all', now() + interval '1 hour')", [general, body("Morning, all")])).rows[0]!.id,
    );
    expect(await count(RACHEL, "select 1 from public.scheduled_messages")).toBe(0);
    expect(await asUser(PRIYA, async (tx) => (await tx.query<{ n: number }>("select public.message_send_due() as n")).rows[0]!.n)).toBe(0);
    await db.query("update public.scheduled_messages set send_at = now() - interval '1 second' where id = $1", [s]);
    expect(await asUser(PRIYA, async (tx) => (await tx.query<{ n: number }>("select public.message_send_due() as n")).rows[0]!.n)).toBe(1);
    expect(await asUser(PRIYA, async (tx) => (await tx.query<{ n: number }>("select public.message_send_due() as n")).rows[0]!.n)).toBe(0);
    const sent = (await db.query<{ author_id: string; body_text: string }>("select m.author_id, m.body_text from public.scheduled_messages s join public.channel_messages m on m.id = s.sent_message_id where s.id = $1", [s])).rows;
    expect(sent).toEqual([{ author_id: PRIYA, body_text: "Morning, all" }]);
    await asUser(RACHEL, async (tx) => expect(await refused(tx, () => tx.query("select public.message_unschedule($1)", [s]))).toBe("22023"));
  });

  it("refuse a time too soon, and keep the refusal when the conversation closed to the author meanwhile", async () => {
    await asUser(PRIYA, async (tx) =>
      expect(await refused(tx, () => tx.query("select public.message_schedule($1, $2::jsonb, 'now', now())", [room, body("now")]))).toBe("22023"),
    );
    const s = await asUser(PRIYA, async (tx) =>
      (await tx.query<{ id: string }>("select id from public.message_schedule($1, $2::jsonb, 'later', now() + interval '1 hour')", [room, body("later")])).rows[0]!.id,
    );
    await db.query("update public.scheduled_messages set send_at = now() - interval '1 second' where id = $1", [s]);
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, PRIYA]);
    // The server's sweep sends it as Priya, who can't post there anymore.
    expect((await db.query<{ n: number }>("select public.message_send_all_due() as n")).rows[0]!.n).toBe(1);
    const row = (await db.query<{ sent_at: string | null; failure: string | null }>("select sent_at, failure from public.scheduled_messages where id = $1", [s])).rows[0]!;
    expect(row.sent_at).toBeNull();
    expect(row.failure).toMatch(/isn't open to you/);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, PRIYA]);
    await asUser(RACHEL, async (tx) => expect(await refused(tx, () => tx.query("select public.message_send_all_due()"))).toBe("42501"));
  });

  it("stay due when the database is only busy, and say little when something unexpected stops them", async () => {
    const s = await asUser(PRIYA, async (tx) =>
      (await tx.query<{ id: string }>("select id from public.message_schedule($1, $2::jsonb, 'at nine', now() + interval '1 hour')", [general, body("at nine")])).rows[0]!.id,
    );
    await db.query("update public.scheduled_messages set send_at = now() - interval '1 second' where id = $1", [s]);
    const state = async () => (await db.query<{ sent: boolean; failure: string | null }>("select sent_at is not null as sent, failure from public.scheduled_messages where id = $1", [s])).rows[0]!;
    const sweep = async () => (await db.query<{ n: number }>("select public.message_send_all_due() as n")).rows[0]!.n;
    const stopWith = (code: string) =>
      db.exec(`create or replace function public.test_stop() returns trigger language plpgsql as $$ begin raise exception 'internal words' using errcode = '${code}'; end $$;
        create or replace trigger test_stop before insert on public.channel_messages for each row execute function public.test_stop()`);
    try {
      for (const passing of ["40P01", "40001", "55P03", "53300"]) {
        await stopWith(passing);
        expect(await sweep()).toBe(0);
        expect(await state()).toEqual({ sent: false, failure: null });
      }
      await stopWith("XX000");
      await sweep();
      expect(await state()).toEqual({ sent: false, failure: "Something went wrong." });
    } finally {
      await db.exec("drop trigger if exists test_stop on public.channel_messages; drop function if exists public.test_stop()");
    }
    await db.query("update public.scheduled_messages set failure = null where id = $1", [s]);
    expect(await sweep()).toBe(1);
    expect(await state()).toEqual({ sent: true, failure: null });
  });

  it("set for the same minute go out in the order they were written", async () => {
    const texts = ["first, the background", "second, the ask", "third, the deadline"];
    const ids: string[] = [];
    for (const t of texts) {
      ids.push(
        await asUser(PRIYA, async (tx) =>
          (await tx.query<{ id: string }>("select id from public.message_schedule($1, $2::jsonb, $3, now() + interval '1 hour')", [general, body(t), t])).rows[0]!.id,
        ),
      );
    }
    // Rewriting the first last puts it after the others on disk.
    for (const id of [ids[1], ids[2], ids[0]]) await db.query("update public.scheduled_messages set send_at = date_trunc('minute', now()) - interval '1 minute' where id = $1", [id]);
    await db.query("select public.message_send_all_due()");
    const sent = await db.query<{ body_text: string }>(
      "select m.body_text from public.scheduled_messages s join public.channel_messages m on m.id = s.sent_message_id where s.id = any ($1::uuid[]) order by m.created_at, m.id",
      [ids],
    );
    expect(sent.rows.map((r) => r.body_text)).toEqual(texts);
  });

  it("leave a colleague's message unread when it came before they went", async () => {
    const unread = async () =>
      (await asUser(PRIYA, (tx) => tx.query<{ unread_count: number }>("select unread_count::int from public.channel_sidebar where channel_id = $1", [general]))).rows[0]!.unread_count;
    const due = async (text: string) => {
      const id = await asUser(PRIYA, async (tx) =>
        (await tx.query<{ id: string }>("select id from public.message_schedule($1, $2::jsonb, $3, now() + interval '1 hour')", [general, body(text), text])).rows[0]!.id,
      );
      await db.query("update public.scheduled_messages set send_at = now() - interval '1 second' where id = $1", [id]);
      expect((await db.query<{ n: number }>("select public.message_send_all_due() as n")).rows[0]!.n).toBe(1);
    };
    const newest = await post(DANIEL, general, "read before");
    await asUser(PRIYA, (tx) => tx.query("select public.channel_mark_read($1, $2)", [general, newest]));
    expect(await unread()).toBe(0);
    await post(DANIEL, general, "Can you confirm the date?");
    expect(await unread()).toBe(1);
    await due("on its way at nine");
    expect(await unread()).toBe(1);
    // With nothing unread, their own message is read like any they send.
    await asUser(PRIYA, async (tx) => tx.query("select public.channel_mark_read($1, (select id from public.channel_messages where channel_id = $1 order by created_at desc, id desc limit 1))", [general]));
    await due("and at ten");
    const read = await db.query<{ body_text: string }>(
      "select m.body_text from public.channel_members cm join public.channel_messages m on m.id = cm.last_read_message_id where cm.channel_id = $1 and cm.user_id = $2",
      [general, PRIYA],
    );
    expect(read.rows[0]!.body_text).toBe("and at ten");
  });

  it("can be canceled before they go", async () => {
    const s = await asUser(PRIYA, async (tx) =>
      (await tx.query<{ id: string }>("select id from public.message_schedule($1, $2::jsonb, 'maybe', now() + interval '1 hour')", [general, body("maybe")])).rows[0]!.id,
    );
    await asUser(PRIYA, (tx) => tx.query("select public.message_unschedule($1)", [s]));
    await db.query("update public.scheduled_messages set send_at = now() - interval '1 second' where id = $1", [s]);
    expect(await asUser(PRIYA, async (tx) => (await tx.query<{ n: number }>("select public.message_send_due() as n")).rows[0]!.n)).toBe(0);
  });
});

describe("files", () => {
  it("are the uploader's until posted, then the conversation's; another person's upload can't be attached", async () => {
    const f = await asUser(PRIYA, async (tx) =>
      (await tx.query<{ id: string; storage_path: string }>("select id, storage_path from public.message_file_start($1, 'exhibit-a.pdf', 'application/pdf', 2048, null, null)", [room])).rows[0]!,
    );
    expect(f.storage_path).toBe(`${firm}/${room}/${f.id}`);
    expect(await count(RACHEL, "select 1 from public.message_files where id = $1", [f.id])).toBe(0);
    await asUser(RACHEL, async (tx) =>
      expect(await refused(tx, () => tx.query("select public.message_post_files($1, $2::jsonb, '', gen_random_uuid(), $3::uuid[])", [room, JSON.stringify({ type: "doc", content: [] }), [f.id]]))).toBe("22023"),
    );
    const msg = await asUser(PRIYA, async (tx) =>
      (await tx.query<{ id: string }>("select id from public.message_post_files($1, $2::jsonb, '', gen_random_uuid(), $3::uuid[])", [room, JSON.stringify({ type: "doc", content: [] }), [f.id]])).rows[0]!.id,
    );
    expect((await asUser(RACHEL, (tx) => tx.query("select message_id from public.message_files where id = $1", [f.id]))).rows).toEqual([{ message_id: msg }]);
    expect(await count(DANIEL, "select 1 from public.message_files where id = $1", [f.id])).toBe(0);
    expect(await count(OLU, "select 1 from public.message_files")).toBe(0);
    await asUser(PRIYA, async (tx) =>
      expect(await refused(tx, () => tx.query("select public.message_post_files($1, $2::jsonb, '', gen_random_uuid(), $3::uuid[])", [room, JSON.stringify({ type: "doc", content: [] }), [f.id]]))).toBe("22023"),
    );
  });

  it("leave the screen with a deleted message, and stay on record", async () => {
    const empty = JSON.stringify({ type: "doc", content: [] });
    const f = await asUser(PRIYA, async (tx) =>
      (await tx.query<{ id: string }>("select id from public.message_file_start($1, 'draft.pdf', 'application/pdf', 10, null, null)", [room])).rows[0]!.id,
    );
    const msg = await asUser(PRIYA, async (tx) =>
      (await tx.query<{ id: string }>("select id from public.message_post_files($1, $2::jsonb, '', gen_random_uuid(), $3::uuid[])", [room, empty, [f]])).rows[0]!.id,
    );
    expect(await count(RACHEL, "select 1 from public.message_files where id = $1", [f])).toBe(1);
    await asUser(PRIYA, (tx) => tx.query("select public.message_delete($1)", [msg]));
    expect(await count(RACHEL, "select 1 from public.message_files where id = $1", [f])).toBe(0);
    expect(await count(PRIYA, "select 1 from public.message_files where id = $1", [f])).toBe(0);
    expect((await db.query("select 1 from public.message_files where id = $1", [f])).rows).toHaveLength(1);
  });

  it("never sent, are taken back by their uploader alone, with those left behind a week ago", async () => {
    const start = (user: string, name: string) =>
      asUser(user, async (tx) => (await tx.query<{ id: string; storage_path: string }>("select id, storage_path from public.message_file_start($1, $2, 'application/pdf', 10, null, null)", [room, name])).rows[0]!);
    const discard = (user: string, ids: string[]) =>
      asUser(user, async (tx) => (await tx.query<{ path: string }>("select path from public.message_files_discard($1::uuid[]) as path", [ids])).rows.map((r) => r.path).sort());
    const [wrong, sent, old, recent, rachels] = [await start(PRIYA, "wrong.pdf"), await start(PRIYA, "sent.pdf"), await start(PRIYA, "old.pdf"), await start(PRIYA, "recent.pdf"), await start(RACHEL, "hers.pdf")];
    await asUser(PRIYA, (tx) => tx.query("select public.message_post_files($1, $2::jsonb, '', gen_random_uuid(), $3::uuid[])", [room, JSON.stringify({ type: "doc", content: [] }), [sent.id]]));
    await db.query("update public.message_files set created_at = now() - interval '8 days' where id = any ($1::uuid[])", [[old.id, rachels.id]]);
    expect(await discard(RACHEL, [wrong.id])).toEqual([rachels.storage_path]);
    expect(await discard(PRIYA, [wrong.id, sent.id])).toEqual([wrong.storage_path, old.storage_path].sort());
    const left = await db.query<{ id: string }>("select id from public.message_files where id = any ($1::uuid[])", [[wrong.id, sent.id, old.id, recent.id, rachels.id]]);
    expect(left.rows.map((r) => r.id).sort()).toEqual([sent.id, recent.id].sort());
    expect(await discard(PRIYA, [])).toEqual([]);
  });

  it("refuse more than 50 MB and a conversation the uploader can't post in", async () => {
    await asUser(PRIYA, async (tx) =>
      expect(await refused(tx, () => tx.query("select public.message_file_start($1, 'big.zip', 'application/zip', 52428801, null, null)", [general]))).toBe("22001"),
    );
    await asUser(DANIEL, async (tx) =>
      expect(await refused(tx, () => tx.query("select public.message_file_start($1, 'a.png', 'image/png', 10, 1, 1)", [room]))).toBe("42501"),
    );
  });
});
