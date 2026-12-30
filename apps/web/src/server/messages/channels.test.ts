import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, SEED, SEED_CHANNELS, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Slice 4 as the seeded firm's people use it: channels, the sidebar, what's unread, notifications and two clients
 * merged. First on the database as it is in the minutes between Slice 7's merge and its migration: Messages works as it
 * did, and Activity says it's on its way.
 */

let db: SpectorDb | null = null;
const person = (id: string, name: string, role = "Attorney", firmId: string = SEED.firmId) => ({ userId: id, firmId, firmName: "Marrow & Lisle LLP", role, name, email: `${id}@example.com` });
const { dana, sam, priya } = SEED.people;
const DANA = person(dana, "Dana Okafor", "Owner");
const SAM = person(sam, "Sam Reyes");
const PRIYA = person(priya, "Priya Natarajan");
let me = DANA;
const as = async <T>(who: typeof DANA, fn: () => Promise<T>): Promise<T> => {
  const was = me;
  me = who;
  try {
    return await fn();
  } finally {
    me = was;
  }
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/server", () => ({ after: () => undefined, connection: async () => undefined }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => me, requireMember: async () => me }));
vi.mock("@/lib/message-file-storage", () => ({ messageFileStore: () => null }));

const { editMessage, postMessage, react, setTopic } = await import("./actions");
const { channelView } = await import("./channel");
const { channelPeople, findChannels, movedTo } = await import("./channels");
const actions = await import("./channel-actions");
const { messagesSidebar } = await import("./sidebar");
const { messagePrefs, myQuiet } = await import("./prefs");
const mine = await import("./sidebar-actions");
const { unreadConversations } = await import("./unreads");
const { followedThreads } = await import("./threads");
const { search } = await import("./search");
const { noticesSince } = await import("./notices");
const { activityFeed, badges } = await import("./activity");
const { filesForYou } = await import("./panels");
const { directory } = await import("./people");
const { followThread, markUnread, remindMe, remindOfNote, saveForLater, seeActivity } = await import("./thread-actions");
const { savedForLater } = await import("./later");
const { openDirect } = await import("./people-actions");
const { messagesAround, messagesBefore, unreadIn } = await import("./history");
const { GET } = await import("@/app/api/messages/live/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
let dir: string;
const OLD_FIRM = "5eed0000-0000-4000-8000-0000000f02d0";
const OLD_USER = "5eed0000-0000-4000-8000-0000000f02d1";
const OLDER_USER = "5eed0000-0000-4000-8000-0000000f02d2";
let general: string;
let dispute: string;
let ridgeway: string;
const server = async <T>(sql: string, params: unknown[] = []) => (await db!.asServer((q) => q.query<T & Record<string, unknown>>(sql, params))).rows as T[];
const got = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const typed = (text: string, mentions: { id: string; label: string }[] = []) => ({ text, mentions });
const post = async (channel: string, text: string, who = DANA, mentions: { id: string; label: string }[] = []) => as(who, async () => got(await postMessage(channel, typed(text, mentions), randomUUID())));
const reply = async (to: { id: string; channelId: string }, text: string, who = DANA, o: { also?: boolean; mentions?: { id: string; label: string }[] } = {}) =>
  as(who, async () => got(await postMessage(to.channelId, typed(text, o.mentions), randomUUID(), [], { to: to.id, alsoInChannel: o.also ?? false })));
const make = async (name: string, who = DANA, o: { isPrivate?: boolean; people?: string[]; description?: string } = {}) =>
  as(who, async () => got(await actions.createChannel({ name, description: o.description ?? "", isPrivate: o.isPrivate ?? false, people: o.people ?? [] })));
const rowOf = async (id: string) => (await messagesSidebar()).rows.find((r) => r.id === id);
/** Marks read what the sidebar shows by now: a conversation, or all of them. */
const readNow = async (id: string) => got(await mine.readConversation(id, { asOf: (await messagesSidebar()).asOf }));
const readAllNow = async () => got(await mine.readEverything((await messagesSidebar()).asOf));

/** What a stream on these conversations brings: once it's up, `then` happens, and it's read until `until` is true of what came after. */
async function live(channels: string[], then: () => Promise<unknown>, until: (events: { event: string; data: never }[]) => boolean) {
  const stop = new AbortController();
  const res = await GET(new Request(`http://localhost/api/messages/live?channel=${channels.join(",")}`, { signal: stop.signal }));
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  const events: { event: string; data: never }[] = [];
  const end = Date.now() + 12_000;
  let text = "";
  let acted: number | null = null;
  while (Date.now() < end) {
    const { value, done } = await reader.read();
    if (done) break;
    text += value;
    const parts = text.split("\n\n");
    text = parts.pop()!;
    for (const p of parts) {
      const event = /^event: (.+)$/m.exec(p)?.[1];
      if (event) events.push({ event, data: JSON.parse(/^data: (.+)$/m.exec(p)![1]!) as never });
    }
    if (acted === null && events.some((e) => e.event === "presence")) {
      acted = events.length;
      await then();
    }
    if (acted !== null && until(events.slice(acted))) break;
  }
  stop.abort();
  await reader.cancel().catch(() => undefined);
  return { first: events.slice(0, acted ?? undefined), after: events.slice(acted ?? undefined) };
}
const told = (events: { event: string; data: never }[], event: string) => events.filter((e) => e.event === event).map((e) => e.data as unknown);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-channels-"));
  // The migrations before Slice 7's.
  const before = join(dir, "before");
  mkdirSync(before);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.slice(0, files.findIndex((f) => f.endsWith("_messages_records.sql")))) symlinkSync(join(MIGRATIONS, f), join(before, f));
  db = await openLocalDb(join(dir, "db"), before);
  // Asked of every channel, and in the database since 20261228001551: here they answer what they do for anyone with no such share.
  for (const f of ["views_matter_only(m uuid)", "views_client_only(c uuid)"]) await server(`create function private.${f} returns boolean language sql stable as 'select false'`);
  await server("insert into auth.users (id, email) values ($1, 'old@example.com'), ($2, 'older@example.com')", [OLD_USER, OLDER_USER]);
  await server("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Old firm', $2)", [OLD_FIRM, OLD_USER]);
  await server("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'member')", [OLD_FIRM, OLDER_USER]);
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  me = DANA;
});

