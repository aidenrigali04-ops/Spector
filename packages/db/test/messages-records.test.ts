import { randomUUID } from "node:crypto";
import { parseSearch, searchQuery } from "@spector/core/messages";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, type TestPg, type TestTx } from "./harness";

/*
 * M3 Messages, slice 7: the records a message's chips name. A chip holds no name, so what it's found by is what the
 * record is called now, for whoever may open it. What goes through many conversations asks once for each whether it's
 * the caller's. And the firm's log says who deleted a message. Synthetic firm.
 */
const RACHEL = "00000000-0000-4000-8000-0000000e1001";
const PRIYA = "00000000-0000-4000-8000-0000000e1002";
const DANIEL = "00000000-0000-4000-8000-0000000e1003";

let db: TestPg;
let firm: string;
let general: string;
/** Rachel and Priya's. */
let room: string;
let dm: string;
/** Open to the firm. */
let hale: string;
let haleMatter: string;
/** Walled: Priya leads it, and nobody else is on it. */
let falcon: string;
let falconMatter: string;
/** The conversation of the walled matter. */
let inFalcon: string;
let lease: string;
let hearing: string;

const asUser = <T>(user: string, fn: (tx: TestTx) => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    return fn(tx);
  });
const read = async <T>(user: string, sql: string, params: unknown[] = []) => (await asUser(user, (tx) => tx.query<T>(sql, params))).rows;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
const id = async (sql: string, params: unknown[]) => (await one<{ id: string }>(`${sql} returning id`, params)).id;

/** Words, [kind, id] for a chip, and ["@", id] for a mention. */
type Said = string | [kind: string, id: string];
const node = (s: Said) => (typeof s === "string" ? { type: "text", text: s } : s[0] === "@" ? { type: "mention", attrs: { id: s[1], label: "Them" } } : { type: "record", attrs: { kind: s[0], id: s[1] } });
const body = (said: Said[]) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: said.map(node) }] });
const plain = (said: Said[]) => said.map((s) => (typeof s === "string" ? s : `[${s[0]}]`)).join("");
const post = async (user: string, channel: string, ...said: Said[]) =>
  (await read<{ id: string }>(user, "select id from public.message_post($1, $2::jsonb, $3, gen_random_uuid())", [channel, body(said), plain(said)]))[0]!.id;
const edit = (user: string, message: string, ...said: Said[]) => read(user, "select public.message_edit($1, $2::jsonb, $3)", [message, body(said), plain(said)]);
/** The messages a search finds, the best match first. */
const found = async (user: string, words: string) =>
  (
    await read<{ message_id: string; total: number }>(
      user,
      "select message_id, total from public.message_search($1, false, $2, null, null, null, null, null, null, null, null, null, false, 50, 0)",
      [firm, searchQuery(parseSearch(words))],
    )
  ).map((r) => r.message_id);

beforeAll(async () => {
  db = await createTestDb();
  for (const [user, email] of [
    [RACHEL, "rachel.lee@haleortiz.example"],
    [PRIYA, "priya.shah@haleortiz.example"],
    [DANIEL, "daniel.kim@haleortiz.example"],
  ]) await createUser(db, user!, email!);
  firm = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Hale & Ortiz LLP', $1)", [RACHEL]);
  await db.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney'), ($1, $3, 'paralegal')", [firm, PRIYA, DANIEL]);
  general = (await one<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [firm])).id;
  room = await id("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'trial-team', $2)", [firm, RACHEL]);
  await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3), ($1, $2, $4)", [room, firm, RACHEL, PRIYA]);
  dm = (await read<{ id: string }>(RACHEL, "select public.channel_open_dm($1, $2::uuid[]) as id", [firm, [PRIYA]]))[0]!.id;
  const client = "insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3)";
  const matter = "insert into public.matters (workspace_id, client_id, name, lead_id, access, created_by) values ($1, $2, $3, $4, 'team', $4)";
  hale = await id(client, [firm, "Hale Properties", RACHEL]);
  haleMatter = await id(matter, [firm, hale, "Hale v. Ortiz", RACHEL]);
  await db.query("update public.matters set access = 'open' where id = $1", [haleMatter]);
  falcon = await id(client, [firm, "Falcon Aerospace", PRIYA]);
  falconMatter = await id(matter, [firm, falcon, "Falcon merger", PRIYA]);
  await db.query("update public.matters set access = 'walled' where id = $1", [falconMatter]);
  inFalcon = (await one<{ id: string }>("select id from public.channels where matter_id = $1", [falconMatter])).id;
  lease = await id("insert into public.documents (workspace_id, title, matter_id, client_id, owner_id, created_by) values ($1, 'Lease abstract', $2, $3, $4, $4)", [firm, haleMatter, hale, RACHEL]);
  hearing = await id(
    "insert into public.events (workspace_id, title, starts_at, ends_at, time_zone, organizer_id, created_by) values ($1, 'Suppression hearing', now(), now() + interval '1 hour', 'America/New_York', $2, $2)",
    [firm, RACHEL],
  );
}, 60_000);

