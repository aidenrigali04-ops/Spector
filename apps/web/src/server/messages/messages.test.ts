import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Messages' reads and writes against the seeded firm: what's stored is what was typed, files are sent only once they
 * have arrived, and Messages keeps working on a database that hasn't got the composer's migration yet.
 */

let db: SpectorDb | null = null;
const member = (key: keyof typeof SEED.people, name: string) => ({
  userId: SEED.people[key],
  firmId: SEED.firmId,
  firmName: SEED.firmName,
  role: "owner",
  name,
  email: `${key}@example.com`,
});
const DANA = member("dana", "Dana Okafor");
const SAM = member("sam", "Sam Reyes");
let me = DANA;

/** The file store, in memory: what has arrived at each path. */
const stored = new Map<string, { size: number; mime: string | null }>();
let removing: () => Promise<void> = async () => {};
const store = {
  signUpload: async (path: string) => {
    // Another read of the database: it would wait for ever if the upload's transaction were still open.
    await db!.asServer((q) => q.query("select 1"));
    return `/put/${path}`;
  },
  signRead: async (path: string) => `/get/${path}`,
  arrived: async (path: string) => stored.get(path) ?? null,
  remove: async (paths: string[]) => {
    await removing();
    for (const p of paths) stored.delete(p);
  },
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void afterwards.push(work) }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => me, requireMember: async () => me }));
vi.mock("@/lib/message-file-storage", () => ({ messageFileStore: () => store }));
const afterwards: (() => Promise<void>)[] = [];

const { deleteMessage, discardUploads, editMessage, postMessage, saveDraft, scheduleMessage, startUploads, unscheduleMessage } = await import("./actions");
const { messagesAround, messagesBefore } = await import("./history");
const { composerData, draftsAndSent } = await import("./panels");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
const TABLES = ["message_reactions", "message_pins", "message_drafts", "scheduled_messages", "message_files"];
let dir: string;
let general: string;
const server = async <T>(sql: string, params: unknown[] = []) => (await db!.asServer((q) => q.query<T & Record<string, unknown>>(sql, params))).rows as T[];
const typed = (text: string, mentions: { id: string; label: string }[] = []) => ({ text, mentions });
const sent = async (text: string, mentions: { id: string; label: string }[] = []) => {
  const r = await postMessage(general, typed(text, mentions), randomUUID());
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-messages-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  general = (await server<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [SEED.firmId]))[0]!.id;
  // Before the composer's migration: none of its tables, nor its trigger.
  for (const t of TABLES) await server(`alter table public.${t} rename to later_${t}`);
  await server("alter table public.channel_messages disable trigger channel_messages_unpin_deleted");
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  me = DANA;
  removing = async () => {};
});

describe("in the minutes before the composer's migration runs", () => {
  it("conversations open, and messages are sent, edited and deleted", async () => {
    const m = await sent("still *here*");
    expect(m).toMatchObject({ bodyText: "still here" });
    expect(await editMessage(m.id, typed("still here, edited"))).toMatchObject({ ok: true, data: { bodyText: "still here, edited" } });
    expect((await messagesBefore(general, null)).messages.at(-1)).toMatchObject({ id: m.id, bodyText: "still here, edited" });
    expect((await messagesAround(general, m.id))?.messages.at(-1)?.id).toBe(m.id);
    expect(await composerData(general)).toMatchObject({ draft: null });
    expect(await draftsAndSent()).toMatchObject({ drafts: [], scheduled: [] });
    await saveDraft(general, typed("not kept yet"));
    expect(await deleteMessage(m.id)).toEqual({ ok: true, data: null });
  });

  it("and pick the composer up when it has, with no restart", async () => {
    for (const t of TABLES) await server(`alter table public.later_${t} rename to ${t}`);
    await server("alter table public.channel_messages enable trigger channel_messages_unpin_deleted");
    expect(await sent("now with the rest")).toMatchObject({ reactions: [], pinned: false, files: [] });
  });
});

describe("what's stored is what was typed", () => {
  it("the body, its plain text, and the firm's own people by the name they have now", async () => {
    const stranger = { id: randomUUID(), label: "Nobody" };
    const m = await sent("*Filed* today, see `Ex. A`\n- @Sam R and @Nobody", [{ id: SAM.userId, label: "Sam R" }, stranger]);
    expect(m.bodyText).toBe("Filed today, see Ex. A\n• @Sam Reyes and @Nobody");
    expect(m.body.content[1]).toEqual({
      type: "bulletList",
      content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "mention", attrs: { id: SAM.userId, label: "Sam Reyes" } }, { type: "text", text: " and @Nobody" }] }] }],
    });
    const mentioned = () => server<{ member_id: string }>("select member_id from public.message_mentions where message_id = $1", [m.id]);
    expect(await mentioned()).toEqual([{ member_id: SAM.userId }]);
    const edited = await editMessage(m.id, typed("_Nobody_ in it"));
    expect(edited).toMatchObject({ ok: true, data: { bodyText: "Nobody in it" } });
    expect(await mentioned()).toEqual([]);
  });

  it("nothing else: a finished body, or no text, is refused", async () => {
    for (const bad of [{ type: "doc", content: [] }, null, { text: "hi" }, { text: 5, mentions: [] }, typed("   ")])
      expect((await postMessage(general, bad as never, randomUUID())).ok).toBe(false);
    expect(await postMessage(general, typed("x".repeat(40_001)), randomUUID())).toEqual({ ok: false, error: "Messages can be up to 40,000 characters." });
    expect(await postMessage(general, typed("> "), randomUUID())).toEqual({ ok: false, error: "A message can't be empty." });
  });

  it("two people by one name are told apart by their emails", async () => {
    const { people: everyone } = await composerData(general);
    expect(everyone.every((p) => p.hint === null)).toBe(true);
    // The list is of whom to mention: yourself last.
    expect(everyone.map((p) => p.id).indexOf(SEED.people.dana)).toBe(everyone.length - 1);
    await server("update public.profiles set display_name = 'Sam Reyes' where id = $1", [SEED.people.priya]);
    try {
      const people = (await composerData(general)).people.filter((p) => p.label === "Sam Reyes");
      expect(people).toHaveLength(2);
      expect(new Set(people.map((p) => p.hint)).size).toBe(2);
      expect(people.every((p) => p.hint?.includes("@"))).toBe(true);
    } finally {
      await server("update public.profiles set display_name = 'Priya Natarajan' where id = $1", [SEED.people.priya]);
    }
  });
});