describe("in the minutes before the migration runs", () => {
  const OLD = person(OLD_USER, "Old", "Owner", OLD_FIRM);
  const OLDER = person(OLDER_USER, "Older", "Attorney", OLD_FIRM);

  it("Messages works as it did, and Activity is on its way", async () => {
    me = OLD;
    const sidebar = await messagesSidebar();
    expect(sidebar).toMatchObject({ sections: [], rows: [{ kind: "general", unread: 0, muted: false, sectionId: null }] });
    const channel = sidebar.rows[0]!.id;
    const m = await post(channel, "still *here*", OLD);
    got(await editMessage(m.id, typed("still here, edited")));
    got(await react(m.id, "👍", true));
    await reply(m, "a reply", OLDER);
    expect((await followedThreads()).threads).toMatchObject([{ rootId: m.id }]);
    expect(await channelView(channel)).toMatchObject({ joined: true, manages: true, mine: { muted: false }, memberCount: 2, canPost: true });
    expect(await search("here", "messages", "relevant")).toMatchObject({ state: "found", found: { messages: [{ id: m.id }] } });

    const theirs = await post(channel, "for you to read", OLDER);
    expect([await badges(), await activityFeed()]).toEqual([{ threads: 0, activity: 0, more: false, due: 0 }, null]);
    expect(await unreadConversations()).toMatchObject({ places: [{ id: channel, unread: 1 }], messages: [{ id: theirs.id }] });
    const { after } = await live([channel], () => post(channel, "and another", OLDER), (e) => told(e, "message").length > 0);
    expect(told(after, "message")).toMatchObject([{ message: { bodyText: "and another" } }]);

    expect([await messagePrefs(), await myQuiet()]).toMatchObject([{ notify: "mentions", sort: "name", reading: "newest" }, { until: null, hours: null }]);
    expect(await noticesSince("2026-01-01T00:00:00Z")).toMatchObject({ waiting: 0, paused: false });
    expect([(await findChannels({ words: "", show: "all", after: null })).channels.length, await movedTo(channel)]).toEqual([1, null]);
    expect((await channelPeople(channel))!.members).toHaveLength(2);
    expect(await directory()).toHaveLength(2);
    expect((await filesForYou(null)).files).toEqual([]);
    await readNow(channel);
    expect((await messagesSidebar()).rows[0]).toMatchObject({ unread: 0 });
  }, 60_000);

  it("and has it all once it has, with no restart", async () => {
    await db!.close();
    db = await openLocalDb(join(dir, "db"), MIGRATIONS);
    expect(await as(OLD, () => messagesSidebar())).toMatchObject({ rows: [{ kind: "general", unread: 0 }] });
    expect(await as(OLD, () => badges())).toMatchObject({ threads: 1, more: true });
    expect((await as(OLD, () => activityFeed()))!.items).toMatchObject([{ kind: "thread" }]);
    await seedLocalFirm(db);
    const channel = async (where: string, id: string) => (await server<{ id: string }>(`select id from public.channels where ${where} = $1 and workspace_id = $2`, [id, SEED.firmId]))[0]!.id;
    general = await channel("kind::text", "general");
    dispute = await channel("matter_id::text", SEED.matters.contractDispute);
    ridgeway = await channel("matter_id::text", SEED.matters.ridgewayAcquisition);
  }, 120_000);
});

