import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { CommentReply, DocAnswer, DocJSON } from "@spector/core/docs";
import { memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_DECLINED_COPY, namesDeclinedCopy } from "../ai/consent";
import { threadRecords } from "./comment-records";
import type { ThreadView } from "./comments";

/**
 * Spector on a document's comments, through its routes (/api/docs/[id]/comment-reply and /assistant), against a local
 * Postgres with the real migrations and the seeded firm, answering from recordings: never a paid call. Priya is walled
 * off Ridgeway.
 */

let db: LocalDb;
let member: MemberRow | null = null;
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return { ...actual, currentMember: async () => member, requireMember: async () => member };
});
/** Features switched off for one test, the rest as they are. */
const off = new Set<string>();
vi.mock("@/lib/ai-features", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/ai-features")>();
  return { ...actual, aiFeatureOn: ((env, feature) => !off.has(feature) && actual.aiFeatureOn(env, feature)) as typeof actual.aiFeatureOn };
});
/** Whether the comments can't be read now. */
const unread = { now: false };
vi.mock("./comments", async (importActual) => {
  const actual = await importActual<typeof import("./comments")>();
  return { ...actual, listComments: ((...asked) => (unread.now ? Promise.resolve({ error: "failed" }) : actual.listComments(...asked))) as typeof actual.listComments };
});
const { POST } = await import("@/app/api/docs/[id]/comment-reply/route");
const { POST: ASK } = await import("@/app/api/docs/[id]/assistant/route");
const { changeComments } = await import("./comments");

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, ridgewayAcquisition } = SEED.matters;
const ORIGIN = "http://localhost:3000";
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const PAYMENT = "Coastline shall pay Bellhaven $18,500 at the closing.";
const WIRE = "The payment is by wire to the account Bellhaven names.";
const TERMS: DocJSON = { type: "doc", content: [PAYMENT, WIRE].map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) };
const ANCHOR = { quote: "The payment is by wire", prefix: "", suffix: " to the account", from: 56, to: 78 };

let dir: string;
let people: Record<"dana" | "sam" | "priya", MemberRow>;
const as = (who: keyof typeof people | null) => void (member = who ? people[who] : null);
const sql = async <T>(text: string, params: unknown[] = []) => (await db.asServer((q) => q.query<T & object>(text, params))).rows as T[];

async function newDoc({ matter = contractDispute as string, client = bellhaven as string } = {}) {
  const [made] = await sql<{ id: string }>(
    `insert into public.documents (workspace_id, client_id, matter_id, title, content, owner_id, created_by) values ($1, $2, $3, 'Settlement terms', $4::jsonb, $5, $5) returning id`,
    [SEED.firmId, client, matter, JSON.stringify(TERMS), dana],
  );
  return made!.id;
}
/** A comment on the document, by Sam unless it says. */
async function comment(doc: string, body: string, by: keyof typeof people = "sam") {
  const was = member;
  as(by);
  const made = await changeComments(doc, { op: "add", anchor: ANCHOR, body }, people[by]);
  member = was;
  if (!("made" in made) || !made.made) throw new Error(JSON.stringify(made));
  return made.made;
}
const send = async <T>(route: typeof POST | typeof ASK, path: string, id: string, body: unknown, headers: Record<string, string>) => {
  const res = await route(new Request(`${ORIGIN}/api/docs/${id}/${path}`, { method: "POST", headers: { host: "localhost:3000", ...headers }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) } as never);
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as T };
};
const reply = (id: string, body: unknown, headers: Record<string, string> = { origin: ORIGIN }) => send<{ reply?: CommentReply; revision?: number; error?: string }>(POST, "comment-reply", id, body, headers);
const ask = (id: string, question: string) => send<{ reading?: DocAnswer; notRead?: string[]; error?: string }>(ASK, "assistant", id, { kind: "question", question }, { origin: ORIGIN });
const said = (doc: string) => sql<{ body: string }>("select body from public.document_comments where document_id = $1 order by created_at", [doc]);
const logged = () => sql<{ memberId: string; matterId: string | null }>(`select member_id as "memberId", matter_id as "matterId" from public.ai_work_log where purpose = 'docs_comment_reply' order by id desc`);
const consent = (client: string, value: false | null) => sql("update public.clients set ai_consent = $2 where id = $1", [client, value]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-comment-reply-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  people = { dana: (await memberOf(db, dana, SEED.firmId))!, sam: (await memberOf(db, sam, SEED.firmId))!, priya: (await memberOf(db, priya, SEED.firmId))! };
}, 180_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  as("dana");
});
afterEach(() => {
  off.clear();
  vi.unstubAllEnvs();
});

