import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ConversationSpan, SpectorAnswer } from "@spector/core/messages";
import { listWork, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY } from "../ai/consent";
import { AI_LIMIT_COPY, AI_NO_RECORDING_COPY } from "../ai/run";

/**
 * Ask Spector in a conversation through its route (/api/messages/[channel]/spector), and sharing the answer, against a
 * local Postgres with the real migrations and the seeded firm, answering from recordings: never a paid call. Priya is
 * walled off Ridgeway.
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
        prompts.push(JSON.stringify(req.user));
        return generate(req);
      };
      return model;
    },
  };
});

const { POST } = await import("@/app/api/messages/[channel]/spector/route");
const { shareAnswer } = await import("./spector-actions");
const { conversationFor, mayShare } = await import("./for-spector");

const ORIGIN = "http://localhost:3000";
const { dana, sam, priya } = SEED.people;
const WHO_REDLINES = "Who is doing the redlines, and by when?";
const RATE = { kind: "question", question: "What is our hourly rate for Bellhaven?" };

let dir: string;
let people: Record<"dana" | "priya" | "sam", MemberRow>;
let channels: Record<"general" | "dispute" | "ridgeway", string>;
let markup: string;
const as = (who: keyof typeof people | null) => {
  member = who ? people[who] : null;
};
const server = <T>(sql: string, params: unknown[] = []) => db.asServer(async (q) => (await q.query<T & Record<string, unknown>>(sql, params)).rows as T[]);
const idOf = async (words: string) => (await server<{ id: string }>("select id from public.channel_messages where body_text like $1 order by created_at limit 1", [`%${words}%`]))[0]!.id;

const ask = async (channel: string, body: unknown = { kind: "question", question: WHO_REDLINES }, headers: Record<string, string> = { origin: ORIGIN }) => {
  const res = await POST(
    new Request(`${ORIGIN}/api/messages/${channel}/spector`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ channel }) } as never,
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as Partial<SpectorAnswer> & { error?: string } };
};
/** Everyone's calls, not only the asker's: that nothing was read is said of all of them. */
const calls = async () => Number((await server<{ n: string }>("select count(*) as n from public.ai_work_log where purpose like 'messages_%'"))[0]!.n);
const say = async (who: string, channel: string, body: object, text: string, thread: string | null = null) =>
  (
    await server<{ id: string }>(
      `insert into public.channel_messages (workspace_id, channel_id, author_id, body, body_text, thread_parent_id) values ($1, $2, $3, $4::jsonb, $5, $6) returning id`,
      [SEED.firmId, channel, who, JSON.stringify(body), text, thread],
    )
  )[0]!.id;
const words = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-messages-spector-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  const row = async (id: string) => (await memberOf(db, id, SEED.firmId))!;
  people = { dana: await row(dana), priya: await row(priya), sam: await row(sam) };
  const at = async (where: string, id: string | null = null) => (await server<{ id: string }>(`select id from public.channels where workspace_id = $1 and ${where}`, id ? [SEED.firmId, id] : [SEED.firmId]))[0]!.id;
  channels = { general: await at("kind = 'general'"), dispute: await at("matter_id = $2", SEED.matters.contractDispute), ridgeway: await at("matter_id = $2", SEED.matters.ridgewayAcquisition) };
  markup = await idOf("sent their markup on the settlement terms");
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

