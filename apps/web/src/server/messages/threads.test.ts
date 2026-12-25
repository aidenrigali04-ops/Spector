import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, SEED, SEED_CHANNELS, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Threads, direct messages, Activity, Later and tasks from messages, read and written as the seeded firm's people.
 * First on the database as it is in the minutes between a merge and its migration: Messages works as it did.
 */

let db: SpectorDb | null = null;
const person = (id: string, firmId: string, name: string) => ({ userId: id, firmId, firmName: "A firm", role: "Attorney", name, email: `${id}@example.com` });
const { dana, sam, priya } = SEED.people;
const DANA = person(dana, SEED.firmId, "Dana Okafor");
const SAM = person(sam, SEED.firmId, "Sam Reyes");
const PRIYA = person(priya, SEED.firmId, "Priya Natarajan");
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

const { deleteMessage, editMessage, postMessage, react, saveDraft } = await import("./actions");
const { messagesBefore, placeOf } = await import("./history");
const { composerData, draftsAndSent } = await import("./panels");
const { channelView } = await import("./channel");
const { messagesSidebar } = await import("./sidebar");
const { followedThreads, repliesBefore, threadPage } = await import("./threads");
const { activityFeed, badges } = await import("./activity");
const { savedForLater } = await import("./later");
const { directMessages, personCard } = await import("./people");
const { followThread, markUnread, openThread, readThread, remindMe, saveForLater, seeActivity } = await import("./thread-actions");
const { openDirect, setAway, setStatus } = await import("./people-actions");
const { linkTask, loadTaskOptions, makeTask, shareTask } = await import("./task-actions");
const { GET } = await import("@/app/api/messages/live/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
let dir: string;
const server = async <T>(sql: string, params: unknown[] = []) => (await db!.asServer((q) => q.query<T & Record<string, unknown>>(sql, params))).rows as T[];
const got = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const typed = (text: string, mentions: { id: string; label: string }[] = []) => ({ text, mentions });
const post = async (channel: string, text: string, who = DANA, mentions: { id: string; label: string }[] = []) => as(who, async () => got(await postMessage(channel, typed(text, mentions), randomUUID())));
const reply = async (to: { id: string; channelId: string }, text: string, who = DANA, o: { also?: boolean; mentions?: { id: string; label: string }[] } = {}) =>
  as(who, async () => got(await postMessage(to.channelId, typed(text, o.mentions), randomUUID(), [], { to: to.id, alsoInChannel: o.also ?? false })));

/** What a stream on these conversations brings: once it's up, `then` happens, and it's read until `until` is true of what came after. */
async function live(channels: string[], then: () => Promise<unknown>, until: (events: { event: string; data: never }[]) => boolean, who = me) {
  const stop = new AbortController();
  const res = await as(who, () => GET(new Request(`http://localhost/api/messages/live?channel=${channels.join(",")}`, { signal: stop.signal })));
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
const messagesIn = (events: { event: string; data: never }[]) => events.filter((e) => e.event === "message").map((e) => (e.data as { message: { id: string; tasks?: { doneAt: string | null }[] } }).message);

const OLD_FIRM = "5eed0000-0000-4000-8000-0000000f01d0";
const OLD_USER = "5eed0000-0000-4000-8000-0000000f01d1";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-threads-"));
  // The migrations before this one.
  const before = join(dir, "before");
  mkdirSync(before);
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.slice(0, files.findIndex((f) => f.endsWith("_messages_threads.sql")))) symlinkSync(join(MIGRATIONS, f), join(before, f));
  db = await openLocalDb(join(dir, "db"), before);
  await server("insert into auth.users (id, email) values ($1, 'old@example.com')", [OLD_USER]);
  await server("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Old firm', $2)", [OLD_FIRM, OLD_USER]);
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  me = DANA;
});