describe("a message that names a record", () => {
  it("is found by what the record is called, alone or with words of its own", async () => {
    const m = await post(RACHEL, general, "Exhibits for ", ["matter", haleMatter], " are in ", ["document", lease]);
    const e = await post(RACHEL, general, ["event", hearing], " with ", ["client", hale]);
    expect(await found(DANIEL, "ortiz")).toEqual([m]);
    expect(await found(DANIEL, "exhibits ortiz abstract")).toEqual([m]);
    expect(await found(DANIEL, "suppression")).toEqual([e]);
    expect(await found(DANIEL, '"hale properties"')).toEqual([e]);
    expect(new Set(await found(DANIEL, "hale"))).toEqual(new Set([m, e]));
    // Every word is still required, and one that's left out leaves it out.
    expect(await found(DANIEL, "ortiz walrus")).toEqual([]);
    expect(await found(DANIEL, "exhibits -abstract")).toEqual([]);
    expect(await found(DANIEL, "hale -exhibits")).toEqual([e]);
  });

  it("is found by that name only by whoever may open the record, and says nothing of it to anyone else", async () => {
    const m = await post(PRIYA, general, "Kestrel notes on ", ["matter", falconMatter], " for ", ["client", falcon]);
    expect(await found(PRIYA, "falcon kestrel")).toEqual([m]);
    // Rachel owns the firm: a wall holds for her too.
    for (const who of [RACHEL, DANIEL]) {
      expect(await found(who, "falcon")).toEqual([]);
      expect(await found(who, "falcon kestrel")).toEqual([]);
      // Leaving the name out hides nothing, which would tell them it's there.
      expect(await found(who, "kestrel -falcon")).toEqual([m]);
    }
    expect(await found(PRIYA, "kestrel -falcon")).toEqual([]);
  });

  it("is found by the name the record has now", async () => {
    const m = await post(RACHEL, general, "Pelican: ", ["matter", haleMatter]);
    await db.query("update public.matters set name = 'Hale v. Coastline' where id = $1", [haleMatter]);
    expect(await found(DANIEL, "pelican coastline")).toEqual([m]);
    expect(await found(DANIEL, "pelican ortiz")).toEqual([]);
    await db.query("update public.matters set deleted_at = now() where id = $1", [haleMatter]);
    expect(await found(DANIEL, "pelican coastline")).toEqual([]);
    await db.query("update public.matters set deleted_at = null, name = 'Hale v. Ortiz' where id = $1", [haleMatter]);
    expect(await found(DANIEL, "pelican ortiz")).toEqual([m]);
  });

  it("is found by the client one it named was merged into, by whoever may open that one", async () => {
    const client = (name: string) => id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3)", [firm, name, RACHEL]);
    const merge = (kept: string, gone: string) => read(RACHEL, "select public.merge_records('client', $1, $2)", [kept, gone]);
    const [first, second, last] = [await client("Harbor Freight"), await client("Tidewater"), await client("Saltmarsh")];
    const m = await post(RACHEL, general, "Gannet: ", ["client", first]);
    await merge(second, first);
    expect([await found(DANIEL, "gannet tidewater"), await found(DANIEL, "gannet harbor")]).toEqual([[m], []]);
    await merge(last, second);
    expect([await found(DANIEL, "gannet saltmarsh"), await found(DANIEL, "gannet tidewater")]).toEqual([[m], []]);
    const sale = await id("insert into public.matters (workspace_id, client_id, name, lead_id, access, created_by) values ($1, $2, 'Marsh sale', $3, 'walled', $3)", [firm, last, RACHEL]);
    expect([await found(RACHEL, "saltmarsh"), await found(DANIEL, "saltmarsh"), await found(DANIEL, "gannet -saltmarsh")]).toEqual([[m], [], [m]]);
    // Restored, it's itself again: its things stay where they went.
    await db.query("update public.matters set deleted_at = now() where id = $1", [sale]);
    await read(RACHEL, "update public.clients set deleted_at = null, deleted_by = null where id = $1", [first]);
    expect([await found(RACHEL, "gannet harbor"), await found(RACHEL, "gannet saltmarsh")]).toEqual([[m], []]);
  });

  it("isn't by one it named before it was edited, or once it's deleted", async () => {
    const m = await post(RACHEL, general, "Puffin: ", ["matter", haleMatter]);
    await edit(RACHEL, m, "Puffin: ", ["event", hearing]);
    expect(await found(DANIEL, "puffin ortiz")).toEqual([]);
    expect(await found(DANIEL, "puffin suppression")).toEqual([m]);
    await edit(RACHEL, m, "Puffin alone");
    expect(await found(DANIEL, "puffin suppression")).toEqual([]);
    await edit(RACHEL, m, "Puffin: ", ["event", hearing]);
    await read(RACHEL, "select public.message_delete($1)", [m]);
    expect((await db.query("select 1 from public.message_records where message_id = $1", [m])).rows).toEqual([]);
  });

  it("in a conversation someone can't open isn't found, and nobody reads which messages name what", async () => {
    const m = await post(RACHEL, room, "Osprey: ", ["matter", haleMatter]);
    expect(await found(PRIYA, "osprey ortiz")).toEqual([m]);
    expect(await found(DANIEL, "osprey ortiz")).toEqual([]);
    await expect(read(DANIEL, "select 1 from public.message_records")).rejects.toThrow(/permission denied/);
  });

  it("holds only what a chip can be, whatever a body has in it", async () => {
    const m = await post(RACHEL, general, "Odd: ", ["wall", haleMatter], ["matter", "not-an-id"], ["matter", haleMatter], ["matter", haleMatter]);
    expect((await db.query("select kind, record_id from public.message_records where message_id = $1", [m])).rows).toEqual([{ kind: "matter", record_id: haleMatter }]);
  });
});