describe("asking in a conversation", () => {
  it("answers whoever asked with a link to each message, logs the call as theirs, and posts and reads nothing", async () => {
    as("dana");
    const state = () => server("select (select count(*) from public.channel_messages) as said, (select json_agg(x order by x.channel_id, x.user_id) from public.channel_members x) as members, (select count(*) from public.notifications) as told");
    const [was, before] = [await state(), await calls()];
    const { status, cache, body } = await ask(channels.dispute);
    expect(status).toBe(200);
    expect(cache).toContain("no-store");
    expect(body.reading).toMatchObject({ status: "answered", dropped: 0, since: null });
    if (body.reading?.status !== "answered") throw new Error("no answer");
    expect(body.reading.points[0]!.from[0]).toMatchObject({ id: await idOf("Redlines by Thursday"), by: people.priya.name, text: "On it. Redlines by Thursday." });
    expect(body.reading.points.flatMap((p) => p.unsure)).toEqual([]);
    expect(body.share).toBe(true);
    expect(await state()).toEqual(was);
    expect(await calls()).toBe(before + 1);
    expect((await listWork(db, people.dana, { limit: 1 }))[0]).toMatchObject({ purpose: "messages_ask", memberId: dana, matterId: SEED.matters.contractDispute, costUsd: 0, outcome: "ok" });
  });

  it("sums a thread up from the thread alone", async () => {
    as("sam");
    const { body } = await ask(channels.dispute, { kind: "summary", thread: markup });
    expect(body.reading).toMatchObject({ status: "answered", points: [{ part: "open" }, { part: "said" }, { part: "said" }] });
    expect(prompts[0]).toContain("Is 2.3 the new indemnity language?");
    expect(prompts[0]).not.toContain("Redlines by Thursday");
  });

  it("gives the model no deleted message, no earlier wording, and no name of a record its reader may not open", async () => {
    await say(dana, channels.general, { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Copies for " }, { type: "record", attrs: { kind: "matter", id: SEED.matters.ridgewayAcquisition } }] }] }, "Copies for [matter]");
    const name = (await server<{ name: string }>("select name from public.matters where id = $1", [SEED.matters.ridgewayAcquisition]))[0]!.name;
    for (const who of ["priya", "sam"] as const) {
      as(who);
      expect((await ask(channels.general, { kind: "question", question: "What are the copies for?" })).status).toBe(422);
    }
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain("Copies for ");
    expect(prompts[0]).not.toContain(name);
    expect(prompts[1]).toContain(name);
    for (const prompt of prompts) {
      expect(prompt).not.toContain("Wrong channel, sorry");
      expect(prompt).toContain("out of the subject lines of calendar invites");
      expect(prompt).not.toContain("client names out of calendar invites");
    }
  });

  it("calls a conversation behind a wall as absent as one that isn't there, and reads nothing", async () => {
    const before = await calls();
    as("priya");
    const walled = await ask(channels.ridgeway);
    expect(walled.status).toBe(404);
    expect(await ask(randomUUID())).toEqual(walled);
    expect(await ask("general")).toEqual(walled);
    // A thread of another conversation is no way into it.
    expect(await ask(channels.general, { kind: "summary", thread: await idOf("Diligence room opens Monday") })).toEqual(walled);
    expect(await ask(channels.general, { kind: "summary", thread: markup })).toEqual(walled);
    // Colleagues' own direct message, which the firm's owner isn't in either.
    const key = [sam, priya].sort().join(":");
    const there = await server<{ id: string }>("select id from public.channels where workspace_id = $1 and dm_key = $2", [SEED.firmId, key]);
    const { id: between } = there[0] ?? (await server<{ id: string }>("insert into public.channels (workspace_id, kind, dm_key, created_by) values ($1, 'dm', $2, $3) returning id", [SEED.firmId, key, sam]))[0]!;
    await server("insert into public.channel_members (channel_id, user_id, workspace_id) select $1, unnest($2::uuid[]), $3 on conflict do nothing", [between, [sam, priya], SEED.firmId]);
    await say(sam, between, words("Between us: the fee is too low."), "Between us: the fee is too low.");
    as("dana");
    expect(await ask(between)).toEqual(walled);
    expect(prompts).toEqual([]);
    expect(await calls()).toBe(before);
  });

  it("reads nothing in the channel of a client who declined AI use, or of a matter of theirs", async () => {
    const consent = (value: boolean | null) => server("update public.clients set ai_consent = $2 where id = $1", [SEED.clients.bellhaven, value]);
    const [{ id: theirs }] = (await server<{ id: string }>("select id from public.channels where client_id = $1", [SEED.clients.bellhaven])) as [{ id: string }];
    const before = await calls();
    as("dana");
    try {
      await consent(false);
      for (const channel of [theirs, channels.dispute]) expect(await ask(channel)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
      expect((await ask(channels.dispute, { kind: "summary", thread: markup })).status).toBe(403);
      expect(prompts).toEqual([]);
      expect(await calls()).toBe(before);
    } finally {
      await consent(null);
    }
    expect((await ask(channels.dispute)).status).toBe(200);
  });

  it("reads no message that names a client who declined AI use, or a reply to one, in a channel that's about nobody", async () => {
    const chip = (kind: string, id: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "They'll take $90,000 on " }, { type: "record", attrs: { kind, id } }] }] });
    const said = [await say(sam, channels.general, chip("client", SEED.clients.bellhaven), "They'll take $90,000 on [client]"), await say(sam, channels.general, chip("matter", SEED.matters.contractDispute), "They'll take $90,000 on [matter]")];
    said.push(await say(dana, channels.general, words("Offer $70,000 first."), "Offer $70,000 first.", said[0]!));
    const question = { kind: "question", question: "What did we decide this week?" };
    as("dana");
    try {
      await ask(channels.general, question);
      expect(prompts[0]).toContain("$70,000");
      await server("update public.clients set ai_consent = false where id = $1", [SEED.clients.bellhaven]);
      await ask(channels.general, question);
      expect(prompts[1]).not.toMatch(/\$[79]0,000/);
      // What's left is read, and the answer says what wasn't.
      expect((await conversationFor(channels.general))!).toMatchObject({ leftOut: 3 });
      expect(await ask(channels.general, { kind: "summary", thread: said[0] })).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    } finally {
      await server("update public.clients set ai_consent = null where id = $1", [SEED.clients.bellhaven]);
      await server("delete from public.channel_messages where id = any ($1::uuid[])", [said]);
    }
  });

  it("says when nothing has been said, without a call, unless the firm's records may answer", async () => {
    const [{ id }] = await server<{ id: string }>("insert into public.channels (workspace_id, kind, name, created_by) values ($1, 'open', 'quiet-room', $2) returning id", [SEED.firmId, dana]) as [{ id: string }];
    await server("insert into public.channel_members (channel_id, user_id, workspace_id) values ($1, $2, $3) on conflict do nothing", [id, dana, SEED.firmId]);
    as("dana");
    expect((await ask(id)).body).toMatchObject({ reading: { status: "empty" }, share: false });
    expect(prompts).toEqual([]);
    expect((await ask(id, RATE)).body).toMatchObject({ reading: { status: "answered", points: [{ from: [] }] }, share: false });
  });

  it("is refused signed out, from another site, switched off, over the day's limit, and with a question it can't read", async () => {
    expect((await ask(channels.dispute)).status).toBe(401);
    as("dana");
    expect((await ask(channels.dispute, undefined, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const bad of [{ kind: "question", question: " " }, { kind: "summary" }, { kind: "question", question: "x".repeat(2_001) }, { kind: "question", question: WHO_REDLINES, as: "priya" }]) expect((await ask(channels.dispute, bad)).status).toBe(400);
    expect(await ask(channels.dispute, { kind: "question", question: "What colour is it?" })).toMatchObject({ status: 422, body: { error: AI_NO_RECORDING_COPY } });
    vi.stubEnv("SPECTOR_CHAT_DAILY_LIMIT", "0");
    const limited = await ask(channels.dispute);
    if (limited.status !== 200) expect(limited.body.error).toBe(AI_LIMIT_COPY);
    vi.stubEnv("SPECTOR_FIXTURE_MODE", "false");
    expect((await ask(channels.dispute)).status).toBe(404);
  });
});