describe("in the minutes before the migration runs", () => {
  it("Messages works as it did, and what's new says there's nothing yet", async () => {
    await as(person(OLD_USER, OLD_FIRM, "Old"), async () => {
      const [general] = (await messagesSidebar()).channels;
      const m = got(await postMessage(general!.id, typed("still *here*"), randomUUID()));
      expect(m).toMatchObject({ bodyText: "still here", reactions: [], files: [] });
      expect(got(await editMessage(m.id, typed("still here, edited")))).toMatchObject({ bodyText: "still here, edited" });
      expect(got(await react(m.id, "👍", true)).reactions).toEqual([{ emoji: "👍", users: [OLD_USER] }]);
      expect((await messagesBefore(general!.id, null)).messages.at(-1)?.id).toBe(m.id);
      expect(await placeOf(general!.id, m.id)).toEqual({ at: m.id, thread: null });
      await saveDraft(general!.id, typed("half a thought"));
      expect((await composerData(general!.id)).draft).toEqual(typed("half a thought"));
      expect((await draftsAndSent()).drafts).toMatchObject([{ channelId: general!.id, threadId: null, text: "half a thought" }]);
      got(await postMessage(general!.id, typed("half a thought"), randomUUID()));
      expect((await composerData(general!.id)).draft).toBeNull();
      expect(await directMessages()).toEqual([]);
      expect(await followedThreads()).toMatchObject({ threads: [], hasMore: false });
      expect(await activityFeed()).toEqual({ items: [], authors: [] });
      expect(await badges()).toEqual({ threads: 0, activity: 0, more: false, due: 0 });
      expect((await savedForLater()).items).toEqual([]);
      expect((await openThread(m.id)).ok).toBe(false);
      expect((await postMessage(general!.id, typed("a reply"), randomUUID(), [], { to: m.id, alsoInChannel: false })).ok).toBe(false);
      const { after } = await live([general!.id], () => deleteMessage(m.id), (e) => messagesIn(e).some((x) => x.id === m.id));
      expect(messagesIn(after)).toMatchObject([{ id: m.id, bodyText: "", deletedAt: expect.any(String) }]);
    });
  }, 60_000);

  it("and picks threads up when it has, with no restart", async () => {
    await db!.close();
    db = await openLocalDb(join(dir, "db"), MIGRATIONS);
    await seedLocalFirm(db);
    general = (await server<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [SEED.firmId]))[0]!.id;
    const root = await post(general, "Who has the exhibit list?");
    expect(root).toMatchObject({ threadParentId: null, replyCount: 0, saved: null, tasks: [] });
    expect(await reply(root, "I do", SAM)).toMatchObject({ threadParentId: root.id, alsoInChannel: false });
  }, 120_000);
});

let general: string;
const channelOf = async (column: "matter_id" | "client_id", id: string) => (await server<{ id: string }>(`select id from public.channels where ${column} = $1`, [id]))[0]!.id;

