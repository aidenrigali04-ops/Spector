import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Messages' reads and writes against the seeded firm: what's stored is what was typed, and files are sent only once
 * they have arrived. Threads and what came with them are in threads.test.ts.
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
let me: typeof DANA | null = DANA;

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

const { discardUploads, editMessage, placesOf, postMessage, saveDraft, scheduleMessage, startUploads, unscheduleMessage } = await import("./actions");
const { composerData, draftsAndSent } = await import("./panels");
const { POST } = await import("@/app/api/messages/post/route");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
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
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  me = DANA;
  removing = async () => {};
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

describe("a message from the browser", () => {
  const body = (extra: Record<string, unknown> = {}) => ({ from: DANA.userId, channel: general, typed: typed("Filed today."), clientMsgId: randomUUID(), files: [], reply: null, ...extra });
  const send = async (what: unknown, headers: Record<string, string> = {}) => {
    const res = await POST(new Request("https://spector.example/api/messages/post", { method: "POST", headers: { "content-type": "application/json", host: "spector.example", ...headers }, body: typeof what === "string" ? what : JSON.stringify(what) }));
    return { status: res.status, said: (await res.json()) as { ok: boolean; data?: { id: string; bodyText: string }; error?: string } };
  };

  it("is stored once, however often it's sent", async () => {
    const m = body();
    const first = await send(m);
    expect(first).toMatchObject({ status: 200, said: { ok: true, data: { bodyText: "Filed today." } } });
    expect((await send(m)).said.data!.id).toBe(first.said.data!.id);
  });

  it("is refused for good when the message is what's wrong", async () => {
    expect(await send(body({ typed: typed("  ") }))).toEqual({ status: 200, said: { ok: false, error: "A message can't be empty." } });
    expect((await send(body({ typed: undefined }))).said.ok).toBe(false);
    expect((await send(body({ channel: "nowhere", files: "f1" }))).said.ok).toBe(false);
    expect((await send("{not json")).status).toBe(400);
  });

  it("is never stored as someone else's, nor from another site", async () => {
    const count = () => server<{ n: number }>("select count(*)::int as n from public.channel_messages").then((r) => r[0]!.n);
    const before = await count();
    // Sam signed in where Dana's message waits.
    me = SAM;
    expect((await send(body())).status).toBe(401);
    me = null;
    expect((await send(body())).status).toBe(401);
    me = DANA;
    expect((await send(body(), { origin: "https://evil.example" })).status).toBe(403);
    expect((await send(body(), { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await send(body(), { "content-type": "text/plain" })).status).toBe(415);
    expect(await count()).toBe(before);
  });

  it("is told to come back when the database is away, and apart from that when something broke", async () => {
    const held = db;
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing = (error: Error) => (db = { ...held!, asMember: async () => Promise.reject(error) } as unknown as SpectorDb);
    for (const code of ["CONNECTION_CLOSED", "ECONNREFUSED", "57P01"]) {
      failing(Object.assign(new Error("away"), { code }));
      for (const files of [[], [randomUUID()]]) expect(await send(body({ files }))).toMatchObject({ status: 503, said: { ok: false } });
    }
    expect(log).not.toHaveBeenCalled();
    failing(new TypeError("x is not a function"));
    expect(await send(body())).toMatchObject({ status: 500, said: { ok: false } });
    expect(log).toHaveBeenCalledTimes(1);
    db = held;
    expect((await send(body())).status).toBe(200);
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

describe("what a browser couldn't send", () => {
  it("is told where it was going, unless that has closed to its author", async () => {
    const [room] = await server<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by, archived_at) values ($1, 'private', 'old-room', $2, now()) returning id", [SEED.firmId, SAM.userId]);
    await server("select private.channel_add_members($1, $2)", [room!.id, [DANA.userId, SAM.userId]]);
    const ids = [general, room!.id, randomUUID(), "not an id"];
    expect(await placesOf(ids)).toEqual({ ok: true, data: { [general]: "#firm-general", [room!.id]: "#old-room" } });
    await server("delete from public.channel_members where channel_id = $1 and user_id = $2", [room!.id, DANA.userId]);
    expect(await placesOf(ids)).toEqual({ ok: true, data: { [general]: "#firm-general" } });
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
    // Storage doesn't answer: nothing is wrong with the message, so it waits.
    const { arrived } = store;
    store.arrived = async () => Promise.reject(new Error("fetch failed"));
    expect(await send([f.id])).toMatchObject({ ok: false, later: true });
    store.arrived = arrived;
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