describe("answering from the firm's records", () => {
  it("links each record an answer rests on, and isn't to share", async () => {
    as("dana");
    // The channel is the matter's, so its records are read whatever the question names.
    const { body } = await ask(channels.dispute, RATE);
    if (body.reading?.status !== "answered") throw new Error("no answer");
    expect(body.reading.points).toMatchObject([{ from: [], unsure: [], records: [{ kind: "agreement", title: expect.stringContaining("Engagement letter"), href: expect.stringMatching(/^\/agreements\//) }] }]);
    expect(body).toMatchObject({ share: false, filed: true, notRead: [] });
    // One that rests on messages alone may still be shared, though the records were read for it.
    expect((await ask(channels.dispute)).body.share).toBe(true);
    expect(prompts[1]!.includes("<records ")).toBe(true);
  });

  it("reads the client a question names in a channel that's about nobody, and those of the questions before it", async () => {
    as("dana");
    expect((await ask(channels.general, RATE)).body.reading?.status).toBe("answered");
    await ask(channels.general, { kind: "question", question: "And when does it end?", earlier: [{ question: RATE.question, answer: "$450 per hour." }] });
    expect(prompts[1]!.includes("currently $450 per hour")).toBe(true);
  });

  it("gives a thread's summary none of them", async () => {
    as("dana");
    await ask(channels.dispute, { kind: "summary", thread: markup });
    expect(prompts[0]!.includes("<records ")).toBe(false);
  });

  it("reads nothing of a client who said no to AI use, and says so", async () => {
    const consent = (value: boolean | null) => server("update public.clients set ai_consent = $2 where id = $1", [SEED.clients.bellhaven, value]);
    as("dana");
    try {
      await consent(false);
      const [{ id }] = (await server<{ id: string }>("select id from public.channels where name = 'quiet-room'")) as [{ id: string }];
      const { body } = await ask(id, RATE);
      expect(body).toMatchObject({ reading: { status: "empty" }, filed: false, notRead: [expect.stringContaining("Bellhaven")] });
      expect(prompts).toEqual([]);
    } finally {
      await consent(null);
    }
  });

  it("neither reads nor mentions one behind a wall", async () => {
    const [{ id }] = (await server<{ id: string }>("select id from public.channels where name = 'quiet-room'")) as [{ id: string }];
    await server("insert into public.channel_members (channel_id, user_id, workspace_id) values ($1, $2, $3) on conflict do nothing", [id, priya, SEED.firmId]);
    as("priya");
    const about = (name: string) => ask(id, { kind: "question", question: `What is our hourly rate for ${name}?` });
    const [walled, nobody] = [await about("Ridgeway"), await about("Nonesuch")];
    expect(walled.body.reading).toMatchObject({ status: "empty" });
    expect({ ...walled.body, read: null }).toEqual({ ...nobody.body, read: null });
    expect(prompts).toEqual([]);
  });
});

describe("what may be shared", () => {
  const link = { kind: "agreement" as const, title: "Fee agreement", of: "Matter 2026-0001 Coastline dispute", href: "/agreements/1" };
  const message = { id: "1", by: "Priya", at: "Monday", text: "Redlines by Thursday.", threadId: null };
  const may = (over: object, records = [link], text = message.text, more: Partial<Parameters<typeof mayShare>[2]> = {}) =>
    mayShare(
      { status: "answered", points: [{ text: "Priya has the redlines.", from: [message], unsure: [], ...over }], dropped: 0, since: null },
      { named: new Map(), messages: [{ ...message, text }], about: null, clientId: "c1" },
      { question: "Who has them?", records, clientIds: ["c1"], ...more },
    );

  it("is an answer that rests on messages, and says nothing only a record does", () => {
    expect(may({})).toBe(true);
    expect(may({ records: [link] })).toBe(false);
    expect(may({ text: "Priya has the redlines to the fee agreement." })).toBe(false);
    // Said in the conversation too: everyone there has heard it.
    expect(may({ text: "Priya has the redlines to the fee agreement." }, [link], "The fee agreement's redlines by Thursday.")).toBe(true);
    // A figure its messages don't have may be a record's.
    expect(may({ unsure: ["$450"] })).toBe(false);
    expect(may({ unsure: ["$450"] }, [])).toBe(true);
    // A matter's name, without its number.
    expect(may({ text: "Priya has the redlines for the Coastline dispute." })).toBe(false);
  });

  it("isn't one whose question names a record, or that follows an answer that wasn't", () => {
    expect(may({}, [link], message.text, { question: "Who has the fee agreement?" })).toBe(false);
    expect(may({}, [], message.text, { question: "Who has @Falcon?", namesRecord: true })).toBe(false);
    // It took another client's records to answer: the question, or one before it, named that client.
    expect(may({}, [link], message.text, { clientIds: ["c1", "c2"] })).toBe(false);
    expect(may({}, [], message.text, { earlier: [{}, { kept: true }] })).toBe(false);
    expect(may({}, [], message.text, { earlier: [{}] })).toBe(true);
  });
});

describe("sharing an answer", () => {
  const shared = (over: Partial<Parameters<typeof shareAnswer>[0]> & { read: ConversationSpan; from: string[] }) =>
    shareAnswer({ channel: channels.dispute, thread: null, typed: { text: "Spector's answer: Priya is on it.", mentions: [] }, clientMsgId: randomUUID(), ...over });
  const read = async (body: unknown = { kind: "question", question: WHO_REDLINES }) => {
    const { body: got } = await ask(channels.dispute, body);
    if (got.reading?.status !== "answered") throw new Error("no answer");
    return { read: got.read!, from: got.reading.points.flatMap((p) => p.from.map((m) => m.id)) };
  };

  it("posts it as the person's own message, in the conversation or its thread", async () => {
    as("dana");
    expect(await shared(await read())).toMatchObject({ ok: true, data: { authorId: dana, channelId: channels.dispute, threadParentId: null } });
    expect(await shared({ ...(await read({ kind: "summary", thread: markup })), thread: markup })).toMatchObject({ ok: true, data: { authorId: dana, threadParentId: markup, alsoInChannel: false } });
  });

  it("isn't posted once a message Spector read was edited or deleted, whether or not a point rests on it", async () => {
    const other = await say(sam, channels.dispute, words("The clerk called."), "The clerk called.");
    as("dana");
    const it = await read();
    const count = async () => (await server<{ n: string }>("select count(*) as n from public.channel_messages where channel_id = $1", [channels.dispute]))[0]!.n;
    const before = await count();
    await server("update public.channel_messages set body_text = 'The clerk wrote.', body = $2::jsonb, edited_at = clock_timestamp() where id = $1", [other, JSON.stringify(words("The clerk wrote."))]);
    expect(await shared(it)).toMatchObject({ ok: false, stale: true });
    const again = await read();
    await server("update public.channel_messages set deleted_at = clock_timestamp() where id = $1", [other]);
    expect(await shared(again)).toMatchObject({ ok: false, stale: true });
    expect(await count()).toBe(before);
    // Said since, or edited before it was read: nothing Spector read has changed.
    const last = await read();
    await say(sam, channels.dispute, words("And another thing."), "And another thing.");
    expect(await shared(last)).toMatchObject({ ok: true });
  });

  it("isn't offered for an answer that rests on a message naming a record, since not everyone there may open it", async () => {
    const chip = { type: "record", attrs: { kind: "matter", id: SEED.matters.ridgewayAcquisition } };
    const id = await say(priya, channels.dispute, { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "On it. Redlines by Thursday, as for " }, chip] }] }, "On it. Redlines by Thursday, as for [matter]");
    await server("update public.channel_messages set created_at = (select min(created_at) from public.channel_messages where channel_id = $2) where id = $1", [id, channels.dispute]);
    as("dana");
    const { body } = await ask(channels.dispute);
    expect(body.reading?.status).toBe("answered");
    expect(body.share).toBe(false);
    await server("update public.channel_messages set deleted_at = clock_timestamp() where id = $1", [id]);
  });
});
