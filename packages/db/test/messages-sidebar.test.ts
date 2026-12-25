import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 4: what a person sets for themselves (sections, mute, levels, preferences, pausing), marking
 * everything read, and what a merge of two clients does to their channels. Synthetic firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000f0e01";
const PRIYA = "00000000-0000-4000-8000-0000000f0e02";
const DEV = "00000000-0000-4000-8000-0000000f0e03";
const DANIEL = "00000000-0000-4000-8000-0000000f0e04";
const OLU = "00000000-0000-4000-8000-0000000f0e05";

let db: TestPg;
let firm: string;

const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    return fn(tx);
  });
const read = async <T>(user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => tx.query<T>(sql, params))).rows;
const all = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T>(sql: string, params: unknown[] = []) => (await all<T>(sql, params))[0]!;
const why = async (user: string, sql: string, params: unknown[] = []): Promise<string> => {
  try {
    await read(user, sql, params);
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error("The write went through");
};

const body = (text: string, mentions: string[] = []) =>
  JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }, ...mentions.map((id) => ({ type: "mention", attrs: { id, label: id } }))] }] });
const post = async (user: string, ch: string, text: string, mentions: string[] = []) =>
  (await read<{ id: string }>(user, "select id from public.message_post($1, $2::jsonb, $3, gen_random_uuid())", [ch, body(text, mentions), text]))[0]!.id;
const reply = async (user: string, parent: string, text: string) =>
  (await read<{ id: string }>(user, "select id from public.message_reply($1, $2::jsonb, $3, gen_random_uuid(), null, false)", [parent, body(text), text]))[0]!.id;
const channel = async (user: string, name: string, people: string[] = [], priv = false) =>
  (await read<{ id: string }>(user, "select public.channel_create($1, $2, null, $3, $4::uuid[]) as id", [firm, name, priv, people]))[0]!.id;
interface Side {
  unread_count: number;
  mention_count: number;
  muted: boolean;
  notify: string | null;
  section_id: string | null;
}
const side = async (user: string, ch: string) => (await read<Side>(user, "select unread_count, mention_count, muted, notify, section_id from public.channel_sidebar where channel_id = $1", [ch]))[0];
const mark = async (user: string, ch: string) => (await one<{ m: string | null }>("select last_read_message_id as m from public.channel_members where channel_id = $1 and user_id = $2", [ch, user]))?.m;
const readTo = (user: string, ch: string, msg: string) => read(user, "select public.channel_mark_read($1, $2)", [ch, msg]);
const section = async (user: string, name: string, id: string | null = null) => (await read<{ id: string }>(user, "select public.sidebar_save_section($1, $2, $3) as id", [firm, id, name]))[0]!.id;

