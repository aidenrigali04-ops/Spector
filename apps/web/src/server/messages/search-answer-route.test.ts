import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { FoundAnswer } from "@spector/core/messages";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { namesDeclinedCopy } from "../ai/consent";

/**
 * Answer from these messages through its route (/api/messages/search-answer), against a local Postgres with the real
 * migrations and the seeded firm, answering from recordings: never a paid call. "Bellhaven" is said in three channels
 * and in two of Dana's direct messages; Priya is walled off Ridgeway.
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

const { POST } = await import("@/app/api/messages/search-answer/route");
const { search } = await import("./search");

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
const ask = async (text: string, headers: Record<string, string> = { origin: ORIGIN }, body: unknown = { text }) => {
  const res = await POST(new Request(`${ORIGIN}/api/messages/search-answer`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as FoundAnswer & { error?: string } };
};
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose = 'messages_search'"))[0]!.n);
const say = async (who: string, channel: string, text: string) =>
  (
    await server<{ id: string }>("insert into public.channel_messages (workspace_id, channel_id, author_id, body, body_text) values ($1, $2, $3, $4::jsonb, $5) returning id", [
      SEED.firmId,
      channel,
      who,
      JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }),
      text,
    ])
  )[0]!.id;
const consent = (client: string, value: boolean | null) => server("update public.clients set ai_consent = $2 where id = $1", [client, value]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-search-answer-"));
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

/** The ids its own page of results has, for whoever is signed in. */
const shown = async (text: string) => {
  const found = await search(text, "messages", "relevant");
  return found.state === "found" ? found.found.messages : [];
};

it("answers from the messages the search shows, with where each was said, and changes nothing but the log", async () => {
  as("dana");
  const state = () => server("select (select json_agg(x order by x.channel_id, x.user_id) from public.channel_members x) as members, (select count(*) from public.channel_messages) as said, (select count(*) from public.notifications) as told");
  const [was, before] = [await state(), await calls()];
  const page = await shown("Bellhaven");
  const { status, cache, body } = await ask(" Bellhaven ");
  expect(status).toBe(200);
  expect(cache).toContain("no-store");
  expect(body.of).toBe(page.length);
  expect(body.leftOut).toEqual({ direct: 2, declined: 0 });
  expect(body.read).toBe(page.length - 2);
  expect(body.reading.status === "answered" && body.reading.points.flatMap((p) => p.from.map((m) => [m.where, m.channelId, m.id]))).toEqual([
    ["#bellhaven-marine-supply-inc", channels.bellhaven, await idOf("annual review is booked")],
    ["#bellhaven-contract-dispute", channels.dispute, await idOf("sent their markup")],
    ["#firm-general", channels.general, await idOf("in on the 26th")],
  ]);
  expect(prompts).toHaveLength(1);
  // Direct messages stay out.
  expect(prompts[0]).not.toContain("ten minutes before");
  expect(prompts[0]).not.toContain("engagement letter is back");
  expect(await state()).toEqual(was);
  expect(await calls()).toBe(before + 1);
  expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "messages_search", memberId: dana, matterId: null, costUsd: 0, outcome: "ok" });
});

it("reads nothing behind a wall, as the search doesn't", async () => {
  as("dana");
  expect((await ask("Ridgeway")).body).toMatchObject({ read: 1, of: 1, reading: { status: "answered" } });
  as("priya");
  expect(await shown("Ridgeway")).toEqual([]);
  expect((await ask("Ridgeway")).body).toMatchObject({ read: 0, of: 0, reading: { status: "empty" }, leftOut: { direct: 0, declined: 0 } });
  expect(prompts).toHaveLength(1);
});

it("keeps to the filters in the search, and asks for words", async () => {
  as("dana");
  const { body } = await ask("Bellhaven from:sam in:#firm-general");
  expect(body).toMatchObject({ read: 1, of: 1 });
  expect(prompts[0]).toContain("in on the 26th");
  expect(prompts[0]).not.toContain("annual review");
  for (const wordless of ["", "from:sam", "-draft in:#firm-general"]) expect((await ask(wordless)).status).toBe(400);
  expect(prompts).toHaveLength(1);
});

it("leaves out a client who declined AI use and counts their messages, and asks nothing when no others are left", async () => {
  as("dana");
  const page = await shown("Bellhaven");
  const theirs = page.filter((m) => [channels.bellhaven, channels.dispute].includes(m.channelId)).length;
  try {
    await consent(SEED.clients.bellhaven, false);
    const { body } = await ask("Bellhaven");
    expect(body).toMatchObject({ leftOut: { direct: 2, declined: theirs }, read: page.length - 2 - theirs, of: page.length });
    expect(prompts[0]).not.toContain("annual review");
    const before = await calls();
    expect((await ask("markup")).body).toMatchObject({ reading: { status: "empty" }, read: 0, leftOut: { direct: 0, declined: 1 } });
    expect(prompts).toHaveLength(1);
    expect(await calls()).toBe(before);
  } finally {
    await consent(SEED.clients.bellhaven, null);
  }
});

it("asks nothing with a search that names a client who declined AI use", async () => {
  as("dana");
  const id = await say(SEED.people.sam, channels.general, "Lunch with Ridgeway Holdings LLC is at noon.");
  const before = await calls();
  await consent(SEED.clients.ridgeway, false);
  try {
    expect(await ask("Ridgeway Holdings LLC")).toMatchObject({ status: 403, body: { error: namesDeclinedCopy("Ridgeway Holdings LLC") } });
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
  } finally {
    await consent(SEED.clients.ridgeway, null);
    await server("delete from public.channel_messages where id = $1", [id]);
  }
});

it("doesn't read a message that was deleted, or what one said before it was edited", async () => {
  const id = await say(sam, channels.general, "The zephyr filing is on Monday.");
  as("dana");
  try {
    await server("update public.channel_messages set body_text = 'The zephyr filing is on Tuesday.', body = replace(body::text, 'Monday', 'Tuesday')::jsonb, edited_at = now() where id = $1", [id]);
    expect((await ask("zephyr")).body.read).toBe(1);
    expect(prompts[0]).toContain("Tuesday");
    expect(prompts[0]).not.toContain("on Monday");
    await server("update public.channel_messages set deleted_at = now() where id = $1", [id]);
    expect((await ask("zephyr")).body).toMatchObject({ read: 0, reading: { status: "empty" } });
    expect(prompts).toHaveLength(1);
  } finally {
    await server("delete from public.channel_messages where id = $1", [id]);
  }
});

it("is refused signed out, from another site, switched off, and with anything else in it", async () => {
  expect((await ask("Bellhaven")).status).toBe(401);
  as("dana");
  expect((await ask("Bellhaven", { origin: "https://elsewhere.example" })).status).toBe(403);
  for (const bad of [{}, { text: 4 }, { text: "Bellhaven", as: "priya" }, { text: "x".repeat(501) }]) expect((await ask("", { origin: ORIGIN }, bad)).status).toBe(400);
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
  expect((await ask("Bellhaven")).status).toBe(404);
});