describe("a channel someone made", () => {
  it("opens for its people, with who may do what in it", async () => {
    const id = await make("Vendor NDAs", SAM, { people: [priya], description: "Terms we accept." });
    expect(await as(SAM, () => channelView(id))).toMatchObject({ kind: "open", name: "vendor-ndas", title: "#vendor-ndas", description: "Terms we accept.", memberCount: 2, joined: true, manages: true, canPost: true });
    expect(await as(PRIYA, () => channelView(id))).toMatchObject({ joined: true, manages: false });
    // An owner manages what they can open, in it or not.
    expect(await channelView(id)).toMatchObject({ joined: false, manages: true, canPost: true });
    // What it says about itself names people as they're called now.
    const { messages, authors } = await as(PRIYA, () => messagesBefore(id, null));
    expect(messages).toMatchObject([{ kind: "joined", authorId: priya, body: { by: sam } }]);
    expect(authors.map((a) => a.name).toSorted()).toEqual(["Priya Natarajan", "Sam Reyes"]);
    expect(await as(SAM, () => actions.createChannel({ name: "vendor ndas", description: "", isPrivate: false, people: [] }))).toEqual({ ok: false, error: "There's already a channel called #vendor-ndas." });
  });

  it("is joined, left, and looked after", async () => {
    const id = await make("moot-court", SAM);
    got(await as(PRIYA, () => actions.joinChannel(id)));
    expect(await as(PRIYA, () => rowOf(id))).toMatchObject({ label: "moot-court", kind: "open" });
    expect(await as(PRIYA, () => actions.renameChannel(id, "moots"))).toEqual({ ok: false, error: "Only the people who manage this channel can do that." });
    got(await as(SAM, () => actions.setManager(id, priya, true)));
    expect(got(await as(PRIYA, () => actions.renameChannel(id, "Moots 2027")))).toBe("moots-2027");
    got(await as(PRIYA, () => actions.describeChannel(id, "Practice on Thursdays.")));
    got(await as(PRIYA, () => setTopic(id, "Next one: the appeal")));
    got(await as(PRIYA, () => actions.removePerson(id, sam)));
    expect(await as(SAM, () => channelView(id))).toMatchObject({ joined: false, manages: false, topic: "Next one: the appeal" });
    expect(await as(SAM, () => rowOf(id))).toBeUndefined();
    got(await as(PRIYA, () => actions.archiveChannel(id, true)));
    expect(await as(PRIYA, () => channelView(id))).toMatchObject({ canPost: false, archivedAt: expect.any(String) });
    got(await as(PRIYA, () => actions.archiveChannel(id, false)));
    got(await as(PRIYA, () => actions.leaveChannel(id)));
    expect(await as(PRIYA, () => channelView(id))).toMatchObject({ joined: false });
  });

  it("closes to everyone else once it's private", async () => {
    const id = await make("partners-only", SAM, { people: [priya] });
    got(await as(SAM, () => actions.makePrivate(id)));
    expect(await channelView(id)).toBeNull();
    expect(await as(PRIYA, () => channelView(id))).toMatchObject({ kind: "private", title: "#partners-only" });
    expect(await actions.joinChannel(id)).toEqual({ ok: false, error: "That channel isn't open to you." });
    // The last one in it hears that nobody can open it once they've left.
    expect(await as(PRIYA, () => rowOf(id))).toMatchObject({ alone: false });
    got(await as(PRIYA, () => actions.leaveChannel(id)));
    expect(await as(SAM, () => rowOf(id))).toMatchObject({ alone: true });
  });

  it("is kept as long as others of its kind, and a client's as long as clients' are, whoever it's for now", async () => {
    const id = await make("kept-a-while", SAM);
    await server("insert into public.retention_rules (workspace_id, scope, days, set_by) values ($1, 'records', 365, $2), ($1, 'private', 90, $2)", [SEED.firmId, dana]);
    expect(await as(SAM, () => channelView(id))).toMatchObject({ limit: null, privateLimit: 90 });
    got(await as(SAM, () => actions.makePrivate(id)));
    expect(await as(SAM, () => channelView(id))).toMatchObject({ limit: { days: 90 }, privateLimit: 90 });
    await server("update public.channels set from_record = true where id = $1", [id]);
    expect(await as(SAM, () => channelView(id))).toMatchObject({ limit: { days: 365 } });
    await server("delete from public.retention_rules where workspace_id = $1", [SEED.firmId]);
    expect(await as(SAM, () => channelView(id))).toMatchObject({ limit: null, privateLimit: null });
  });
});

describe("a channel's people", () => {
  it("are those in it, who manages it first, and the colleagues who could be added", async () => {
    const id = await make("library", SAM);
    expect(got(await as(SAM, () => actions.addPeople(id, [dana])))).toEqual([dana]);
    expect(await as(SAM, () => channelPeople(id))).toEqual({
      members: [
        { id: sam, label: "Sam Reyes", hint: null, manager: true },
        { id: dana, label: "Dana Okafor", hint: null, manager: false },
      ],
      others: [{ id: priya, label: "Priya Natarajan", hint: null }],
    });
    expect(await as(PRIYA, () => actions.addPeople(id, [priya]))).toEqual({ ok: false, error: "Join the channel to add people to it." });
  });

  it("are only people who can open the record, in a record's channel", async () => {
    // Priya is walled off from Ridgeway.
    const people = (await channelPeople(ridgeway))!;
    expect([...people.members, ...people.others].map((p) => p.id)).not.toContain(priya);
    expect(await as(PRIYA, () => channelPeople(ridgeway))).toBeNull();
    // Someone who was in it and can't open the matter anymore isn't counted or shown.
    await server("select private.channel_add_members($1, array[$2]::uuid[])", [ridgeway, priya]);
    expect((await channelPeople(ridgeway))!.members.map((p) => p.id)).not.toContain(priya);
    const view = (await channelView(ridgeway))!;
    expect(view.members.map((m) => m.id)).not.toContain(priya);
    expect(view.memberCount).toBe(view.members.length);
    await server("delete from public.channel_members where channel_id = $1 and user_id = $2", [ridgeway, priya]);
  });
});