describe("a search's words", () => {
  it("are the same for plain English as they'd be beside an accent", async () => {
    const texts = [Array.from({ length: 127 }, (_, i) => String.fromCharCode(i + 1)).join(""), "O'Brien v. Hale: 12.5% (NET-30) https://a.example/b?c=d_e", ""];
    for (const text of texts) {
      const [r] = await read<{ plain: string; long: string }>(RACHEL, "select private.search_words($1) as plain, private.search_words($1 || 'É') as long", [text]);
      expect(r!.long).toBe(`${r!.plain}e`);
    }
    expect(await read(RACHEL, "select private.search_words('“Café” O’Brien—NET-30') as words, private.search_words(null) as nothing")).toEqual([{ words: " cafe  obrien net 30", nothing: null }]);
  });
});

describe("the channels a search's words name", () => {
  const called = async (who: string, words: string, ws = firm) =>
    (await read<{ name: string }>(who, "select c.name from private.channels_called($1, $2) s (id) join public.channels c on c.id = s.id order by 1", [ws, searchQuery(parseSearch(words))])).map((r) => r.name);

  it("are found by name, topic, matter and client, by whoever may open them", async () => {
    await db.query("update public.channels set topic = 'Exhibit lists' where id = $1", [room]);
    const [ofHale] = await read<{ name: string }>(RACHEL, "select name from public.channels where client_id = $1", [hale]);
    const [ofMatter] = await read<{ name: string }>(RACHEL, "select name from public.channels where matter_id = $1", [haleMatter]);
    expect(await called(DANIEL, "ortiz")).toEqual([ofMatter!.name]);
    expect(await called(DANIEL, "properties")).toEqual([ofHale!.name, ofMatter!.name].toSorted());
    expect([await called(PRIYA, "exhibit"), await called(PRIYA, "trial-team"), await called(DANIEL, "trial-team")]).toEqual([["trial-team"], ["trial-team"], []]);
    expect((await called(PRIYA, "aerospace")).length).toBeGreaterThan(0);
    // A wall holds for the firm's owner too, and another firm's names are nobody's here.
    for (const who of [RACHEL, DANIEL]) expect([await called(who, "falcon"), await called(who, "aerospace")]).toEqual([[], []]);
    expect(await called(RACHEL, "ortiz", randomUUID())).toEqual([]);
  });

  it("say a client's name only to those who may open the client", async () => {
    for (const who of [RACHEL, PRIYA, DANIEL])
      expect(
        (
          await db.transaction(async (tx) => {
            await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [who]);
            return tx.query("select c.name from public.channels c join public.matters mt on mt.id = c.matter_id where private.can_read_channel(c.id) and not private.can_read_client(mt.client_id)");
          })
        ).rows,
      ).toEqual([]);
  });
});