describe("a thread", () => {
  it("is read with its first message, and stays out of the conversation unless a reply is sent there too", async () => {
    const root = await post(general, "Lunch on Friday?");
    const quiet = await reply(root, "Yes from me", SAM);
    const loud = await reply(root, "Booked for noon", PRIYA, { also: true });
    const page = (await messagesBefore(general, null)).messages;
    expect(page.find((m) => m.id === root.id)).toMatchObject({ replyCount: 2, replyAuthors: [priya, sam] });
    expect(page.some((m) => m.id === quiet.id)).toBe(false);
    expect(page.at(-1)).toMatchObject({ id: loud.id, threadParentId: root.id, alsoInChannel: true, parentText: "Lunch on Friday?" });
    expect(await threadPage(root.id)).toMatchObject({
      rootId: root.id,
      channelId: general,
      messages: [{ id: root.id }, { id: quiet.id }, { id: loud.id }],
      hasOlder: false,
      following: true,
      draft: null,
    });
    // A reply isn't a thread of its own.
    expect(await threadPage(quiet.id)).toBeNull();
    // Where links lead: a reply kept to its thread is found at the thread's first message.
    expect(await placeOf(general, quiet.id)).toEqual({ at: root.id, thread: root.id });
    expect(await placeOf(general, loud.id)).toEqual({ at: loud.id, thread: root.id });
    expect(await placeOf(general, root.id)).toEqual({ at: root.id, thread: null });
    expect(await placeOf(general, "not an id")).toBeNull();
  });

  it("opens with its newest replies, or back to an older one, and the rest a page at a time", async () => {
    const root = await post(general, "A long one");
    await server(
      `insert into public.channel_messages (workspace_id, channel_id, author_id, body, body_text, thread_parent_id, created_at)
       select $1, $2, $3, '{"type":"doc","content":[]}'::jsonb, 'reply ' || i, $4, now() + i * interval '1 millisecond' from generate_series(1, 130) i`,
      [SEED.firmId, general, sam, root.id],
    );
    const page = (await threadPage(root.id))!;
    expect([page.messages.length, page.messages[0]!.id, page.messages[1]!.bodyText, page.messages.at(-1)!.bodyText, page.hasOlder]).toEqual([101, root.id, "reply 31", "reply 130", true]);
    const older = await repliesBefore(root.id, page.messages[1]!.id);
    expect([older.messages.length, older.messages[0]!.bodyText, older.hasOlder]).toEqual([30, "reply 1", false]);
    const through = (await threadPage(root.id, older.messages[14]!.id))!;
    expect([through.messages[1]!.bodyText, through.messages.some((m) => m.id === older.messages[14]!.id)]).toEqual(["reply 5", true]);
  });

  it("keeps its own draft, which goes with the reply it became", async () => {
    const root = await post(general, "Draft here");
    await saveDraft(general, typed("for the channel"));
    await saveDraft(general, typed("for the *thread*"), root.id);
    expect((await composerData(general)).draft).toEqual(typed("for the channel"));
    expect((await threadPage(root.id))!.draft).toEqual(typed("for the *thread*"));
    expect((await draftsAndSent()).drafts).toMatchObject([
      { channelId: general, threadId: root.id, where: "#firm-general", text: "for the *thread*" },
      { channelId: general, threadId: null, text: "for the channel" },
    ]);
    // The same words, to the channel: only the channel's goes.
    await saveDraft(general, typed("same words"));
    await saveDraft(general, typed("same words"), root.id);
    await post(general, "same words");
    expect((await composerData(general)).draft).toBeNull();
    expect((await threadPage(root.id))!.draft).toEqual(typed("same words"));
    const sent = await reply(root, "same words");
    expect((await threadPage(root.id))!.draft).toBeNull();
    expect((await draftsAndSent()).sent[0]).toMatchObject({ id: sent.id, threadId: root.id });
  });

  it("is on the Threads list while it's followed, newest reply first, with what's new in it", async () => {
    const quiet = await post(general, "Nobody answers this");
    const a = await post(general, "First question");
    for (let i = 0; i < 6; i++) await reply(a, `answer ${i}`, SAM);
    const b = await post(general, "Second question");
    await reply(b, "one", SAM);
    const list = await followedThreads();
    expect(list.threads.slice(0, 2)).toMatchObject([
      { rootId: b.id, channelId: general, where: "#firm-general", kind: "general", canPost: true, hasOlder: false, following: true },
      { rootId: a.id, hasOlder: false },
    ]);
    expect(list.threads.some((t) => t.rootId === quiet.id)).toBe(false);
    expect(list.threads[0]!.memberCount).toBe(3);
    expect(list.messages.filter((m) => m.threadParentId === a.id)).toHaveLength(6);
    expect((await badges()).threads).toBeGreaterThanOrEqual(2);
    const last = list.messages.filter((m) => m.threadParentId === a.id).at(-1)!;
    const before = (await badges()).threads;
    await readThread(last.id);
    expect((await badges()).threads).toBe(before - 1);
    // Read: the last three are enough.
    const again = await followedThreads();
    expect(again.threads.find((t) => t.rootId === a.id)).toMatchObject({ hasOlder: true });
    expect(again.messages.filter((m) => m.threadParentId === a.id).map((m) => m.bodyText)).toEqual(["answer 3", "answer 4", "answer 5"]);
    expect((await followedThreads(list.threads[0]!.lastReplyAt)).threads[0]!.rootId).toBe(a.id);
    got(await followThread(b.id, false));
    expect((await followedThreads()).threads.some((t) => t.rootId === b.id)).toBe(false);
    expect(await threadPage(b.id)).toMatchObject({ following: false, readAt: null });
  });

  it("closes to someone taken off its conversation", async () => {
    const room = (await server<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'closing-soon', $2) returning id", [SEED.firmId, sam]))[0]!.id;
    await server("select private.channel_add_members($1, $2)", [room, [dana, sam]]);
    const root = await post(room, "Only for us", SAM);
    await reply(root, "and mine", DANA, { mentions: [{ id: sam, label: "Sam Reyes" }] });
    await as(SAM, () => react(root.id, "🎉", true));
    got(await saveForLater(root.id, "in_progress"));
    expect(await threadPage(root.id)).not.toBeNull();
    await server("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, dana]);
    expect(await threadPage(root.id)).toBeNull();
    expect(await placeOf(room, root.id)).toBeNull();
    expect((await followedThreads()).threads.some((t) => t.rootId === root.id)).toBe(false);
    expect((await activityFeed()).items.some((i) => i.message.channelId === room)).toBe(false);
    expect((await savedForLater()).items.some((i) => i.message.channelId === room)).toBe(false);
  });
});

describe("Activity", () => {
  it("is mentions, replies, reactions and due reminders, unread until it's looked at", async () => {
    await seeActivity();
    expect(await badges()).toMatchObject({ activity: 0, more: false });
    const mine = await post(general, "Can someone cover the 2:30?");
    const answer = await reply(mine, "I can", SAM);
    expect(await badges()).toMatchObject({ activity: 0, more: true });
    const mention = await post(general, "@Dana Okafor see above", PRIYA, [{ id: dana, label: "Dana Okafor" }]);
    await as(PRIYA, () => react(mine.id, "👍", true));
    await as(SAM, () => react(mine.id, "🙏", true));
    got(await remindMe(answer.id, new Date(Date.now() + 60_000).toISOString()));
    expect((await activityFeed()).items.some((i) => i.kind === "reminder" && i.message.id === answer.id)).toBe(false);
    await server("update public.saved_messages set remind_at = now() where message_id = $1", [answer.id]);
    const { items, authors } = await activityFeed();
    const about = items.filter((i) => [mine.id, answer.id, mention.id].includes(i.message.id));
    expect(about.map((i) => [i.kind, i.message.id, i.unread, i.where])).toEqual([
      ["reaction", mine.id, true, "#firm-general"],
      ["reminder", answer.id, true, "#firm-general"],
      ["mention", mention.id, true, "#firm-general"],
      ["thread", answer.id, true, "#firm-general"],
    ].sort((x, y) => items.findIndex((i) => i.kind === x[0] && i.message.id === x[1]) - items.findIndex((i) => i.kind === y[0] && i.message.id === y[1])));
    expect(about.find((i) => i.kind === "reaction")).toMatchObject({ who: [sam, priya], emoji: ["🙏", "👍"] });
    expect(authors.map((a) => a.id)).toEqual(expect.arrayContaining([sam, priya]));
    // A number for what's said to you, a dot for the rest.
    expect(await badges()).toMatchObject({ activity: 2, more: true, due: 1 });
    await seeActivity();
    expect(await badges()).toMatchObject({ activity: 0, more: false, due: 1 });
    expect((await activityFeed()).items.filter((i) => about.some((x) => x.message.id === i.message.id)).every((i) => !i.unread)).toBe(true);
  });

  it("a reply that mentions you is a mention, once, and one you've read isn't news", async () => {
    await seeActivity();
    const root = await post(general, "Notes from today");
    const m = await reply(root, "@Dana Okafor one more thing", SAM, { mentions: [{ id: dana, label: "Dana Okafor" }] });
    expect((await activityFeed()).items.filter((i) => i.message.id === m.id).map((i) => [i.kind, i.unread])).toEqual([["mention", true]]);
    await readThread(m.id);
    expect((await activityFeed()).items.find((i) => i.message.id === m.id)).toMatchObject({ unread: false });
    expect(await badges()).toMatchObject({ activity: 0, more: false });
    got(await markUnread(m.id, true));
    expect((await activityFeed()).items.find((i) => i.message.id === m.id)).toMatchObject({ unread: true });
    await readThread(m.id);
  });
});

describe("Later", () => {
  it("holds what was saved in the state it's in, and says so on the message", async () => {
    const m = await post(general, "Call the clerk", SAM);
    expect(got(await saveForLater(m.id, "in_progress")).saved).toEqual({ remindAt: null });
    const at = new Date(Date.now() + 3_600_000).toISOString();
    expect(Date.parse(got(await remindMe(m.id, at)).saved!.remindAt!)).toBe(Date.parse(at));
    expect((await savedForLater()).items.find((i) => i.message.id === m.id)).toMatchObject({ state: "in_progress", where: "#firm-general" });
    expect(got(await saveForLater(m.id, "completed")).saved).toBeNull();
    expect((await savedForLater()).items.find((i) => i.message.id === m.id)).toMatchObject({ state: "completed", remindAt: null });
    got(await saveForLater(m.id, null));
    expect((await savedForLater()).items.some((i) => i.message.id === m.id)).toBe(false);
    expect(await remindMe(m.id, new Date(Date.now() - 60_000).toISOString())).toEqual({ ok: false, error: "Pick a time from now to a year ahead." });
  });
});

describe("people", () => {
  it("a direct message opens once, and lists its latest words", async () => {
    expect(got(await openDirect([sam]))).toBe(SEED_CHANNELS.danaSam);
    const group = got(await openDirect([priya, sam]));
    expect(group).toBe(SEED_CHANNELS.group);
    const notes = got(await openDirect([]));
    const note = await post(notes, "Buy stamps");
    await reply(note, "a reply in the notes");
    const list = await directMessages();
    expect(list[0]).toMatchObject({ id: notes, label: "Dana Okafor (you)", peerId: null, last: { text: "Buy stamps", authorId: dana, files: 0 } });
    expect(list.find((d) => d.id === SEED_CHANNELS.danaSam)).toMatchObject({ label: "Sam Reyes", peerId: sam });
    expect(list.find((d) => d.id === group)).toMatchObject({ label: "Priya Natarajan, Sam Reyes", peerId: null });
    expect(await openDirect(Array(9).fill(sam))).toMatchObject({ ok: false });
  });

  it("a group has one name, in the sidebar, at its top and in the list, whoever joined first", async () => {
    const name = "Priya Natarajan, Sam Reyes";
    expect((await channelView(SEED_CHANNELS.group))?.title).toBe(name);
    expect((await messagesSidebar()).direct.find((r) => r.id === SEED_CHANNELS.group)?.label).toBe(name);
    expect((await directMessages()).find((r) => r.id === SEED_CHANNELS.group)?.label).toBe(name);
  });

  it("a conversation keeps the name of someone who left, and no one takes it for their notes", async () => {
    const [pat, sams] = [randomUUID(), got(await as(SAM, () => openDirect([])))];
    await server("insert into auth.users (id, email) values ($1, 'pat@example.com')", [pat]);
    await server("update public.profiles set display_name = 'Pat Quinn' where id = $1", [pat]);
    await server("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'member')", [SEED.firmId, pat]);
    const names = async (id: string) =>
      as(SAM, async () => {
        const m = await post(id, "Between us", SAM);
        got(await remindMe(m.id, new Date(Date.now() + 60_000).toISOString()));
        return [
          (await channelView(id))!.title,
          (await messagesSidebar()).direct.find((r) => r.id === id)!.label,
          (await directMessages()).find((r) => r.id === id)!.label,
          (await savedForLater()).items.find((i) => i.message.id === m.id)!.where,
        ];
      });
    const [two, three] = await as(SAM, async () => [got(await openDirect([pat])), got(await openDirect([pat, priya]))]);
    expect(await names(two)).toEqual(Array(4).fill("Pat Quinn"));
    await server("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [SEED.firmId, pat]);
    // Whoever has left may be a name no longer shared with the firm.
    const gone = new Set([...(await names(two)), ...(await names(three)).map((n) => n.replace("Priya Natarajan", "").replace(/^, |, $/, ""))]);
    expect([...gone]).toEqual([expect.stringMatching(/^(Pat Quinn|Former member)$/)]);
    expect(await as(SAM, async () => (await messagesSidebar()).direct.filter((r) => r.label.endsWith("(you)")).map((r) => r.id))).toEqual([sams]);
  });

  it("a card shows the matters its reader may open", async () => {
    expect((await personCard(sam))!.matters.map((m) => m.id)).toContain(SEED.matters.ridgewayAcquisition);
    const seen = await as(PRIYA, () => personCard(sam));
    expect(seen).toMatchObject({ name: "Sam Reyes", role: "Attorney" });
    expect(seen!.matters.map((m) => m.id)).toContain(SEED.matters.contractDispute);
    expect(seen!.matters.map((m) => m.id)).not.toContain(SEED.matters.ridgewayAcquisition);
    expect(await personCard(randomUUID())).toBeNull();
  });
});

describe("tasks from messages", () => {
  const seenOf = (m: { createdAt: string; editedAt: string | null }) => m.editedAt ?? m.createdAt;

  it("go on the channel's matter, once, for someone who can open it", async () => {
    const dispute = await channelOf("matter_id", SEED.matters.contractDispute);
    const m = await post(dispute, "Can you take 5.1?", SAM);
    const options = got(await loadTaskOptions(m.id));
    expect(options.record).toEqual({ kind: "matter", label: "Bellhaven contract dispute" });
    expect(options.people.map((p) => p.name)).toEqual(["Dana Okafor", "Priya Natarajan", "Sam Reyes"]);
    const task = { id: randomUUID(), title: "  Redline 5.1 ", ownerId: priya, dueAt: "2027-01-08T14:00:00.000Z" };
    const made = got(await makeTask(m.id, seenOf(m), task));
    expect(made.tasks).toMatchObject([{ id: task.id, title: "Redline 5.1", ownerId: priya, doneAt: null }]);
    expect(got(await makeTask(m.id, seenOf(m), { ...task, title: "Redline 5.1 and 5.2" })).tasks).toMatchObject([{ title: "Redline 5.1 and 5.2" }]);
    expect(got(await makeTask(m.id, seenOf(m), task)).tasks).toMatchObject([{ title: "Redline 5.1" }]);
    expect(await server("select matter_id, client_id, created_by from public.tasks where id = $1", [task.id])).toEqual([{ matter_id: SEED.matters.contractDispute, client_id: SEED.clients.bellhaven, created_by: dana }]);
    expect(got(await loadTaskOptions(m.id)).open.some((t) => t.id === task.id)).toBe(false);
    // The thread hears of it once, in words that name nothing.
    const told = got(await shareTask(m.id, task.id, randomUUID()));
    expect(told).toMatchObject({ threadParentId: m.id, bodyText: "Linked a task to this message.", tasks: [{ id: task.id }] });
    expect(got(await shareTask(m.id, task.id, randomUUID())).id).toBe(told.id);
  });

  it("are refused, and nothing is made, for an edited message, an owner behind the wall or a direct message", async () => {
    const ridgeway = await channelOf("matter_id", SEED.matters.ridgewayAcquisition);
    const m = await post(ridgeway, "List the material contracts", SAM);
    const count = async () => (await server<{ n: number }>("select count(*)::int as n from public.tasks"))[0]!.n;
    const before = await count();
    const task = (ownerId: string) => ({ id: randomUUID(), title: "List the contracts", ownerId, dueAt: null });
    expect(await makeTask(m.id, seenOf(m), task(priya))).toEqual({ ok: false, error: "The owner can't open this task's client or matter. Pick someone who can." });
    await as(SAM, () => editMessage(m.id, typed("List the material contracts by Friday")));
    expect(await makeTask(m.id, seenOf(m), task(sam))).toEqual({ ok: false, error: "This message was edited. Read it again, then link the task." });
    const dm = await post(SEED_CHANNELS.danaSam, "Just between us");
    expect((await loadTaskOptions(dm.id)).ok).toBe(false);
    expect(await makeTask(dm.id, seenOf(dm), task(sam))).toEqual({ ok: false, error: "A direct message can't be linked to a task." });
    expect(await count()).toBe(before);
  });

  it("aren't told to a channel where someone couldn't open them", async () => {
    const [task] = await server<{ id: string }>("insert into public.tasks (workspace_id, title, assignee_id, matter_id, created_by) values ($1, 'Closing checklist', $2, $3, $2) returning id", [SEED.firmId, dana, SEED.matters.ridgewayAcquisition]);
    const m = await post(general, "Who has the checklist?");
    expect(got(await linkTask(m.id, seenOf(m), task!.id)).tasks).toMatchObject([{ title: "Closing checklist" }]);
    expect(await shareTask(m.id, task!.id, randomUUID())).toEqual({ ok: false, error: "1 person who reads this channel can't open the task, so nothing was posted." });
    // Priya, behind the wall, sees the message and no task.
    expect((await as(PRIYA, () => messagesBefore(general, null))).messages.find((x) => x.id === m.id)).toMatchObject({ tasks: [], replyCount: 0 });
  });
});

describe("the live stream", () => {
  it("brings replies, a linked task's changes, reactions to you, due reminders and statuses", async () => {
    const root = await post(general, "Live from here");
    const [task] = await server<{ id: string }>("insert into public.tasks (workspace_id, title, assignee_id, created_by) values ($1, 'Send the letter', $2, $2) returning id", [SEED.firmId, dana]);
    got(await linkTask(root.id, root.createdAt, task!.id));
    const kept = await post(general, "Remember this", SAM);
    got(await remindMe(kept.id, new Date(Date.now() + 60_000).toISOString()));
    await server("update public.saved_messages set remind_at = now() - interval '1 second' where message_id = $1", [kept.id]);
    got(await as(SAM, () => setStatus({ emoji: "🏛️", text: "In court", clearsAt: null })));
    got(await as(PRIYA, () => setAway(true)));
    let answer = "";
    const { first, after } = await live(
      [general],
      async () => {
        answer = (await reply(root, "Heard", SAM)).id;
        await server("update public.tasks set completed_at = now() where id = $1", [task!.id]);
      },
      (e) => messagesIn(e).some((m) => m.id === answer) && messagesIn(e).some((m) => m.id === root.id && m.tasks?.[0]?.doneAt) && e.some((x) => x.event === "activity"),
    );
    expect(messagesIn(after).find((m) => m.id === answer)).toMatchObject({ threadParentId: root.id, alsoInChannel: false });
    // A reply kept to its thread counts on the badges, though its conversation is open.
    expect(after.filter((e) => e.event === "activity").map((e) => e.data)).toEqual([{ channels: [general] }]);
    expect(first.find((e) => e.event === "reminder")!.data).toEqual({ reminders: expect.arrayContaining([expect.objectContaining({ id: kept.id, channelId: general, author: "Sam Reyes", where: "#firm-general" })]) });
    expect(JSON.stringify(first.filter((e) => e.event === "reminder"))).not.toContain("Remember this");
    const people = (first.find((e) => e.event === "presence")!.data as { people: { id: string }[] }).people;
    expect(people.find((p) => p.id === sam)).toMatchObject({ emoji: "🏛️", text: "In court", clearsAt: null });
    expect(people.find((p) => p.id === priya)).toMatchObject({ state: "away", away: true });

    // A status that has cleared leaves no time behind, or the next one would be saved with it.
    await server("update public.member_status set clears_at = now() - interval '1 minute' where user_id = $1", [sam]);
    const cleared = (await live([], async () => undefined, () => true)).first.find((e) => e.event === "presence")!.data as { people: { id: string }[] };
    expect(cleared.people.find((p) => p.id === sam)).toMatchObject({ emoji: null, text: null, clearsAt: null });

    const reacted = (await live([], () => as(PRIYA, () => react(root.id, "👀", true)), (e) => e.some((x) => x.event === "activity"))).after;
    expect(reacted.filter((e) => e.event === "activity").map((e) => e.data)).toEqual([{ channels: [general] }]);
    expect(messagesIn(reacted)).toEqual([]);
  }, 40_000);

  it("tells someone who reads a channel without being in it of a mention, and of replies in a thread they follow", async () => {
    const dispute = await channelOf("matter_id", SEED.matters.contractDispute);
    await server("delete from public.channel_members where channel_id = $1 and user_id = $2", [dispute, priya]);
    await as(PRIYA, () => seeActivity());
    const told = (then: () => Promise<unknown>) => live([], then, (e) => e.some((x) => x.event === "activity"), PRIYA);
    const isTold = [expect.objectContaining({ event: "activity", data: { channels: [dispute] } })];
    let root!: { id: string; channelId: string };
    expect((await told(async () => (root = await post(dispute, "@Priya Natarajan can you take this?", SAM, [{ id: priya, label: "Priya Natarajan" }])))).after).toEqual(expect.arrayContaining(isTold));
    expect((await told(() => reply(root, "It's due Friday"))).after).toEqual(expect.arrayContaining(isTold));
    expect(await as(PRIYA, () => badges())).toMatchObject({ activity: 1, threads: 1 });
    expect(await server("select 1 from public.channel_members where channel_id = $1 and user_id = $2", [dispute, priya])).toEqual([]);
    const [m] = (await as(PRIYA, () => messagesBefore(dispute, null))).messages.slice(-1);
    expect(await as(PRIYA, () => markUnread(m!.id, false))).toEqual({ ok: false, error: "You're not in this channel yet, so nothing in it counts as unread. Post in it to join." });
  }, 60_000);
});