describe("the list of channels", () => {
  it("comes a page at a time, and finds by name, by what it's for and by its record", async () => {
    for (let i = 0; i < 60; i++) await server("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'open', $2, $3)", [SEED.firmId, `z-room-${String(i).padStart(2, "0")}`, sam]);
    const first = (await findChannels({ words: "z-room", show: "all", after: null }))!;
    expect([first.channels.length, first.channels[0]!.name, first.more]).toEqual([50, "z-room-00", true]);
    const last = first.channels.at(-1)!;
    const rest = (await findChannels({ words: "z-room", show: "all", after: { name: last.name, id: last.id } }))!;
    expect([rest.channels.length, rest.channels[0]!.name, rest.more]).toEqual([10, "z-room-50", false]);
    const { channels } = (await findChannels({ words: "Bellhaven", show: "matters", after: null }))!;
    expect(channels.find((c) => c.id === dispute)).toMatchObject({ kind: "matter", record: "Bellhaven contract dispute", members: null });
    expect((await as(PRIYA, () => findChannels({ words: "ridgeway", show: "all", after: null })))!.channels.some((c) => c.id === ridgeway)).toBe(false);
    expect(got(await actions.listChannels({ words: "holiday", show: "archived", after: null })).channels.map((c) => c.id)).toEqual([SEED_CHANNELS.holidayParty]);
    await server("delete from public.channels where name like 'z-room-%'");
  });
});

describe("the sidebar", () => {
  it("is as each person arranged it", async () => {
    const id = await make("sidebar-a", SAM, { people: [dana] });
    const court = got(await mine.saveSection(null, " Court "));
    const other = got(await mine.saveSection(null, "Other"));
    got(await mine.placeConversation(id, court));
    got(await mine.setMuted(id, true));
    got(await mine.setNotify(id, "all"));
    got(await mine.orderSections([other, court]));
    expect((await messagesSidebar()).sections).toEqual([{ id: other, name: "Other" }, { id: court, name: "Court" }]);
    expect(await rowOf(id)).toMatchObject({ sectionId: court, muted: true, notify: "all", isPrivate: false });
    expect(await channelView(id)).toMatchObject({ mine: { sectionId: court, muted: true, notify: "all" } });
    expect(await as(SAM, () => rowOf(id))).toMatchObject({ sectionId: null, muted: false, notify: null });
    got(await mine.deleteSection(court));
    expect(await rowOf(id)).toMatchObject({ sectionId: null, muted: true });
    expect(await mine.placeConversation(id, court)).toEqual({ ok: false, error: "That section isn't there anymore." });
    got(await mine.deleteSection(other));
  });

  it("keeps preferences, and quiet hours that can be lifted until they'd end", async () => {
    expect(await messagePrefs()).toEqual({ notify: "mentions", threads: true, previews: true, sort: "name", unreadsOnly: false, shut: [], reading: "newest", announce: true });
    got(await mine.savePrefs({ sort: "recent", shut: ["direct"], previews: false }));
    expect(await messagePrefs()).toMatchObject({ notify: "mentions", sort: "recent", shut: ["direct"], previews: false });
    expect(await as(SAM, () => messagePrefs())).toMatchObject({ sort: "name", previews: true });
    got(await mine.savePrefs({ sort: "name", shut: [], previews: true }));
    expect((await mine.savePrefs({ sort: "sideways" } as never)).ok).toBe(false);

    // Hours that aren't now, on the firm's clocks.
    const clock = (add: number) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" }).format(Date.now() + add * 3_600_000);
    const hours = { days: "every" as const, from: clock(2), to: clock(3) };
    got(await mine.saveHours(hours));
    expect(await myQuiet()).toMatchObject({ until: null, awake: null, hours });
    got(await mine.pauseNotifications(null));
    const { awake } = await myQuiet();
    expect(Date.parse(awake!) - Date.now()).toBeGreaterThan(3_600_000);
    expect(Date.parse(awake!) - Date.now()).toBeLessThan(2 * 3_600_000 + 60_000);
    const at = new Date(Date.now() + 1_800_000).toISOString();
    got(await mine.pauseNotifications(at));
    expect(Date.parse((await myQuiet()).until!)).toBe(Date.parse(at));
    got(await mine.pauseNotifications(null));
    got(await mine.saveHours(null));
    expect(await myQuiet()).toEqual({ until: null, awake: null, hours: null });
  });

  it("marks one conversation read, or everything, and takes that back", async () => {
    const id = await make("read-me", SAM, { people: [dana] });
    await post(id, "one", SAM);
    await post(general, "two", SAM);
    expect(await rowOf(id)).toMatchObject({ unread: 1 });
    await readNow(id);
    expect(await rowOf(id)).toMatchObject({ unread: 0 });
    // As far as they've seen, and no further.
    const seen = await post(id, "seen", SAM);
    await post(id, "three", SAM);
    got(await mine.readConversation(id, { message: seen.id }));
    expect(await rowOf(id)).toMatchObject({ unread: 1 });
    const waiting = async () => (await messagesSidebar()).rows.reduce((n, r) => n + r.unread, 0);
    const before = await waiting();
    const marks = await readAllNow();
    expect(await waiting()).toBe(0);
    got(await mine.unreadEverything(marks));
    expect(await waiting()).toBe(before);
    expect((await mine.unreadEverything({ places: "nonsense" } as never)).ok).toBe(true);
    await readAllNow();
  });

  it("leaves new what's said while they're marking it read, which they haven't been shown", async () => {
    const id = await make("read-me-later", SAM, { people: [dana] });
    await post(id, "one", SAM);
    await readAllNow();
    const seen = await post(id, "two", SAM);
    const { asOf } = await messagesSidebar();
    await reply(seen, "in its thread", SAM);
    await post(id, "three", SAM);
    got(await mine.readConversation(id, { asOf }));
    expect(await rowOf(id)).toMatchObject({ unread: 1 });
    await post(general, "four", SAM);
    expect(got(await mine.readEverything(asOf))).toEqual({ places: [], threads: [] });
    expect([await rowOf(id), await rowOf(general)]).toMatchObject([{ unread: 1 }, { unread: 1 }]);
    await readAllNow();
    expect([await rowOf(id), await rowOf(general)]).toMatchObject([{ unread: 0 }, { unread: 0 }]);
    expect([await mine.readEverything("soon"), await mine.readConversation(id, { asOf: "soon" })].map((r) => r.ok)).toEqual([false, false]);
  });
});