describe("a conversation marked unread from a message of one's own", () => {
  const unread = async (who: string, channel: string) =>
    (await read<{ n: number }>(who, "select unread_count as n from public.channel_sidebar where channel_id = $1", [channel]))[0]!.n;
  const mark = (who: string, message: string, inThread = false) => read(who, "select public.message_mark_unread($1, $2)", [message, inThread]);
  const readTo = (who: string, message: string, channel: string) => read(who, "select public.channel_mark_read($1, $2)", [channel, message]);

  it("counts as unread until it's read past there, and what someone else says next is what's counted then", async () => {
    await post(RACHEL, room, "Before it");
    const own = await post(PRIYA, room, "Call the clerk about the hearing");
    expect(await unread(PRIYA, room)).toBe(0);
    await mark(PRIYA, own);
    expect([await unread(PRIYA, room), await unread(RACHEL, room)]).toEqual([1, 1]);
    await post(RACHEL, room, "I did");
    const last = await post(RACHEL, room, "They'll write");
    expect(await unread(PRIYA, room)).toBe(2);
    await readTo(PRIYA, last, room);
    expect(await unread(PRIYA, room)).toBe(0);
    // It isn't marked again by what's written next.
    await post(PRIYA, room, "Thank you");
    expect(await unread(PRIYA, room)).toBe(0);
  });

  it("goes with everything marked as read, and is back when that's taken back", async () => {
    const own = await post(PRIYA, dm, "A note for later");
    await mark(PRIYA, own);
    const [{ was }] = (await read<{ was: unknown }>(PRIYA, "select public.message_mark_all_read($1, clock_timestamp()) as was", [firm])) as [{ was: unknown }];
    expect(await unread(PRIYA, dm)).toBe(0);
    await read(PRIYA, "select public.message_restore_read($1::jsonb)", [JSON.stringify(was)]);
    expect(await unread(PRIYA, dm)).toBe(1);
    await read(PRIYA, "select public.message_delete($1)", [own]);
    expect(await unread(PRIYA, dm)).toBe(0);
  });

  it("is theirs to know, and holds for a thread too", async () => {
    const root = await post(RACHEL, room, "Who has the exhibits?");
    const answer = (await read<{ id: string }>(PRIYA, "select id from public.message_reply($1, $2::jsonb, 'I do', gen_random_uuid(), '{}', false)", [root, body(["I do"])]))[0]!.id;
    const threads = async (who: string) => (await read<{ threads: number }>(who, "select threads from private.message_badges($1)", [firm]))[0]!.threads;
    const [priya, rachel] = [await threads(PRIYA), await threads(RACHEL)];
    await mark(PRIYA, answer, true);
    expect([await threads(PRIYA), await threads(RACHEL)]).toEqual([priya + 1, rachel]);
    await read(PRIYA, "select public.thread_mark_read($1)", [answer]);
    expect(await threads(PRIYA)).toBe(priya);
    expect(await read(RACHEL, "select 1 from public.channel_prefs where user_id = $1", [PRIYA])).toEqual([]);
  });
});