describe("drafts", () => {
  const draft = async () => (await composerData(general)).draft;

  it("go with the message they became, even when the composer's own word of it was lost", async () => {
    await saveDraft(general, typed("half a *thought*"));
    expect(await draft()).toEqual(typed("half a *thought*"));
    await sent("something else");
    expect(await draft()).toEqual(typed("half a *thought*"));
    await sent("half a *thought*");
    expect(await draft()).toBeNull();
  });
});

describe("scheduled messages", () => {
  it("in a conversation that has closed to you stay on the list, unnamed, and can be canceled", async () => {
    const room = (await server<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'private', 'trial-team', $2) returning id", [SEED.firmId, SAM.userId]))[0]!.id;
    await server("select private.channel_add_members($1, $2)", [room, [DANA.userId, SAM.userId]]);
    const later = typed("the *numbers* at nine");
    await saveDraft(room, later);
    const r = await scheduleMessage(room, later, new Date(Date.now() + 3_600_000).toISOString());
    expect(r).toMatchObject({ ok: true, data: { bodyText: "the numbers at nine" } });
    expect((await composerData(room)).draft).toBeNull();
    expect((await draftsAndSent()).scheduled).toMatchObject([{ channelId: room, where: "#trial-team", text: "the numbers at nine", failure: null }]);
    await server("delete from public.channel_members where channel_id = $1 and user_id = $2", [room, DANA.userId]);
    const [left] = (await draftsAndSent()).scheduled;
    expect(left).toMatchObject({ channelId: null, where: "A conversation no longer open to you", text: "the numbers at nine" });
    expect(await unscheduleMessage(left!.id)).toEqual({ ok: true, data: null });
    expect((await draftsAndSent()).scheduled).toEqual([]);
  });
});

describe("files", () => {
  const start = async (name: string, mime = "application/pdf", size = 10) => {
    const r = await startUploads(general, [{ name, mime, size, width: null, height: null }]);
    if (!r.ok) throw new Error(r.error);
    return { ...r.data[0]!, path: r.data[0]!.uploadUrl.slice("/put/".length) };
  };
  const send = (ids: string[], text = "") => postMessage(general, typed(text), randomUUID(), ids);
  const rows = (id: string) => server("select 1 from public.message_files where id = $1", [id]);

  it("are sent once they have arrived as they were declared", async () => {
    const f = await start("exhibit.pdf");
    const unfinished = { ok: false, error: "A file didn't finish uploading. Take it off and attach it again." };
    expect(await send([f.id])).toEqual(unfinished);
    stored.set(f.path, { size: 11, mime: "application/pdf" });
    expect(await send([f.id])).toEqual(unfinished);
    stored.set(f.path, { size: 10, mime: "text/html" });
    expect(await send([f.id])).toEqual(unfinished);
    stored.set(f.path, { size: 10, mime: "application/pdf" });
    expect(await send([f.id], "see *this*")).toMatchObject({ ok: true, data: { bodyText: "see this", files: [{ id: f.id, name: "exhibit.pdf" }] } });
  });

  it("can't be sent by anyone but who attached them", async () => {
    const f = await start("mine.pdf");
    stored.set(f.path, { size: 10, mime: null });
    me = SAM;
    expect(await send([f.id])).toEqual({ ok: false, error: "A file isn't ready to send." });
    me = DANA;
    expect((await send([f.id])).ok).toBe(true);
  });

  it("taken off are removed, row and stored file together or neither", async () => {
    const f = await start("wrong-client.pdf");
    stored.set(f.path, { size: 10, mime: null });
    removing = async () => {
      throw new Error("Storage is down.");
    };
    await discardUploads([f.id]);
    expect([await rows(f.id), stored.has(f.path)]).toEqual([[{ "?column?": 1 }], true]);
    removing = async () => {};
    me = SAM;
    await discardUploads([f.id]);
    expect(stored.has(f.path)).toBe(true);
    me = DANA;
    await discardUploads([f.id]);
    expect([await rows(f.id), stored.has(f.path)]).toEqual([[], false]);
  });

  it("left behind a week ago go with the next one attached", async () => {
    const old = await start("left-behind.pdf");
    stored.set(old.path, { size: 10, mime: null });
    await server("update public.message_files set created_at = now() - interval '8 days' where id = $1", [old.id]);
    afterwards.length = 0;
    const next = await start("today.pdf");
    expect(afterwards).toHaveLength(1);
    await afterwards[0]!();
    expect([await rows(old.id), stored.has(old.path)]).toEqual([[], false]);
    expect(await rows(next.id)).toHaveLength(1);
  });
});