describe("All unreads", () => {
  it("has each conversation with something new, and what's new in it", async () => {
    await readAllNow();
    const id = await make("unreads-a", SAM, { people: [dana] });
    const quiet = await make("unreads-quiet", SAM, { people: [dana] });
    await post(id, "seen", SAM);
    await readNow(id);
    const root = await post(id, "first new", SAM);
    await reply(root, "kept to its thread", SAM);
    await post(id, "second new", SAM);
    await post(quiet, "muted", SAM);
    got(await mine.setMuted(quiet, true));
    const page = await unreadConversations();
    expect(page.places.map((p) => [p.id, p.where, p.unread])).toEqual([[id, "#unreads-a", 2]]);
    expect(page.messages.map((m) => m.bodyText)).toEqual(["first new", "second new"]);
    expect(page.places[0]).toMatchObject({ kind: "open", canPost: true, onHold: false, memberCount: 2, hasMore: false, newest: page.messages[1]!.id });
    let last = root;
    for (let i = 0; i < 25; i++) last = await post(id, `more ${i}`, SAM);
    const again = await unreadConversations();
    // More than the page has: it's read as far as there was when it was asked.
    expect(again.places[0]).toMatchObject({ unread: 27, hasMore: true, newest: last.id });
    expect(again.messages).toHaveLength(20);
    expect(again.messages[0]!.bodyText).toBe("first new");
  });
});

describe("what's new in a conversation", () => {
  it("starts at the first message you haven't read, however far back that is", async () => {
    const id = await make("far-back", SAM, { people: [dana] });
    await post(id, "seen", SAM);
    expect(await as(PRIYA, () => unreadIn(id))).toBeNull();
    await readNow(id);
    expect(await unreadIn(id)).toBeNull();
    const first = await post(id, "the first new one", SAM);
    await reply(first, "kept to its thread", SAM);
    for (let i = 0; i < 60; i++) await post(id, `more ${i}`, SAM);
    expect(await unreadIn(id)).toEqual({ id: first.id, at: first.createdAt, count: 61 });
    expect((await messagesBefore(id, null)).messages.some((m) => m.id === first.id)).toBe(false);
    const around = await messagesAround(id, first.id);
    expect(around!.messages.map((m) => m.bodyText).filter((t) => t)).toContain("the first new one");
    expect(around!.hasNewer).toBe(false);
    // Posting reads it.
    await post(id, "caught up");
    expect(await unreadIn(id)).toBeNull();
  });

  it("starts at a message of your own that you marked it unread from, there and among Unreads", async () => {
    await readAllNow();
    const id = await make("own-words", SAM, { people: [dana] });
    await post(id, "before it", SAM);
    const own = await post(id, "ring the clerk");
    expect([await unreadIn(id), (await unreadConversations()).places]).toEqual([null, []]);
    got(await markUnread(own.id, false));
    expect(await unreadIn(id)).toEqual({ id: own.id, at: own.createdAt, count: 1 });
    expect(await unreadConversations()).toMatchObject({ places: [{ id, unread: 1 }], messages: [{ id: own.id }] });
    const next = await post(id, "I did", SAM);
    expect(await unreadIn(id)).toEqual({ id: own.id, at: own.createdAt, count: 1 });
    expect(await unreadConversations()).toMatchObject({ places: [{ id, unread: 1 }], messages: [{ id: own.id }, { id: next.id }] });
    await readNow(id);
    expect([await unreadIn(id), (await unreadConversations()).places]).toEqual([null, []]);
  });
});