beforeAll(async () => {
  db = await createTestDb();
  for (const [id, email, name] of [
    [RACHEL, "rachel.lee@haleortiz.example", "Rachel Lee"],
    [PRIYA, "priya.shah@haleortiz.example", "Priya Shah"],
    [DEV, "dev.patel@haleortiz.example", "Dev Patel"],
    [DANIEL, "daniel.kim@haleortiz.example", "Daniel Kim"],
    [OLU, "olu.ade@brightline.example", "Olu Ade"],
  ] as const) {
    await createUser(db, id, email);
    await db.query("update public.profiles set display_name = $2 where id = $1", [id, name]);
  }
  firm = (await one<{ id: string }>("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1) returning id", [RACHEL])).id;
  await db.query("insert into public.workspace_members (workspace_id, user_id, role, created_at) values ($1, $2, 'attorney', now() - interval '40 days'), ($1, $3, 'attorney', now()), ($1, $4, 'paralegal', now())", [firm, PRIYA, DEV, DANIEL]);
  await db.query("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [OLU]);
});

describe("sections", () => {
  it("are each person's own", async () => {
    const mine = await section(PRIYA, " Trial team ");
    const other = await section(PRIYA, "Admin");
    const ch = await channel(PRIYA, "exhibits", [DEV]);
    await read(PRIYA, "select public.sidebar_place($1, $2)", [ch, mine]);
    expect(await side(PRIYA, ch)).toMatchObject({ section_id: mine });
    expect(await side(DEV, ch)).toMatchObject({ section_id: null });
    expect(await read(DEV, "select * from public.sidebar_sections")).toEqual([]);
    expect(await read(DEV, "select * from public.channel_prefs")).toEqual([]);
    expect(await why(DEV, "select public.sidebar_place($1, $2)", [ch, mine])).toBe("That section isn't there anymore.");
    expect(await why(DEV, "select public.sidebar_save_section($1, $2, 'Mine now')", [firm, mine])).toBe("That section isn't there anymore.");
    await read(DEV, "select public.sidebar_delete_section($1)", [mine]);

    await section(PRIYA, "Trial", mine);
    await read(PRIYA, "select public.sidebar_order_sections($1, $2::uuid[])", [firm, [other]]);
    expect(await read(PRIYA, "select name from public.sidebar_sections order by position")).toEqual([{ name: "Admin" }, { name: "Trial" }]);
    // What was in a deleted section is where it began again.
    await read(PRIYA, "select public.sidebar_delete_section($1)", [mine]);
    expect(await side(PRIYA, ch)).toMatchObject({ section_id: null });
  });

  it("need a name that fits, and a firm they're in", async () => {
    expect(await why(PRIYA, "select public.sidebar_save_section($1, null, '  ')", [firm])).toBe("Give the section a name.");
    expect(await why(PRIYA, "select public.sidebar_save_section($1, null, $2)", [firm, "x".repeat(41)])).toContain("up to 40 characters");
    expect(await why(OLU, "select public.sidebar_save_section($1, null, 'x')", [firm])).toContain("not a member");
  });
});

describe("a conversation's settings", () => {
  it("quiet everyone's mentions in a muted one, and not your own name", async () => {
    const ch = await channel(DEV, "noisy", [PRIYA]);
    await read(PRIYA, "select public.channel_set_muted($1, true)", [ch]);
    await read(PRIYA, "select public.channel_set_notify($1, 'all')", [ch]);
    await post(DEV, ch, "Lunch is here", ["channel"]);
    expect(await side(PRIYA, ch)).toMatchObject({ unread_count: 1, mention_count: 0, muted: true, notify: "all" });
    await post(DEV, ch, "Your sandwich", [PRIYA]);
    expect(await side(PRIYA, ch)).toMatchObject({ unread_count: 2, mention_count: 1 });
    await read(PRIYA, "select public.channel_set_muted($1, false)", [ch]);
    expect(await side(PRIYA, ch)).toMatchObject({ mention_count: 2, muted: false });
    await expect(read(PRIYA, "select public.channel_set_notify($1, 'loud')", [ch])).rejects.toMatchObject({ code: "23514" });
  });

  it("go with the person when they leave, and need them in it", async () => {
    const ch = await channel(DEV, "softball", [PRIYA]);
    await read(PRIYA, "select public.channel_set_muted($1, true)", [ch]);
    await read(PRIYA, "select public.channel_leave($1)", [ch]);
    expect(await all("select 1 from public.channel_prefs where channel_id = $1", [ch])).toEqual([]);
    expect(await why(PRIYA, "select public.channel_set_muted($1, true)", [ch])).toBe("Join the channel first.");
    const secret = await channel(DEV, "secret", [], true);
    expect(await why(PRIYA, "select public.channel_set_notify($1, 'all')", [secret])).toBe("That conversation isn't open to you.");
  });
});

describe("preferences", () => {
  it("change one at a time, and don't count as having looked at Activity", async () => {
    await db.query("delete from public.message_prefs where user_id = $1", [PRIYA]);
    await read(PRIYA, "select public.message_set_prefs($1, $2::jsonb)", [firm, JSON.stringify({ previews: false, shut: ["channels"] })]);
    await read(PRIYA, "select public.message_set_prefs($1, $2::jsonb)", [firm, JSON.stringify({ reading: "left_off", sort: "recent", notify: "all" })]);
    expect(await read(PRIYA, "select notify, threads, previews, sort, unreads_only, shut, reading, announce, activity_seen_at < now() - interval '39 days' as unseen from public.message_prefs")).toEqual([
      { notify: "all", threads: true, previews: false, sort: "recent", unreads_only: false, shut: ["channels"], reading: "left_off", announce: true, unseen: true },
    ]);
    expect(await why(PRIYA, "select public.message_set_prefs($1, '{\"activity_seen_at\": \"2020-01-01\"}')", [firm])).toBe("unknown preference");
    expect(await why(OLU, "select public.message_set_prefs($1, '{}')", [firm])).toContain("not a member");
    expect(await read(DEV, "select 1 from public.message_prefs where user_id = $1", [PRIYA])).toEqual([]);
  });

  it("pause for a time, or by hours, where colleagues can see it", async () => {
    await read(PRIYA, "select public.member_set_hours($1, 'weekdays', '08:00', '18:00')", [firm]);
    await read(PRIYA, "select public.member_pause($1, now() + interval '1 hour')", [firm]);
    const shown = () => read(DEV, "select paused_until > now() as paused, awake_until, hours_days, hours_from::text, hours_to::text from public.member_status where user_id = $1", [PRIYA]);
    expect(await shown()).toEqual([{ paused: true, awake_until: null, hours_days: "weekdays", hours_from: "08:00:00", hours_to: "18:00:00" }]);
    // Here in hours that are quiet.
    await read(PRIYA, "select public.member_pause($1, null, now() + interval '3 hours')", [firm]);
    expect((await one<{ awake: boolean }>("select awake_until > now() as awake from public.member_status where user_id = $1", [PRIYA])).awake).toBe(true);
    await read(PRIYA, "select public.member_set_hours($1, null, null, null)", [firm]);
    expect(await shown()).toEqual([{ paused: null, awake_until: null, hours_days: null, hours_from: null, hours_to: null }]);
    expect(await why(PRIYA, "select public.member_pause($1, now() - interval '1 minute')", [firm])).toContain("Pick a time");
    expect(await why(PRIYA, "select public.member_set_hours($1, 'every', '08:00', null)", [firm])).toContain("Choose when");
  });
});

describe("marking everything read", () => {
  it("takes in channels, direct messages and threads, and can be taken back", async () => {
    const ch = await channel(DEV, "filings", [DANIEL]);
    const root = await post(DANIEL, ch, "A question");
    await post(DEV, ch, "Something else");
    const [dm] = await read<{ id: string }>(DEV, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, [DANIEL]]);
    await post(DEV, dm!.id, "Hello");
    await reply(DEV, root, "An answer");
    const threads = async () => (await read(DANIEL, "select 1 from public.thread_follows f join public.channel_messages p on p.id = f.parent_id where p.last_reply_at > f.last_read_at")).length;
    const unread = async () => [(await side(DANIEL, ch))!.unread_count, (await side(DANIEL, dm!.id))!.unread_count, await threads()];
    const before = await unread();
    expect(before).toEqual([1, 1, 1]);
    const [{ marks }] = (await read<{ marks: unknown }>(DANIEL, "select public.message_mark_all_read($1) as marks", [firm])) as [{ marks: unknown }];
    expect(await unread()).toEqual([0, 0, 0]);
    // Someone else can't use them, or move anyone's place but their own.
    await read(PRIYA, "select public.message_restore_read($1::jsonb)", [JSON.stringify(marks)]);
    expect(await unread()).toEqual([0, 0, 0]);
    await read(DANIEL, "select public.message_restore_read($1::jsonb)", [JSON.stringify(marks)]);
    expect(await unread()).toEqual(before);
    expect(await why(OLU, "select public.message_mark_all_read($1)", [firm])).toContain("not a member");
  });
});

