import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ActionItems } from "@spector/core/messages";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { zonedParts } from "@spector/core";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";

/**
 * Action items through their route (/api/messages/[channel]/tasks), against a local Postgres with the real migrations and
 * the seeded firm, answering from recordings: never a paid call. In the Bellhaven dispute's channel Dana said they'd read
 * the markup tonight, and Priya took 5.1, by Thursday. Priya is walled off Ridgeway.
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

const { POST } = await import("@/app/api/messages/[channel]/tasks/route");
const { postMessage } = await import("./actions");
const { makeTask } = await import("./task-actions");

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
const ask = async (channel: string, thread: string | null = null, headers: Record<string, string> = { origin: ORIGIN }, body: unknown = { thread }) => {
  const request = new Request(`${ORIGIN}/api/messages/${channel}/tasks`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) });
  const res = await POST(request, { params: Promise.resolve({ channel }) });
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Extract<ActionItems, { status: "found" }> & { error?: string } };
};
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose = 'messages_tasks'"))[0]!.n);
const consent = (client: string, value: boolean | null) => server("update public.clients set ai_consent = $2 where id = $1", [client, value]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-action-items-"));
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

it("finds what's to be done, who has it in the firm and the day its words come to, and makes nothing", async () => {
  as("dana");
  const state = () => server("select (select count(*) from public.tasks) as tasks, (select count(*) from public.channel_messages) as said, (select count(*) from public.notifications) as told, (select count(*) from public.events) as events");
  const [was, before] = [await state(), await calls()];
  const { status, cache, body } = await ask(channels.dispute);
  expect(status).toBe(200);
  expect(cache).toContain("no-store");
  expect(body.items.map((i) => ({ text: i.text, title: i.title, owner: i.owner?.id, words: i.due?.words, from: i.from.map((m) => m.id) }))).toEqual([
    { text: "Read the settlement markup", title: "Read the settlement markup", owner: dana, words: "tonight", from: [await idOf("I'll read it tonight")] },
    { text: "Redline section 5.1", title: "Redline section 5.1", owner: priya, words: "by Thursday", from: [await idOf("can you take 5.1"), await idOf("Redlines by Thursday")] },
  ]);
  // The day it was said, and the Thursday after.
  const { timezone } = (await server<{ timezone: string }>("select timezone from public.workspaces where id = $1", [SEED.firmId]))[0]!;
  const saidOn = zonedParts(new Date(body.messages.find((m) => m.bodyText.includes("read it tonight"))!.createdAt), timezone).date;
  expect(body.items[0]!.due!.day).toBe(saidOn);
  expect(new Date(`${body.items[1]!.due!.day}T00:00:00Z`).getUTCDay()).toBe(4);
  expect(body.messages.map((m) => m.id).toSorted()).toEqual(body.items.flatMap((i) => i.from.map((m) => m.id)).toSorted());
  expect(await state()).toEqual(was);
  expect(await calls()).toBe(before + 1);
  expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "messages_tasks", memberId: dana, matterId: SEED.matters.contractDispute, costUsd: 0, outcome: "ok" });
});

it("brings the message back with the task a person made from it", async () => {
  as("dana");
  const { items, messages } = (await ask(channels.dispute)).body;
  const [item, message] = [items[1]!, messages.find((m) => m.id === items[1]!.from[0]!.id)!];
  const id = randomUUID();
  try {
    expect(await makeTask(message.id, message.editedAt ?? message.createdAt, { id, title: item.title!, ownerId: item.owner!.id, dueAt: null })).toMatchObject({ ok: true });
    const again = (await ask(channels.dispute)).body.messages.find((m) => m.id === message.id)!;
    expect(again.tasks).toMatchObject([{ id, title: "Redline section 5.1", ownerId: priya }]);
  } finally {
    await server("delete from public.message_tasks where task_id = $1", [id]);
    await server("delete from public.tasks where id = $1", [id]);
  }
});

it("reads one thread when it's asked in one", async () => {
  as("sam");
  const root = await idOf("sent their markup on the settlement terms");
  const { body } = await ask(channels.dispute, root);
  expect(body.items.map((i) => [i.text, i.owner?.id, i.due])).toEqual([["Compare the new indemnity language with the last draft", priya, null]]);
  expect(prompts[0]).not.toContain("Redlines by Thursday");
});

it("leaves the title empty when a message it rests on names a record that others may not open", async () => {
  as("dana");
  const matter = { kind: "matter" as const, id: SEED.matters.ridgewayAcquisition, label: "Ridgeway acquisition review" };
  const sent = await postMessage(channels.general, { text: "I'll read it tonight, for @Ridgeway acquisition review. Redlines by Thursday.", mentions: [matter] }, randomUUID());
  const id = sent.ok ? sent.data.id : "";
  try {
    const { body } = await ask(channels.general);
    expect(body.messages[0]!.records).toMatchObject([{ kind: "matter", id: SEED.matters.ridgewayAcquisition }]);
    expect(body.items.map((i) => i.title)).toEqual([null, null]);
  } finally {
    await server("delete from public.channel_messages where id = $1", [id]);
  }
});

it("isn't asked where the client declined AI use, or where the conversation isn't theirs", async () => {
  as("dana");
  const before = await calls();
  try {
    await consent(SEED.clients.bellhaven, false);
    expect(await ask(channels.dispute)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
  } finally {
    await consent(SEED.clients.bellhaven, null);
  }
  as("priya");
  const walled = await ask(channels.ridgeway);
  expect(walled.status).toBe(404);
  expect(await ask(randomUUID())).toEqual(walled);
  // A thread of another channel isn't in this one.
  expect(await ask(channels.general, await idOf("sent their markup on the settlement terms"))).toEqual(walled);
  expect(prompts).toEqual([]);
  expect(await calls()).toBe(before);
});

it("is refused signed out, from another site, switched off, and with anything else in it", async () => {
  expect((await ask(channels.dispute)).status).toBe(401);
  as("dana");
  expect((await ask(channels.dispute, null, { origin: "https://elsewhere.example" })).status).toBe(403);
  for (const bad of [{}, { thread: "x" }, { thread: null, as: "priya" }]) expect((await ask(channels.dispute, null, { origin: ORIGIN }, bad)).status).toBe(400);
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
  expect((await ask(channels.dispute)).status).toBe(404);
});