describe("notifications", () => {
  const since = async (at: string) => (await noticesSince(at)).notices.map((n) => n.title);
  const now = async () => (await noticesSince(null)).now;

  it("are for direct messages, mentions and followed threads, and count what waits", async () => {
    await readAllNow();
    const from = await now();
    expect((await noticesSince(null)).notices).toEqual([]);
    await post(general, "Lunch is here", SAM);
    const dm = await post(SEED_CHANNELS.danaSam, "Do you have a minute?", SAM);
    const named = await post(general, "@Dana Okafor the clerk called", PRIYA, [{ id: dana, label: "Dana Okafor" }]);
    // Elsewhere: writing in a conversation reads it.
    const root = await post(dispute, "Who has the exhibits?");
    const answer = await reply(root, "I do", SAM);
    const { notices, waiting } = await noticesSince(from);
    expect(notices.map((n) => [n.messageId, n.channelId, n.title, n.body])).toEqual([
      [dm.id, SEED_CHANNELS.danaSam, "Sam Reyes", "Do you have a minute?"],
      [named.id, general, "Priya Natarajan mentioned you in #firm-general", "@Dana Okafor the clerk called"],
      [answer.id, dispute, `Sam Reyes replied in a thread in ${(await channelView(dispute))!.title}`, "I do"],
    ]);
    expect(waiting).toBe(2);
    // Read, or not followed anymore: nothing to tell.
    await readNow(SEED_CHANNELS.danaSam);
    got(await followThread(root.id, false));
    expect(await since(from)).toEqual(["Priya Natarajan mentioned you in #firm-general"]);
  });

  it("go by what you chose, for all and for each conversation", async () => {
    await readAllNow();
    const id = await make("notices-a", SAM, { people: [dana] });
    const from = await now();
    await post(id, "anything", SAM);
    expect(await since(from)).toEqual([]);
    got(await mine.setNotify(id, "all"));
    expect(await since(from)).toEqual(["Sam Reyes in #notices-a"]);
    got(await mine.savePrefs({ previews: false }));
    // Neither who nor what, and one for them all.
    await post(id, "something else", SAM);
    expect((await noticesSince(from)).notices.map((n) => [n.title, n.body])).toEqual([["Spector", "You have a new message."], ["Spector", "You have a new message."]]);
    expect(JSON.stringify(await noticesSince(from))).not.toContain("Sam");
    got(await mine.savePrefs({ previews: true }));
    got(await mine.setMuted(id, true));
    expect(await since(from)).toEqual([]);
  });

  it("wait while they're paused, and aren't told of afterwards what came before a while ago", async () => {
    await readAllNow();
    const from = await now();
    await post(SEED_CHANNELS.danaSam, "Paused?", SAM);
    got(await mine.pauseNotifications(new Date(Date.now() + 60_000).toISOString()));
    expect(await noticesSince(from)).toMatchObject({ notices: [], waiting: 1 });
    got(await mine.pauseNotifications(null));
    expect(await since(from)).toEqual(["Sam Reyes"]);
    await server("update public.channel_messages set created_at = now() - interval '20 minutes' where channel_id = $1 and body_text = 'Paused?'", [SEED_CHANNELS.danaSam]);
    expect(await since(new Date(Date.now() - 3_600_000).toISOString())).toEqual([]);
  });

  it("tell of your reminders when they're due, a note to yourself by its words", async () => {
    await readAllNow();
    const from = await now();
    const soon = new Date(Date.now() + 60_000).toISOString();
    got(await remindOfNote("call the clerk about the *exhibits*", soon));
    const asked = await post(general, "Can you send the lease?", SAM);
    const own = await post(general, "I'll send it tonight");
    for (const m of [asked, own]) got(await remindMe(m.id, soon));
    expect(await since(from)).toEqual([]);
    // Their time comes, while the browser is closed.
    await server("update public.saved_messages set remind_at = now() - interval '20 minutes' where remind_at = $1", [soon]);
    const { notices } = await noticesSince(new Date(Date.now() - 3_600_000).toISOString());
    expect(notices.map((n) => [n.reminder, n.title, n.body])).toEqual(expect.arrayContaining([
      [true, "Reminder", "call the clerk about the exhibits"],
      [true, "Reminder: Sam Reyes in #firm-general", "Can you send the lease?"],
      [true, "Reminder: You in #firm-general", "I'll send it tonight"],
    ]));
    expect(notices.find((n) => n.messageId === asked.id)!.key).not.toBe(asked.id);
    // It's in Later like any other, and nobody else hears of it.
    expect((await savedForLater()).items.map((i) => i.message.bodyText)).toEqual(expect.arrayContaining(["call the clerk about the exhibits", "Can you send the lease?"]));
    expect((await as(SAM, () => noticesSince(new Date(Date.now() - 3_600_000).toISOString()))).notices.filter((n) => n.reminder)).toEqual([]);
    for (const m of [asked, own]) got(await saveForLater(m.id, "completed"));
    expect((await noticesSince(new Date(Date.now() - 3_600_000).toISOString())).notices.filter((n) => n.reminder)).toHaveLength(1);
    // Told once: it was due before the last time asked. After a pause, that's when they last weren't paused.
    expect((await noticesSince(await now())).notices).toEqual([]);
    got(await mine.pauseNotifications(new Date(Date.now() + 60_000).toISOString()));
    const before = new Date(Date.now() - 3_600_000).toISOString();
    expect(await noticesSince(await now(), before)).toMatchObject({ paused: true, notices: [] });
    got(await mine.pauseNotifications(null));
    expect(await noticesSince(await now(), before)).toMatchObject({ paused: false, notices: [{ reminder: true, title: "Reminder" }] });
  });

  it("never come from a conversation that's closed to you", async () => {
    const from = await as(PRIYA, now);
    const id = await make("notices-private", SAM, { isPrivate: true, people: [priya] });
    await post(id, "@Priya Natarajan look", SAM, [{ id: priya, label: "Priya Natarajan" }]);
    await post(ridgeway, "@Priya Natarajan behind the wall", SAM, [{ id: priya, label: "Priya Natarajan" }]);
    expect(await as(PRIYA, () => since(from))).toEqual(["Sam Reyes mentioned you in #notices-private"]);
    got(await as(SAM, () => actions.removePerson(id, priya)));
    expect(await as(PRIYA, () => since(from))).toEqual([]);
  });
});

