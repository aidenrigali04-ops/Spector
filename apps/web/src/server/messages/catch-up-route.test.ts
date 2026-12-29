import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { CatchUp } from "@spector/core/messages";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * Catch me up through its route (/api/messages/catch-up), against a local Postgres with the real migrations and the
 * seeded firm, answering from recordings: never a paid call. Dana has two new messages in the Bellhaven dispute's
 * channel and one from Priya in their direct message; Priya is walled off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
/** What the model was given, whichever recording answers. */
const prompts: string[] = [];
vi.mock("@spector/brain", async (importActual) => {
  const actual = await importActual<typeof import("@spector/brain")>();
  return {
    ...actual,
    messagesFixtureModel: () => {
      const model = actual.messagesFixtureModel();
      const generate = model.generate.bind(model);
      model.generate = (req) => {
        prompts.push(actual.userText(req.user));
        return generate(req);
      };
      return model;
    },
  };
});

const { POST } = await import("@/app/api/messages/catch-up/route");
const { unreadConversations } = await import("./unreads");

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;

let dir: string;
let people: Record<"dana" | "priya" | "sam", MemberRow>;
let channels: Record<"general" | "dispute" | "bellhaven" | "ridgeway", string>;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const idOf = async (words: string) => (await server<{ id: string }>("select id from public.channel_messages where body_text like $1 order by created_at limit 1", [`%${words}%`]))[0]!.id;
const ask = async (at: unknown = null, headers: Record<string, string> = { origin: ORIGIN }, body: unknown = { at }) => {
  const res = await POST(new Request(`${ORIGIN}/api/messages/catch-up`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Partial<Extract<CatchUp, { status: "read" }>> & { error?: string } };
};
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose = 'messages_catch_up'"))[0]!.n);
/** Each a second after the last, up to now: PGlite's clock counts in milliseconds, and two messages of one millisecond have no order. */
const inOrder = (ids: string[]) =>
  server("update public.channel_messages m set created_at = now() - make_interval(secs => cardinality($1::uuid[]) - array_position($1::uuid[], m.id)) where m.id = any ($1::uuid[])", [ids]);
const say = async (who: string, channel: string, text: string, thread: string | null = null, chip: object | null = null) =>
  (
    await server<{ id: string }>("insert into public.channel_messages (workspace_id, channel_id, author_id, body, body_text, thread_parent_id) values ($1, $2, $3, $4::jsonb, $5, $6) returning id", [
      SEED.firmId,
      channel,
      who,
      JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }, ...(chip ? [chip] : [])] }] }),
      text,
      thread,
    ])
  )[0]!.id;
const consent = (client: string, value: boolean | null) => server("update public.clients set ai_consent = $2 where id = $1", [client, value]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-catch-up-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), priya: await row(priya), sam: await row(sam) };
  const at = async (where: string, id: string | null = null) => (await server<{ id: string }>(`select id from public.channels where workspace_id = $1 and ${where}`, id ? [SEED.firmId, id] : [SEED.firmId]))[0]!.id;
  channels = {
    general: await at("kind = 'general'"),
    dispute: await at("matter_id = $2", SEED.matters.contractDispute),
    bellhaven: await at("client_id = $2", SEED.clients.bellhaven),
    ridgeway: await at("matter_id = $2", SEED.matters.ridgewayAcquisition),
  };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  prompts.length = 0;
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
});
afterEach(() => {
  member = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("tells what's new by conversation, says direct messages were left out, logs one call, and marks nothing read", async () => {
  as("dana");
  const state = () => server("select (select json_agg(x order by x.channel_id, x.user_id) from public.channel_members x) as members, (select count(*) from public.channel_messages) as said, (select count(*) from public.notifications) as told");
  const [was, before] = [await state(), await calls()];
  const { status, cache, body } = await ask();
  expect(status).toBe(200);
  expect(cache).toContain("no-store");
  expect(body).toMatchObject({ status: "read", leftOut: { direct: 1, declined: 0, further: false } });
  expect(body.places!.map((p) => ({ id: p.id, read: p.read, of: p.of, parts: p.points.map((x) => x.part) }))).toEqual([{ id: channels.dispute, read: 2, of: 2, parts: ["decided", "changed"] }]);
  expect(body.places![0]!.points[0]!.from.map((m) => m.id)).toEqual([await idOf("can you take 5.1"), await idOf("Redlines by Thursday")]);
  // Only what's new, and nothing of the direct message.
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).not.toContain("I'll read it tonight");
  expect(prompts[0]).not.toContain("engagement letter is back");
  expect(await state()).toEqual(was);
  expect(await calls()).toBe(before + 1);
  expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "messages_catch_up", memberId: dana, costUsd: 0, outcome: "ok" });
});

it("reads the conversations All unreads has, and nothing behind a wall", async () => {
  const [secret, card] = [await say(sam, channels.ridgeway, "The Ridgeway price is $4 million."), await say(sam, channels.general, "The office closes at 3 today.")];
  try {
    for (const who of ["dana", "priya"] as const) {
      as(who);
      const { body } = await ask();
      const shown = (await unreadConversations()).places.filter((p) => p.kind !== "dm" && p.kind !== "group_dm");
      expect(body.places!.map((p) => p.id).toSorted()).toEqual(shown.map((p) => p.id).toSorted());
      expect(body.places!.map((p) => p.id).includes(channels.ridgeway)).toBe(who === "dana");
    }
    expect(prompts[0]).toContain("$4 million");
    expect(prompts[1]).not.toContain("$4 million");
    expect(prompts[1]).toContain("closes at 3");
  } finally {
    await server("delete from public.channel_messages where id = any ($1::uuid[])", [[secret, card]]);
  }
});