describe("what's read once for each conversation", () => {
  const open = async (who: string, among: (string | null)[] | null) =>
    (await read<{ id: string }>(who, "select o.id from private.open_channels($1::uuid[]) o (id)", [among])).map((r) => r.id).toSorted();
  const activity = async (who: string, ws = firm) =>
    (await read<{ kind: string; id: string; unread: boolean }>(who, "select kind, id, unread from private.activity_found($1, false, 50)", [ws])).map((a) => [a.kind, a.id, a.unread]);
  const numbers = async (who: string, ws = firm) => (await read<{ threads: number; activity: number; more: boolean; due: number }>(who, "select * from private.message_badges($1)", [ws]))[0];

  it("leaves out those that aren't the caller's", async () => {
    const all = [general, general, room, dm, inFalcon, null, randomUUID()];
    expect(await open(RACHEL, all)).toEqual([general, room, dm].toSorted());
    expect(await open(PRIYA, all)).toEqual([general, room, dm, inFalcon].toSorted());
    expect(await open(DANIEL, all)).toEqual([general]);
    expect([await open(DANIEL, []), await open(DANIEL, null)]).toEqual([[], []]);
  });

  it("Activity and its numbers let go of a conversation as it closes to someone, and have it again when it opens", async () => {
    await read(PRIYA, "select public.message_see_activity($1)", [firm]);
    const before = await activity(PRIYA);
    // Posting reads the conversation, so what's new to her comes after it.
    const mine = await post(PRIYA, room, "Here it is");
    const called = await post(RACHEL, room, ["@", PRIYA], " look at this");
    await read(RACHEL, "select public.message_react($1, '👍', true)", [mine]);
    const reply = (await read<{ id: string }>(RACHEL, "select id from public.message_reply($1, $2::jsonb, 'Thanks', gen_random_uuid(), '{}', false)", [mine, body(["Thanks"])]))[0]!.id;
    await db.query("insert into public.saved_messages (user_id, message_id, workspace_id, channel_id, state, remind_at) values ($1, $2, $3, $4, 'in_progress', now())", [PRIYA, called, firm, room]);
    const here = [["mention", called, true], ["reaction", mine, true], ["thread", reply, true], ["reminder", called, true]];
    const news = async () => (await activity(PRIYA)).filter((a) => !before.some((b) => b[1] === a[1])).toSorted();
    expect(await news()).toEqual(here.toSorted());
    expect(await numbers(PRIYA)).toEqual({ threads: 1, activity: 2, more: true, due: 1 });

    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, PRIYA]);
    expect(await activity(PRIYA)).toEqual(before);
    expect(await numbers(PRIYA)).toEqual({ threads: 0, activity: 0, more: false, due: 0 });
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, PRIYA]);
    expect((await news()).map((a) => a[1]).toSorted()).toEqual([called, called, mine, reply].toSorted());
  });

  it("what someone has read has a mark that changes with it, and with nothing of anyone else's", async () => {
    const mark = async (who: string) => (await read<{ mark: string }>(who, "select private.my_reads_mark($1) as mark", [firm]))[0]!.mark;
    /** The mark after something, which is another one or the same. */
    let last = await mark(PRIYA);
    const then = async (what: string, changes: boolean, act: () => Promise<unknown>) => {
      await act();
      const now = await mark(PRIYA);
      expect(now !== last, what).toBe(changes);
      last = now;
    };
    let first = "";
    let second = "";
    let answer = "";
    await then("someone else posts", false, async () => {
      first = await post(RACHEL, room, "The lease is signed");
      second = await post(RACHEL, room, "And filed");
    });
    await then("someone else reads", false, () => read(RACHEL, "select public.channel_mark_read($1, $2)", [room, second]));
    await then("reads one", true, () => read(PRIYA, "select public.channel_mark_read($1, $2)", [room, first]));
    await then("reads it again", false, () => read(PRIYA, "select public.channel_mark_read($1, $2)", [room, first]));
    await then("marks it unread", true, () => read(PRIYA, "select public.message_mark_unread($1, false)", [first]));
    let places: unknown;
    await then("marks everything read", true, async () => (places = (await read<{ was: unknown }>(PRIYA, "select public.message_mark_all_read($1, clock_timestamp()) as was", [firm]))[0]!.was));
    await then("takes that back", true, () => read(PRIYA, "select public.message_restore_read($1::jsonb)", [JSON.stringify(places)]));
    await then("posts", true, async () => (answer = await post(PRIYA, room, "Thank you")));
    await then("is replied to", true, () => read(RACHEL, "select public.message_reply($1, $2::jsonb, 'Any time', gen_random_uuid(), '{}', false)", [answer, body(["Any time"])]));
    await then("reads the thread", true, async () => {
      const [reply] = await read<{ id: string }>(PRIYA, "select id from public.channel_messages where thread_parent_id = $1", [answer]);
      await read(PRIYA, "select public.thread_mark_read($1)", [reply!.id]);
    });
    await then("looks at Activity", true, () => read(PRIYA, "select public.message_see_activity($1)", [firm]));
    // A reply of theirs that's in the channel too, and the last they'd read there: only what's marked is new.
    const also = (await read<{ id: string }>(PRIYA, "select id from public.message_reply($1, $2::jsonb, 'Here as well', gen_random_uuid(), '{}', true)", [answer, body(["Here as well"])]))[0]!.id;
    await read(PRIYA, "select public.message_mark_unread($1, false)", [also]);
    await db.query("update public.channel_prefs set unread_from = null where user_id = $1", [PRIYA]);
    last = await mark(PRIYA);
    await then("marks it unread from a message of theirs", true, () => read(PRIYA, "select public.message_mark_unread($1, false)", [also]));
    await then("nothing", false, async () => undefined);
  });

  it("nor with what's said to them in a conversation that's closed to them", async () => {
    const mark = async () => (await read<{ mark: string }>(PRIYA, "select private.my_reads_mark($1) as mark", [firm]))[0]!.mark;
    const [mine, theirs] = [await post(PRIYA, room, "Who has the file?"), await post(RACHEL, room, "Something else")];
    await db.query("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, PRIYA]);
    const before = await mark();
    const follows = async () => (await one<{ n: number }>("select count(*)::int as n from public.thread_follows where user_id = $1 and channel_id = $2 and parent_id = any ($3::uuid[])", [PRIYA, room, [mine, theirs]])).n;
    for (const [root, said] of [[mine, ["Not Priya"]], [theirs, [["@", PRIYA], " can't read this"]]] as [string, Said[]][])
      await read(RACHEL, "select public.message_reply($1, $2::jsonb, $3, gen_random_uuid(), '{}', false)", [root, body(said), plain(said)]);
    expect(await follows()).toBe(2);
    expect(await mark()).toBe(before);
    await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) values ($1, $2, $3)", [room, firm, PRIYA]);
    expect(await mark()).not.toBe(before);
  });

  it("says nothing of a firm to someone who isn't in it", async () => {
    const stranger = "00000000-0000-4000-8000-0000000e1004";
    await createUser(db, stranger, "olu.ade@brightline.example");
    const theirs = await id("insert into public.workspaces (kind, name, created_by) values ('org', 'Brightline Legal', $1)", [stranger]);
    expect([await activity(stranger), await numbers(stranger)]).toEqual([[], { threads: 0, activity: 0, more: false, due: 0 }]);
    expect([await activity(RACHEL, theirs), await open(stranger, [general, room, dm])]).toEqual([[], []]);
  });
});