describe("two clients merged", () => {
  let n = 0;
  const client = async (name: string, access: "open" | "walled" | null = null) => {
    const { id } = await one<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by, responsible_id) values ($1, 'organization', $2, 'client', $3, $3) returning id", [firm, `${name} ${++n}`, RACHEL]);
    if (access)
      await db.query(
        "insert into public.matters (workspace_id, client_id, name, access, status, lead_id, created_by, conflicts_status, conflicts_checked_at, engagement_status) values ($1, $2, $3, $4, 'open', $5, $5, 'cleared', now(), 'signed')",
        [firm, id, `${name} ${n} matter`, access, RACHEL],
      );
    return { id, name: `${name} ${n}`, channel: (await one<{ id: string }>("select id from public.channels where client_id = $1", [id])).id };
  };
  const merge = async (keep: string, gone: string) => {
    const [r] = await read<{ a: { merged: boolean } }>(RACHEL, "select public.merge_records('client', $1, $2, '{}') as a", [keep, gone]);
    expect(r!.a.merged).toBe(true);
  };
  const said = async (user: string, ch: string) =>
    (await read<{ body_text: string }>(user, "select body_text from public.channel_messages where channel_id = $1 and thread_parent_id is null order by created_at, id", [ch])).map((m) => m.body_text);

  it("have one channel, with what was said in both in order, and everything on it", async () => {
    const [keep, gone] = [await client("Ridge LLC"), await client("Ridge Holdings")];
    await post(RACHEL, keep.channel, "one");
    const root = await post(DEV, gone.channel, "two", [PRIYA]);
    await reply(RACHEL, root, "a reply");
    await post(RACHEL, keep.channel, "three");
    await read(PRIYA, "select public.message_react($1, '👍', true)", [root]);
    await read(PRIYA, "select public.message_pin($1, true)", [root]);
    await read(PRIYA, "select public.message_save($1, 'in_progress')", [root]);
    await read(DEV, "select public.message_schedule($1, $2::jsonb, 'later', now() + interval '1 day')", [gone.channel, body("later")]);
    await read(DEV, "select public.message_save_draft($1, 'gone draft', '[]'::jsonb)", [gone.channel]);
    await read(DEV, "select public.message_save_draft($1, 'kept draft', '[]'::jsonb)", [keep.channel]);
    await read(PRIYA, "select public.message_save_draft($1, 'only there', '[]'::jsonb)", [gone.channel]);
    const [file] = await read<{ id: string }>(DEV, "select id from public.message_file_start($1, 'a.pdf', 'application/pdf', 10, null, null)", [gone.channel]);
    await read(DEV, "select public.message_post_files($1, $2::jsonb, '', gen_random_uuid(), $3::uuid[])", [gone.channel, body(""), [file!.id]]);
    const touched = async () => (await one<{ at: string }>("select changed_at::text as at from public.channel_messages where id = $1", [root])).at;
    const before = await touched();

    await merge(keep.id, gone.id);

    const line = `merged ${gone.name} into this client. What was said in #${gone.name.toLowerCase().replaceAll(" ", "-")} is here now.`;
    expect(await said(PRIYA, keep.channel)).toEqual(["one", "two", "three", "", line]);
    expect(await all("select author_id, kind from public.channel_messages where body_text = $1", [line])).toEqual([{ author_id: RACHEL, kind: "merged" }]);
    // The message is where it was in everything but its channel, and open screens aren't told it changed.
    expect(await touched()).toBe(before);
    expect(await read(PRIYA, "select reply_count from public.channel_messages where id = $1", [root])).toEqual([{ reply_count: 1 }]);
    expect((await read<{ text: string }>(DEV, "select text from public.message_drafts where channel_id = $1", [keep.channel]))[0]!.text).toBe("kept draft\n\ngone draft");
    expect(await read(PRIYA, "select text from public.message_drafts where channel_id = $1", [keep.channel])).toEqual([{ text: "only there" }]);
    // A link to the old channel leads to the new one, and so does a message on its way there.
    expect(await read(DEV, "select channel_id from public.channel_redirects where from_id = $1", [gone.channel])).toEqual([{ channel_id: keep.channel }]);
    await post(DEV, gone.channel, "sent late");
    expect((await said(DEV, keep.channel)).at(-1)).toBe("sent late");
    expect(await all("select 1 from public.channels where id = $1", [gone.channel])).toEqual([]);

    // Every table that names a channel went along: a new one has to be added to the merge (private.merge_client_channels).
    const naming = (await all<{ t: string }>("select conrelid::regclass::text as t from pg_constraint where confrelid = 'public.channels'::regclass and contype = 'f' order by 1")).map((r) => r.t);
    const left = ["channel_members", "channel_typing", "channel_redirects"]; // Rebuilt by the merge, or gone with the channel.
    const { source } = await one<{ source: string }>("select prosrc as source from pg_proc where proname = 'merge_client_channels'");
    expect(naming.filter((t) => !left.includes(t) && !source.includes(`update public.${t} x set channel_id = kept.id`))).toEqual([]);
    for (const t of ["message_mentions", "message_reactions", "message_pins", "message_files", "thread_follows", "saved_messages", "scheduled_messages"])
      expect((await all(`select 1 from public.${t} where channel_id = $1`, [keep.channel])).length, t).toBeGreaterThan(0);
  });

  it("leave nobody with something unread that counts as read", async () => {
    const [keep, gone] = [await client("North LLC"), await client("North Co")];
    await read(DEV, "select public.channel_join($1)", [gone.channel]);
    for (const who of [PRIYA, DANIEL]) for (const c of [keep, gone]) await read(who, "select public.channel_join($1)", [c.channel]);
    const g1 = await post(RACHEL, gone.channel, "g1");
    const k1 = await post(RACHEL, keep.channel, "k1");
    await post(RACHEL, gone.channel, "g2");
    const k2 = await post(RACHEL, keep.channel, "k2");
    const g3 = await post(RACHEL, gone.channel, "g3");
    // Priya has something unread in both; Daniel is up to date in the kept one; Dev is in the merged one alone.
    await readTo(PRIYA, keep.channel, k1);
    await readTo(PRIYA, gone.channel, g1);
    await readTo(DANIEL, keep.channel, k2);
    await readTo(DANIEL, gone.channel, g1);
    await readTo(DEV, gone.channel, g3);
    const quiet = await section(DEV, "Quiet");
    await read(DEV, "select public.sidebar_place($1, $2)", [gone.channel, quiet]);

    await merge(keep.id, gone.id);

    expect([await mark(PRIYA, keep.channel), await mark(DANIEL, keep.channel)]).toEqual([g1, g1]);
    expect((await side(PRIYA, keep.channel))!.unread_count).toBe(4);
    // Up to date in both, so up to date; and what they'd set for the old one is on the new.
    expect(await side(DEV, keep.channel)).toMatchObject({ unread_count: 0, section_id: quiet });
    expect((await side(RACHEL, keep.channel))!.unread_count).toBe(0);
  });

  it("follow one merge after another", async () => {
    const [a, b, c] = [await client("East A"), await client("East B"), await client("East C")];
    await post(DEV, a.channel, "from a");
    await merge(b.id, a.id);
    await merge(c.id, b.id);
    await post(DEV, a.channel, "still finds it");
    expect((await said(DEV, c.channel)).filter((t) => !t.startsWith("merged"))).toEqual(["from a", "still finds it"]);
    // The first line stays as it was written, among what moved.
    expect((await said(DEV, c.channel)).filter((t) => t.startsWith("merged"))).toHaveLength(2);
  });

  it("have a channel each again when the merged one is restored", async () => {
    const [keep, gone] = [await client("West LLC"), await client("West Co")];
    await post(DEV, gone.channel, "before");
    await merge(keep.id, gone.id);
    await db.query("update public.clients set deleted_at = null where id = $1", [gone.id]);
    const again = await one<{ id: string; archived_at: string | null }>("select id, archived_at from public.channels where client_id = $1", [gone.id]);
    expect(again.archived_at).toBeNull();
    expect(await said(DEV, again.id)).toEqual([]);
    expect((await said(DEV, keep.channel))[0]).toBe("before");
  });

  it("keep apart when someone can open one and not the other, and open nothing to them", async () => {
    const [keep, gone] = [await client("South LLC", "open"), await client("South Co", "walled")];
    const walled = await post(RACHEL, gone.channel, "Behind the wall");
    expect(await read(DEV, "select 1 from public.channel_messages where id = $1", [walled])).toEqual([]);
    await merge(keep.id, gone.id);
    expect(await said(DEV, keep.channel)).toEqual([]);
    expect(await read(DEV, "select 1 from public.channel_messages where id = $1", [walled])).toEqual([]);
    expect(await said(RACHEL, gone.channel)).toEqual(["Behind the wall", "archived this channel"]);
    expect(await one("select kind, client_id, archived_at is not null as archived from public.channels where id = $1", [gone.channel])).toEqual({ kind: "private", client_id: null, archived: true });
  });
});