it("reads what the person has answered since, in its thread too, and counts it as nothing new", async () => {
  const asked = await say(sam, channels.general, "Dana, can you send the holiday notice today?");
  const said = [asked, await say(dana, channels.general, "Sent, an hour ago.", asked)];
  await inOrder(said);
  as("dana");
  try {
    for (const at of [null, { channel: channels.general, since: asked }]) {
      const { body } = await ask(at);
      expect(prompts.at(-1)).toMatch(/n="(\d+)"[^>]*>Dana, can you send the holiday notice today\?<\/m>\n<m [^>]*thread="\1">Sent, an hour ago\./);
      expect(body.places!.find((p) => p.id === channels.general)).toMatchObject({ read: 1, of: 1 });
    }
  } finally {
    await server("delete from public.channel_messages where id = any ($1::uuid[])", [said.toReversed()]);
  }
});

it("reads an answer saved at the very moment of what it answers", async () => {
  const asked = await say(sam, channels.general, "Dana, can you send the holiday notice today?");
  const said = [asked, await say(dana, channels.general, "Sent, an hour ago.", asked)];
  await server("update public.channel_messages set created_at = date_trunc('second', now()) where id = any ($1::uuid[])", [said]);
  as("dana");
  try {
    for (const at of [null, { channel: channels.general, since: asked }]) {
      await ask(at);
      expect(prompts.at(-1)).toContain("Sent, an hour ago.");
    }
  } finally {
    await server("delete from public.channel_messages where id = any ($1::uuid[])", [said.toReversed()]);
  }
});

it("leaves out messages that name a client who declined AI use, in a channel that's about nobody", async () => {
  const chip = { type: "record", attrs: { kind: "matter", id: SEED.matters.contractDispute } };
  const said = [await say(sam, channels.general, "They'll take $90,000 on ", null, chip), await say(sam, channels.general, "The office closes at 3 today.")];
  as("dana");
  try {
    await consent(SEED.clients.bellhaven, false);
    const { body } = await ask();
    expect(body).toMatchObject({ places: [{ id: channels.general, read: 1, of: 1 }], leftOut: { messages: 1 } });
    expect(prompts[0]).toContain("closes at 3");
    expect(prompts[0]).not.toContain("$90,000");
  } finally {
    await consent(SEED.clients.bellhaven, null);
    await server("delete from public.channel_messages where id = any ($1::uuid[])", [said]);
  }
});

it("leaves out a client who declined AI use and says so, and reads nothing when there's nothing else", async () => {
  const card = await say(sam, channels.general, "The office closes at 3 today.");
  as("dana");
  try {
    await consent(SEED.clients.bellhaven, false);
    const { body } = await ask();
    expect(body).toMatchObject({ status: "read", places: [{ id: channels.general }], leftOut: { direct: 1, declined: 1 } });
    expect(prompts[0]).not.toContain("5.1");
    await server("delete from public.channel_messages where id = $1", [card]);
    const before = await calls();
    expect((await ask()).body).toEqual({ status: "nothing", leftOut: { direct: 1, declined: 1, messages: 0, further: false } });
    // In the channel itself, the answer is why.
    expect(await ask({ channel: channels.dispute, since: await idOf("can you take 5.1") })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    expect(await calls()).toBe(before);
    expect(prompts).toHaveLength(1);
  } finally {
    await consent(SEED.clients.bellhaven, null);
    await server("delete from public.channel_messages where id = $1", [card]);
  }
});

it("reads one channel from its New line on, read or not, without what stayed in a thread", async () => {
  as("sam");
  const { body } = await ask({ channel: channels.dispute, since: await idOf("I'll read it tonight") });
  expect(body).toMatchObject({ status: "read", places: [{ id: channels.dispute, read: 3, of: 3 }], leftOut: { direct: 0, declined: 0, further: false } });
  expect(prompts[0]).toContain("I'll read it tonight");
  expect(prompts[0]).not.toContain("sent their markup");
  expect(prompts[0]).not.toContain("narrower than our last draft");
  expect((await listWork(db, people.sam, { limit: 1 }))[0]).toMatchObject({ purpose: "messages_catch_up", matterId: SEED.matters.contractDispute });
});

it("calls a channel behind a wall, a direct message and one that isn't there the same", async () => {
  const before = await calls();
  as("priya");
  const walled = await ask({ channel: channels.ridgeway, since: await idOf("Diligence room opens Monday") });
  expect(walled.status).toBe(404);
  const [{ id: direct }] = (await server<{ id: string }>("select channel_id as id from public.channel_messages where body_text like '%engagement letter is back%'")) as [{ id: string }];
  expect(await ask({ channel: direct, since: await idOf("engagement letter is back") })).toEqual(walled);
  expect(await ask({ channel: randomUUID(), since: randomUUID() })).toEqual(walled);
  // Another channel's message is no line in this one.
  expect((await ask({ channel: channels.general, since: await idOf("Diligence room opens Monday") })).body).toMatchObject({ status: "nothing" });
  expect(prompts).toEqual([]);
  expect(await calls()).toBe(before);
});

it("is refused signed out, from another site, switched off, and with anything else in it", async () => {
  expect((await ask()).status).toBe(401);
  as("dana");
  expect((await ask(null, { origin: "https://elsewhere.example" })).status).toBe(403);
  for (const bad of [{}, { at: { channel: channels.general } }, { at: null, as: "priya" }, { at: "general" }]) expect((await ask(null, { origin: ORIGIN }, bad)).status).toBe(400);
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
  expect((await ask()).status).toBe(404);
});
