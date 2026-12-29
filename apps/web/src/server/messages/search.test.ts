import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Search as the seeded firm's people. */

let db: SpectorDb | null = null;
const person = (id: string, firmId: string, name: string, role = "Attorney") => ({ userId: id, firmId, firmName: "A firm", role, name, email: `${id}@example.com` });
const DANA = person(SEED.people.dana, SEED.firmId, "Dana Okafor", "owner");
const SAM = person(SEED.people.sam, SEED.firmId, "Sam Reyes");
const PRIYA = person(SEED.people.priya, SEED.firmId, "Priya Natarajan");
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

const { postMessage } = await import("./actions");
const { openDirect } = await import("./people-actions");
const { search, searchNames } = await import("./search");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
let dir: string;
const server = async <T>(sql: string, params: unknown[] = []) => (await db!.asServer((q) => q.query<T & Record<string, unknown>>(sql, params))).rows as T[];
const got = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const typed = (text: string) => ({ text, mentions: [] });
const post = (channel: string, text: string, who = DANA, reply?: string) => as(who, async () => got(await postMessage(channel, typed(text), randomUUID(), [], reply ? { to: reply, alsoInChannel: false } : null)));
const look = async (text: string, tab: Parameters<typeof search>[1] = "messages", sort: Parameters<typeof search>[2] = "relevant", skip = 0) => {
  const r = await search(text, tab, sort, skip);
  if (r.state !== "found") throw new Error(r.state);
  return r.found;
};
const channelOf = async (column: "matter_id" | "client_id", id: string) => (await server<{ id: string }>(`select id from public.channels where ${column} = $1`, [id]))[0]!.id;

let general: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-search-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  general = (await server<{ id: string }>("select id from public.channels where workspace_id = $1 and kind = 'general'", [SEED.firmId]))[0]!.id;
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  me = DANA;
});