it("a firm with a thousand matters and a long history gets its answers quickly: search, the sidebar and Activity", async () => {
  await db.query(
    `with m as (
       insert into public.matters (workspace_id, client_id, name, lead_id, access, created_by)
       select $1, $2, case when i % 100 = 0 then 'Gannet ' else 'Matter ' end || i, $3, 'open', $3 from generate_series(1, 1000) i returning id
     )
     insert into public.channel_messages (workspace_id, channel_id, author_id, body, body_text, created_at)
     select $1, $4, $3, jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'content',
              jsonb_build_array(jsonb_build_object('type', 'record', 'attrs', jsonb_build_object('kind', 'matter', 'id', m.id)))))),
            '[matter] and the rest of what was said that day', now() - make_interval(mins => n)
     from m, generate_series(1, 10) n`,
    [firm, hale, RACHEL, general],
  );
  await db.exec("analyze public.channel_messages; analyze public.message_records; analyze public.matters");
  // Daniel has read none of it, and is in all their channels.
  await db.query("insert into public.channel_members (channel_id, workspace_id, user_id) select c.id, $1, $2 from public.channels c where c.workspace_id = $1 and c.kind = 'matter' on conflict do nothing", [firm, DANIEL]);
  const quick = async <T>(of: () => Promise<T>): Promise<T> => {
    await of();
    const t = performance.now();
    const answer = await of();
    expect(performance.now() - t).toBeLessThan(1_500);
    return answer;
  };
  expect(await quick(() => found(DANIEL, "gannet"))).toHaveLength(50);
  const [side] = await quick(() => read<{ places: number; unread: number }>(DANIEL, "select count(*)::int as places, max(unread_count) as unread from public.channel_sidebar"));
  expect(side!.places).toBeGreaterThan(1_000);
  expect(side!.unread).toBeGreaterThan(10_000);
  expect(await quick(() => read(RACHEL, "select * from private.message_badges($1)", [firm]))).toHaveLength(1);
}, 240_000);