describe("somebody in the firm again", () => {
  const LEE = person("5eed0000-0000-4000-8000-0000000f02e1", "Lee Park");
  const NOOR = person("5eed0000-0000-4000-8000-0000000f02e2", "Noor Haddad");
  const comes = (...who: (typeof DANA)[]) => server("insert into public.workspace_members (workspace_id, user_id, role) select $1, u, 'paralegal' from unnest($2::uuid[]) u", [SEED.firmId, who.map((w) => w.userId)]);
  const leaves = (...who: (typeof DANA)[]) => server("delete from public.workspace_members where workspace_id = $1 and user_id = any ($2::uuid[])", [SEED.firmId, who.map((w) => w.userId)]);
  const open = async (...who: (typeof DANA)[]) => got(await openDirect(who.map((w) => w.userId)));
  beforeAll(async () => {
    for (const w of [LEE, NOOR]) {
      await server("insert into auth.users (id, email) values ($1, $2)", [w.userId, w.email]);
      await server("insert into public.profiles (id, display_name) values ($1, $2) on conflict (id) do update set display_name = excluded.display_name", [w.userId, w.name]);
    }
    await comes(LEE, NOOR);
  });
  afterAll(() => leaves(LEE, NOOR));

  it("a group says so to those in it, starts afresh once everyone is there, and each leads to the other", async () => {
    const old = await open(SAM, LEE, NOOR);
    await post(old, "The lease is signed", SAM);
    expect(await channelView(old)).toMatchObject({ back: null, next: null, before: null, canPost: true });
    await leaves(LEE, NOOR);
    expect((await channelView(old))!.back).toBeNull();
    await comes(LEE);
    expect((await channelView(old))!.back).toMatchObject({ names: ["Lee Park"], away: 1 });
    await comes(NOOR);
    const { back } = (await channelView(old))!;
    expect(back).toMatchObject({ names: ["Lee Park", "Noor Haddad"], away: 0 });

    // What the button does.
    const next = got(await openDirect(back!.people));
    expect(next).not.toBe(old);
    for (const who of [DANA, SAM])
      await as(who, async () => {
        expect(await channelView(old)).toMatchObject({ canPost: false, next, before: null, back: null });
        expect(await channelView(next)).toMatchObject({ canPost: true, next: null, before: old, back: null, title: who === DANA ? "Lee Park, Noor Haddad, Sam Reyes" : "Dana Okafor, Lee Park, Noor Haddad" });
      });
    // Whoever came back is told of no group before it, and can open none.
    await as(LEE, async () => {
      expect(await channelView(next)).toMatchObject({ canPost: true, next: null, before: null, back: null });
      expect(await channelView(old)).toBeNull();
      expect((await messagesSidebar()).rows.map((r) => r.id)).not.toContain(old);
    });
    // A page still open on the old one is told why, in words.
    expect(await postMessage(old, typed("One more thing"), randomUUID())).toEqual({ ok: false, error: "This conversation goes on in a new group. Send it there." });
  });

  it("a conversation of two goes on in the same one, once they're added back", async () => {
    const two = await open(LEE);
    await post(two, "Before");
    await leaves(LEE);
    await comes(LEE);
    expect(await as(LEE, () => channelView(two))).toBeNull();
    const { back } = (await channelView(two))!;
    expect(back).toEqual({ names: ["Lee Park"], away: 0, people: [LEE.userId] });
    expect(got(await openDirect(back!.people))).toBe(two);
    expect((await channelView(two))!.back).toBeNull();
    expect(await as(LEE, () => channelView(two))).toMatchObject({ canPost: true, title: "Dana Okafor" });
  });
});