describe("searching", () => {
  it("finds a reply with its thread, counts every tab, and gives a page at a time", async () => {
    const root = await post(general, "Who has the walrus file?");
    const reply = await post(general, "The walrus is with me", SAM, root.id);
    for (let i = 0; i < 21; i++) await post(general, `walrus number ${i}`);
    const first = await look("walrus", "messages", "newest");
    expect([first.messages.length, first.counts]).toEqual([20, { messages: 23, files: 0, channels: 0, people: 0 }]);
    const rest = await look("walrus", "messages", "newest", 20);
    expect(rest.messages.map((m) => m.id)).toEqual([expect.any(String), reply.id, root.id]);
    expect(rest.messages.slice(1)).toMatchObject([{ inThread: true, replies: 0 }, { inThread: false, replies: 1 }]);
    // Past the end there's nothing, and the count still says how many.
    expect(await look("walrus", "messages", "newest", 40)).toMatchObject({ messages: [], counts: { messages: 23 } });
  }, 60_000);

  it("reads the names in it: a channel, a person, yourself, and one nobody has", async () => {
    const said = await post(general, "Osprey from Sam", SAM);
    const mine = await post(general, "Osprey from Dana");
    const only = async (text: string) => (await look(text, "messages", "newest")).messages.map((m) => m.id);
    expect(await only("osprey")).toEqual([mine.id, said.id]);
    expect(await only('osprey from:"Sam Reyes"')).toEqual([said.id]);
    expect(await only("osprey from:sam")).toEqual([said.id]);
    expect(await only("osprey from:me")).toEqual([mine.id]);
    expect(await only("osprey -from:me")).toEqual([said.id]);
    expect(await only("osprey in:#firm-general from:sam from:me")).toEqual([mine.id, said.id]);
    expect(await look("osprey in:#nowhere from:Nobody")).toMatchObject({ messages: [], unknown: [{ key: "in", value: "nowhere" }, { key: "from", value: "Nobody" }] });
  }, 60_000);

  it("in: tells a channel from a person's direct messages", async () => {
    const dm = got(await openDirect([SEED.people.sam]));
    const notes = got(await openDirect([]));
    const toSam = await post(dm, "Heron, between us");
    const toMe = await post(notes, "Heron, note to self");
    const inFirm = await post(general, "Heron for everyone");
    const only = async (text: string) => (await look(text, "messages", "newest")).messages.map((m) => [m.id, m.where]);
    expect(await only("heron")).toEqual([[inFirm.id, "#firm-general"], [toMe.id, "You"], [toSam.id, "Sam Reyes"]]);
    expect(await only('heron in:"@Sam Reyes"')).toEqual([[toSam.id, "Sam Reyes"]]);
    expect(await only("heron in:me")).toEqual([[toMe.id, "You"]]);
    expect(await only("heron in:#sam")).toEqual([]);
    // A channel by all of its name, in either case, or by the start of a word in it; and a person by theirs.
    for (const value of ["#firm-general", "Firm-General", "firm", "#general"]) expect(await only(`heron in:${value}`)).toEqual([[inFirm.id, "#firm-general"]]);
    for (const value of ["sam", "@sam"]) expect(await only(`heron in:${value}`)).toEqual([[toSam.id, "Sam Reyes"]]);
    expect(await only("heron -in:#firm-general -in:me")).toEqual([[toSam.id, "Sam Reyes"]]);
    expect(await only("heron to:sam")).toEqual([[toSam.id, "Sam Reyes"]]);
    // Nobody else's search has any of it, not even as a count.
    expect(await as(PRIYA, () => look("heron"))).toMatchObject({ messages: [{ id: inFirm.id }], counts: { messages: 1 } });
  }, 60_000);

  it("keeps a walled matter's channel out of every tab", async () => {
    const ridgeway = await channelOf("matter_id", SEED.matters.ridgewayAcquisition);
    await post(ridgeway, "Cormorant at the Ridgeway site");
    expect((await look("cormorant")).counts.messages).toBe(1);
    expect((await look("ridgeway", "channels")).channels.map((c) => c.id)).toContain(ridgeway);
    await as(PRIYA, async () => {
      expect((await look("cormorant")).counts).toEqual({ messages: 0, files: 0, channels: 0, people: 0 });
      expect((await look("ridgeway", "channels")).channels.map((c) => c.id)).not.toContain(ridgeway);
      const named = await look("cormorant in:#ridgeway");
      expect(named.messages).toEqual([]);
      expect((await searchNames()).channels.map((c) => c.id)).not.toContain(ridgeway);
    });
  }, 60_000);

  it("finds channels and people by their names, a channel by its client too", async () => {
    const people = await look("priya", "people");
    expect(people.people).toMatchObject([{ id: SEED.people.priya, name: "Priya Natarajan", marks: [[0, 5]] }]);
    expect(people.counts).toMatchObject({ people: 1, channels: 0 });
    const channels = await look("general", "channels");
    expect(channels.channels).toMatchObject([{ id: general, name: "firm-general", kind: "general", archived: false, members: 3, marks: [[5, 12]] }]);
    const bellhaven = (await look("bellhaven", "channels")).channels.map((c) => c.id);
    expect(bellhaven).toContain(await channelOf("client_id", SEED.clients.bellhaven));
    expect(bellhaven).toContain(await channelOf("matter_id", SEED.matters.contractDispute));
    // What else is asked is about messages: a name alone finds the channel.
    expect((await look("from:sam", "channels")).channels).toEqual([]);
  }, 60_000);

  it("looks for nothing until there's something to look for", async () => {
    for (const empty of ["", "   ", "from:", "-draft", "👍"]) expect(await search(empty, "messages", "relevant")).toEqual({ state: "empty" });
  });

  it("offers everyone, you too, and the channels you can see", async () => {
    const names = await searchNames();
    expect(names.people.map((p) => p.name)).toEqual(expect.arrayContaining(["Dana Okafor", "Sam Reyes"]));
    expect(names.channels).toContainEqual({ id: general, name: "firm-general", archived: false });
  });
});