describe("whether someone may open a record", () => {
  it("is what row-level security says of its table", async () => {
    const tables = { client: "clients", matter: "matters", document: "documents", event: "events" };
    const mine = await id(
      "insert into public.events (workspace_id, title, starts_at, ends_at, time_zone, organizer_id, created_by, visibility) values ($1, 'Dentist', now(), now() + interval '1 hour', 'America/New_York', $2, $2, 'private')",
      [firm, PRIYA],
    );
    const walled = await id("insert into public.documents (workspace_id, title, matter_id, client_id, owner_id, created_by) values ($1, 'Term sheet', $2, $3, $4, $4)", [firm, falconMatter, falcon, PRIYA]);
    const records = [["client", hale], ["client", falcon], ["matter", haleMatter], ["matter", falconMatter], ["document", lease], ["document", walled], ["event", hearing], ["event", mine], ["matter", randomUUID()], ["invoice", hale]];
    for (const who of [RACHEL, PRIYA, DANIEL])
      for (const [kind, record] of records) {
        const table = tables[kind as keyof typeof tables];
        const open = table ? (await read(who, `select 1 from public.${table} where id = $1`, [record])).length > 0 : false;
        expect([kind, record, (await read<{ open: boolean }>(who, "select private.can_open_record($1, $2) as open", [kind, record]))[0]!.open]).toEqual([kind, record, open]);
      }
  });
});

describe("the firm's log", () => {
  /** Nothing leaves the log, so each test reads on from where it was. */
  const end = async () => (await one<{ id: string }>("select coalesce(max(id), 0) as id from public.audit_events")).id;
  const lines = async (user: string, after: string) =>
    (await read<{ summary: string }>(user, "select summary from public.audit_events where workspace_id = $1 and action = 'message.deleted' and id > $2 order by id", [firm, after])).map((l) => l.summary);
  const remove = (user: string, message: string) => read(user, "select public.message_delete($1)", [message]);

  it("says who deleted a message and where, to whoever may open the conversation, and not what it said", async () => {
    const from = await end();
    await remove(DANIEL, await post(DANIEL, general, "Too soon"));
    await remove(RACHEL, await post(DANIEL, general, "Not for here"));
    await remove(PRIYA, await post(PRIYA, inFalcon, "Behind the wall"));
    const both = ["Deleted a message in #firm-general", "Deleted a message by daniel.kim in #firm-general"];
    expect(await lines(RACHEL, from)).toEqual(both);
    expect(await lines(PRIYA, from)).toEqual(["Deleted a message in #falcon-merger"]);
    expect(await lines(DANIEL, from)).toEqual([both[0]]);
  });

  it("has no line for a private channel, a direct message, or an edit", async () => {
    const from = await end();
    await remove(RACHEL, await post(RACHEL, room, "Between us"));
    await remove(RACHEL, await post(RACHEL, dm, "Between the two of us"));
    await edit(RACHEL, await post(RACHEL, general, "One"), "Two");
    expect((await db.query("select 1 from public.audit_events where action like 'message.%' and id > $1", [from])).rows).toEqual([]);
  });
});