describe("being added to a channel", () => {
  it("is in Activity, with who did it, until you're out of it", async () => {
    await seeActivity();
    const id = await make("added-to", SAM, { isPrivate: true, people: [dana] });
    expect(await badges()).toMatchObject({ activity: 0, more: true });
    const news = async () => (await activityFeed())!.items.filter((i) => i.kind === "added" && i.unread);
    expect(await news()).toMatchObject([{ who: [sam], where: "#added-to", message: { channelId: id } }]);
    // Joining one yourself says nothing.
    got(await actions.joinChannel(await make("open-door", SAM)));
    expect(await news()).toHaveLength(1);
    got(await as(SAM, () => actions.removePerson(id, dana)));
    expect(await news()).toEqual([]);
  });
});

describe("the live stream", () => {
  it("tells a page when its conversation closes, and the sidebar when you're added or taken out", async () => {
    const id = await make("closing", SAM, { isPrivate: true, people: [dana] });
    const { after } = await live([id], () => as(SAM, () => actions.removePerson(id, dana)), (e) => told(e, "closed").length > 0 && told(e, "activity").length > 0);
    expect(told(after, "closed")).toEqual([{ channels: [id] }]);
    const added = await live([general], () => as(SAM, () => actions.addPeople(id, [dana])), (e) => told(e, "activity").length > 0);
    expect(told(added.after, "activity").length).toBeGreaterThan(0);
    expect(told(added.after, "closed")).toEqual([]);
  }, 40_000);

  it("says who has paused their notifications, and until when", async () => {
    const at = new Date(Date.now() + 1_800_000).toISOString();
    got(await as(SAM, () => mine.pauseNotifications(at)));
    const [first] = told((await live([], async () => undefined, () => true)).first, "presence") as { people: { id: string; pausedUntil: string | null }[] }[];
    expect(Date.parse(first!.people.find((p) => p.id === sam)!.pausedUntil!)).toBe(Date.parse(at));
    expect(first!.people.find((p) => p.id === priya)!.pausedUntil).toBeNull();
    got(await as(SAM, () => mine.pauseNotifications(null)));
  }, 20_000);
});

describe("Files and People", () => {
  it("hold the files of the conversations you're in, and everyone in the firm", async () => {
    const id = await make("files-a", SAM, { people: [dana] });
    const m = await post(id, "The lease", SAM);
    const file = randomUUID();
    await server(
      "insert into public.message_files (id, workspace_id, channel_id, message_id, uploaded_by, name, mime, size, storage_path) values ($1, $2, $3, $4, $5, 'lease.pdf', 'application/pdf', 100, $6)",
      [file, SEED.firmId, id, m.id, sam, `${SEED.firmId}/${id}/${file}`],
    );
    const page = await filesForYou(null);
    expect(page.files.find((f) => f.id === file)).toMatchObject({ name: "lease.pdf", by: "Sam Reyes", channelId: id, where: "#files-a", messageId: m.id });
    expect((await as(PRIYA, () => filesForYou(null))).files.some((f) => f.id === file)).toBe(false);
    expect((await directory()).map((p) => [p.name, p.role])).toEqual([["Dana Okafor", "Owner"], ["Priya Natarajan", expect.any(String)], ["Sam Reyes", expect.any(String)]]);
  });
});

describe("two clients merged", () => {
  it("leave a link to the old channel opening the kept one", async () => {
    const client = async (name: string) => {
      const [c] = await server<{ id: string }>("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, 'client', $3) returning id", [SEED.firmId, name, dana]);
      return { id: c!.id, channel: (await server<{ id: string }>("select id from public.channels where client_id = $1", [c!.id]))[0]!.id };
    };
    const [kept, gone] = [await client("Harbor Freightways"), await client("Harbor Freight")];
    const m = await post(gone.channel, "They signed", SAM);
    expect(await movedTo(gone.channel)).toBeNull();
    await db!.asMember(dana, (q) => q.query("select public.merge_records('client', $1, $2)", [kept.id, gone.id]));
    expect(await channelView(gone.channel)).toBeNull();
    expect(await movedTo(gone.channel)).toBe(kept.channel);
    expect((await messagesBefore(kept.channel, null)).messages.map((x) => [x.kind, x.id === m.id])).toEqual([["message", true], ["merged", false]]);
    // What was being typed when it happened is sent to where the messages are.
    expect((await post(gone.channel, "And paid", SAM)).channelId).toBe(kept.channel);
    expect(await movedTo(randomUUID())).toBeNull();
    expect(got(await openDirect([sam]))).toBe(SEED_CHANNELS.danaSam);
  });
});