describe("a reply drafted to a comment", () => {
  it("comes back for the box, with its passage, and nothing is posted", async () => {
    const id = await newDoc();
    const thread = await comment(id, "Which payment is this?");
    const calls = (await logged()).length;
    const { status, cache, body } = await reply(id, { comment: thread });
    expect({ status, cache }).toEqual({ status: 200, cache: "private, no-store" });
    expect(body.reply).toEqual({ status: "drafted", reply: expect.stringContaining("$18,500"), from: [expect.objectContaining({ text: PAYMENT })], unsure: [] });
    expect(body.revision).toEqual(expect.any(Number));
    expect(await said(id)).toEqual([{ body: "Which payment is this?" }]);
    expect(await logged()).toHaveLength(calls + 1);
    expect((await logged())[0]).toMatchObject({ memberId: dana, matterId: contractDispute });
  });

  it("isn't drafted from words that name a client who declined AI use", async () => {
    as("dana");
    const id = await newDoc();
    const on = await comment(id, "Is $18,500 enough?");
    const { ridgeway } = SEED.clients;
    const [client] = await sql<{ name: string }>("select name from public.clients where id = $1", [ridgeway]);
    const calls = (await logged()).length;
    await consent(ridgeway, false);
    try {
      expect(await reply(id, { comment: on, words: `It's what ${client!.name} paid.` })).toMatchObject({ status: 403, body: { error: namesDeclinedCopy(client!.name) } });
    } finally {
      await consent(ridgeway, null);
    }
    expect(await logged()).toHaveLength(calls);
  });

  it("says what they typed, and leaves a decision to them", async () => {
    const id = await newDoc();
    expect((await reply(id, { comment: await comment(id, "Which payment is this?"), words: " the closing one, but lets say so " })).body.reply).toMatchObject({ reply: "It's the payment at the closing. I'd like the text to say so." });
    expect((await reply(id, { comment: await comment(id, "Is $18,500 enough?") })).body.reply).toMatchObject({ status: "declined", why: expect.stringContaining("yours to decide") });
  });

  it("is only for a thread on this document that's still there", async () => {
    const [id, other] = [await newDoc(), await newDoc()];
    const thread = await comment(id, "Which payment is this?");
    for (const [doc, on] of [[other, thread], [id, MISSING]] as const) expect(await reply(doc, { comment: on })).toMatchObject({ status: 404, body: { error: "That comment isn't there any more." } });
    expect((await reply(MISSING, { comment: thread })).status).toBe(404);
  });

  it("is refused from another site, for a body it can't read, signed out, and where it's off", async () => {
    const id = await newDoc();
    const body = { comment: await comment(id, "Which payment is this?") };
    expect((await reply(id, body, { origin: "https://elsewhere.example" })).status).toBe(403);
    for (const bad of [null, {}, { comment: "1" }, { ...body, words: "x".repeat(1001) }, { ...body, post: true }]) expect((await reply(id, bad)).status).toBe(400);
    as(null);
    expect((await reply(id, body)).status).toBe(401);
    as("dana");
    off.add("docs-comments");
    expect((await reply(id, body)).status).toBe(404);
  });

  it("keeps a walled matter's document, and a client who said no to AI, from being read", async () => {
    const id = await newDoc({ matter: ridgewayAcquisition, client: ridgeway });
    const body = { comment: await comment(id, "Which payment is this?") };
    as("priya");
    expect((await reply(id, body)).status).toBe(404);
    as("dana");
    await consent(ridgeway, false);
    expect(await reply(id, body)).toMatchObject({ status: 403, body: { error: AI_DECLINED_COPY } });
    await consent(ridgeway, null);
  });

  it("isn't for someone who may only look, or a document in the trash", async () => {
    const [matter] = await sql<{ id: string }>("insert into public.matters (workspace_id, client_id, name, access, lead_id, created_by) values ($1, $2, 'Dock lease', 'team', $3, $3) returning id", [SEED.firmId, bellhaven, dana]);
    const id = await newDoc({ matter: matter!.id });
    const body = { comment: await comment(id, "Which payment is this?", "dana") };
    await sql("insert into public.access_grants (workspace_id, grantee_id, matter_id, level, granted_by, created_at) values ($1, $2, $3, 'viewer', $4, now())", [SEED.firmId, priya, matter!.id, dana]);
    as("priya");
    expect((await reply(id, body)).status).toBe(403);
    as("dana");
    await sql("update public.documents set deleted_at = now() where id = $1", [id]);
    expect((await reply(id, body)).status).toBe(404);
  });
});

describe("a question about the comments", () => {
  const OPEN = "What's still open in the comments?";

  it("is answered from the threads, each point with the one it rests on", async () => {
    const id = await newDoc();
    const [which, day] = [await comment(id, "Which payment is this?"), await comment(id, "Make it February 26, please.", "priya")];
    const { status, body } = await ask(id, OPEN);
    expect(status).toBe(200);
    const records = body.reading?.status === "answered" ? body.reading.points.flatMap((p) => p.records ?? []) : [];
    expect(records.map((r) => r.href)).toEqual([which, day].map((t) => `/docs/${id}?comment=${t}`));
    expect(records[0]).toMatchObject({ kind: "comment", title: "Sam Reyes's comment on “The payment is by wire”" });
  });

  it("says so when they couldn't be read, and only then", async () => {
    const id = await newDoc();
    await comment(id, "Which payment is this?");
    unread.now = true;
    try {
      expect((await ask(id, "What's still open in the comments?")).body.notRead).toContain("The document's comments couldn't be read right now.");
      expect((await ask(id, "How is it paid?")).body.notRead ?? []).toEqual([]);
    } finally {
      unread.now = false;
    }
  });

  it("reads none where that's off", async () => {
    const id = await newDoc();
    await comment(id, "Which payment is this?");
    off.add("docs-comments");
    const { reading } = (await ask(id, OPEN)).body;
    expect(JSON.stringify(reading)).not.toContain("?comment=");
  });
});

describe("the threads as they're given to be read", () => {
  const thread = (id: string, over: Partial<ThreadView> = {}): ThreadView =>
    ({ id, authorName: "Sam Reyes", body: `Comment ${id}`, createdAt: "2026-12-01T15:00:00.000Z", anchor: ANCHOR, resolvedAt: null, resolvedByName: null, assigneeId: null, assigneeName: null, replies: [], ...over }) as ThreadView;
  const DOC = { id: "d1", title: "Settlement terms" };
  const read = (...threads: ThreadView[]) => threadRecords(threads, DOC, "America/New_York");

  it("say who wrote what and when, on which words, and how it stands", () => {
    const { records, left } = read(
      thread("a", { assigneeName: "Priya Natarajan", replies: [{ authorName: "Dana Okafor", body: "At the\n closing.", createdAt: "2026-12-02T15:00:00.000Z" }] as never }),
      thread("b", { resolvedAt: "2026-12-05T15:00:00.000Z", resolvedByName: "Dana Okafor" }),
    );
    expect(left).toBe(0);
    expect(records[0]!.text).toMatch(/^Open\. Assigned to Priya Natarajan\.\nOn the words: “The payment is by wire”\nSam Reyes, December 1, 2026 at 10:00\sAM: Comment a\nDana Okafor, December 2, 2026 at 10:00\sAM: At the closing\.$/);
    expect(records[1]!.text).toMatch(/^Resolved by Dana Okafor, December 5, 2026/);
    expect(records[0]).toMatchObject({ of: "Settlement terms", href: "/docs/d1?comment=a", at: "2026-12-02T15:00:00.000Z" });
  });

  it("have the open ones first, the last said first, and say how many didn't fit", () => {
    const { records } = read(thread("old"), thread("done", { resolvedAt: "2026-12-20T15:00:00.000Z", resolvedByName: "Dana Okafor" }), thread("new", { createdAt: "2026-12-10T15:00:00.000Z" }));
    expect(records.map((r) => r.href.split("=")[1])).toEqual(["new", "old", "done"]);
    const many = read(...Array.from({ length: 45 }, (_, i) => thread(`t${i}`)));
    expect([many.records.length, many.left]).toEqual([40, 5]);
  });

  it("never leave out the reply a thread came to, however long the comments are", () => {
    const long = (says: string) => `${says} ${"and so on ".repeat(300)}`;
    const reply = { ...thread("r"), authorName: "Dana Okafor", body: long("Settled at forty-five days,") };
    const { records } = read(thread("t", { body: long("Thirty days is short,"), replies: [reply] }));
    expect(records[0]!.text).toContain("Thirty days is short,");
    expect(records[0]!.text).toContain("Settled at forty-five days,");
    expect(records[0]!.text).not.toContain("given here");
    expect(records[0]!.text.length).toBeLessThanOrEqual(2_400);
  });

  it("keep a long thread's first comment and its newest replies, and say what's missing", () => {
    const replies = Array.from({ length: 9 }, (_, i) => ({ authorName: "Dana Okafor", body: `Reply ${i} ${"word ".repeat(100)}`, createdAt: "2026-12-02T15:00:00.000Z" }));
    const text = read(thread("a", { replies: replies as never })).records[0]!.text;
    expect(text).toContain("Comment a");
    expect(text).toContain("Reply 8");
    expect(text).not.toContain("Reply 0 ");
    expect(text).toMatch(/\(\d earlier replies aren't given here\.\)/);
  });
});
