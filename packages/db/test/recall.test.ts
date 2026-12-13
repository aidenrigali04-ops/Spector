import { RECALL_TEXT_MAX, type RecallRequest } from "@spector/core";
import { beforeAll, describe, expect, it } from "vitest";
import {
  addMessage,
  createConversation,
  deleteConversation,
  findRecall,
  markConversation,
  SEED,
  setConversationShares,
  type SpectorDb,
} from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Chat recall (20261223002000): earlier work found among the chats the member can already open. Every read runs as
 * the member, so the matter wall and shares decide; a walled chat is "none", and its title never comes back.
 */
const { sam, priya } = SEED.people;
const firmId = SEED.firmId;
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const { contractDispute, ridgewayAcquisition } = SEED.matters;

let pg: TestPg;
let db: SpectorDb;
let next = 0;

type Member = { userId: string; firmId: string };

/** A new attorney in the firm, so each test reads only its own chats. */
async function freshMember(): Promise<Member> {
  next += 1;
  const userId = `0c7a0000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  await createUser(pg, userId, `recall${next}@example.com`);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'attorney') on conflict do nothing", [
    firmId,
    userId,
  ]);
  return { userId, firmId };
}

const idOf = (r: { id: string } | { error: string }): string => {
  if (!("id" in r)) throw new Error(`expected an id, got ${r.error}`);
  return r.id;
};

/** Minutes ago, as a timestamp, so recency is fixed and never a race. */
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function at(messageId: string, minutesAgo: number): Promise<void> {
  await pg.query("update public.messages set created_at = $2 where id = $1", [messageId, ago(minutesAgo)]);
}

/** A chat with a question and, unless `answer` is null, a general answer; both stamped `minutesAgo`. */
async function chat(
  m: Member,
  opts: { matterId?: string | null; question: string; answer: string | null; minutesAgo: number },
): Promise<{ id: string; answerId: string | null }> {
  const id = idOf(await createConversation(db, m, { matterId: opts.matterId ?? null }));
  const q = await addMessage(db, m, id, "user", { text: opts.question, slash: null, mode: "quick", document: null });
  await at(q.id, opts.minutesAgo + 0.5);
  if (opts.answer === null) return { id, answerId: null };
  const a = await addMessage(db, m, id, "assistant", {
    kind: "answer",
    answer: { kind: "general", text: opts.answer, general: true, citations: [], quotes: [] },
    sources: [],
    final: true,
  });
  await at(a.id, opts.minutesAgo);
  return { id, answerId: a.id };
}

const req = (over: Partial<RecallRequest>): RecallRequest => ({ scope: "other_chats", about: "", last: false, picked: [], ...over });

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 60_000);

describe("findRecall", () => {
  it('"last chat" returns the newest other chat with an answer, skipping one with only a question', async () => {
    const m = await freshMember();
    const lease = await chat(m, { question: "Draft a landlord agreement", answer: "LANDLORD AGREEMENT. This agreement is made...", minutesAgo: 60 });
    await chat(m, { question: "Only a question, no answer yet", answer: null, minutesAgo: 30 });
    const current = await chat(m, { question: "Hello", answer: null, minutesAgo: 1 });
    const r = await findRecall(db, m, current.id, req({ last: true, about: "landlord agreement" }), "Prepare an agreement from last chat");
    expect(r).toMatchObject({ kind: "found", source: { conversationId: lease.id, messageId: lease.answerId, title: "Draft a landlord agreement", matterName: null } });
    if (r.kind === "found") expect(r.text).toContain("LANDLORD AGREEMENT");
  });

  it('"about" matches a title or answer text; ties broken by recency', async () => {
    const m = await freshMember();
    await chat(m, { question: "Summarize the employment policy", answer: "The policy covers leave and overtime.", minutesAgo: 90 });
    const byTitle = await chat(m, { question: "Indemnity clause for the supplier", answer: "Here it is.", minutesAgo: 80 });
    const byText = await chat(m, { question: "Help with a contract", answer: "A force majeure clause excuses performance.", minutesAgo: 70 });
    const current = await chat(m, { question: "Hi", answer: null, minutesAgo: 1 });
    const t = await findRecall(db, m, current.id, req({ about: "indemnity" }), "Use the indemnity clause from the other chat");
    expect(t).toMatchObject({ kind: "found", source: { conversationId: byTitle.id } });
    const x = await findRecall(db, m, current.id, req({ about: "force majeure" }), "the force majeure text we drafted");
    expect(x).toMatchObject({ kind: "found", source: { conversationId: byText.id } });

    // Two answers in one chat that match the same: the newer one.
    const two = await chat(m, { question: "Notice letters", answer: "First notice letter to the tenant.", minutesAgo: 50 });
    const newer = await addMessage(db, m, two.id, "assistant", {
      kind: "answer",
      answer: { kind: "general", text: "Second notice letter to the tenant.", general: true, citations: [], quotes: [] },
      sources: [],
      final: true,
    });
    await at(newer.id, 40);
    const n = await findRecall(db, m, current.id, req({ about: "notice letter tenant" }), "the notice letter from before");
    expect(n).toMatchObject({ kind: "found", source: { conversationId: two.id, messageId: newer.id } });
  });

  it('two chats within 20% are "ambiguous", newest first', async () => {
    const m = await freshMember();
    const older = await chat(m, { question: "Lease renewal notes", answer: "Renewal terms for the lease.", minutesAgo: 120 });
    const newer = await chat(m, { question: "Lease renewal notes", answer: "Renewal terms for the lease.", minutesAgo: 60 });
    const current = await chat(m, { question: "Hi", answer: null, minutesAgo: 1 });
    const r = await findRecall(db, m, current.id, req({ about: "lease renewal" }), "use the lease renewal notes");
    expect(r.kind).toBe("ambiguous");
    if (r.kind === "ambiguous") expect(r.options.map((o) => o.conversationId)).toEqual([newer.id, older.id]);
  });

  it("this_chat finds an answer older than the 6-turn history window", async () => {
    const m = await freshMember();
    const c = await chat(m, { question: "Draft an indemnity clause", answer: "INDEMNITY. The Supplier shall indemnify...", minutesAgo: 100 });
    for (let i = 0; i < 4; i++) {
      const q = await addMessage(db, m, c.id, "user", { text: `Question ${i}`, slash: null, mode: "quick", document: null });
      await at(q.id, 90 - i * 10);
      const a = await addMessage(db, m, c.id, "assistant", {
        kind: "answer",
        answer: { kind: "general", text: i === 0 ? "Answer about the deposit." : `Answer ${i} about parking.`, general: true, citations: [], quotes: [] },
        sources: [],
        final: true,
      });
      await at(a.id, 89 - i * 10);
    }
    const r = await findRecall(db, m, c.id, req({ scope: "this_chat", about: "indemnity clause" }), "use the indemnity clause you wrote earlier");
    expect(r).toMatchObject({ kind: "found", source: { conversationId: c.id, messageId: c.answerId } });
    if (r.kind === "found") expect(r.text).toContain("INDEMNITY");
    // The answer just outside the window is found; ones inside it are in the history already, so never recalled.
    expect(await findRecall(db, m, c.id, req({ scope: "this_chat", about: "deposit" }), "the deposit answer before")).toMatchObject({
      kind: "found",
    });
    expect(await findRecall(db, m, c.id, req({ scope: "this_chat", about: "parking" }), "the parking answer above")).toEqual({ kind: "none" });
  });

  it('a walled matter\'s chat is "none" for a member outside the wall', async () => {
    const walled = await chat(samM, { matterId: ridgewayAcquisition, question: "Ridgeway escrow terms", answer: "Escrow holds 10% for 12 months.", minutesAgo: 30 });
    expect(await setConversationShares(db, samM, walled.id, { firm: true, members: [] })).toBe("ok");
    const current = await chat(priyaM, { question: "Hi", answer: null, minutesAgo: 1 });
    const text = "Use the Ridgeway acquisition review escrow terms from last chat";
    for (const r of [
      await findRecall(db, priyaM, current.id, req({ about: "escrow terms" }), text),
      await findRecall(db, priyaM, current.id, req({ last: true, about: "escrow" }), text),
      await findRecall(db, priyaM, current.id, req({ picked: [walled.id] }), text),
    ]) {
      expect(r).toEqual({ kind: "none" });
      expect(JSON.stringify(r)).not.toContain("Ridgeway escrow");
    }
  });

  it("another matter's chat is found only when the message names its client or matter, or it is picked", async () => {
    const m = await freshMember();
    const onMatter = await chat(m, { matterId: contractDispute, question: "Settlement offer", answer: "We offer $40,000 to settle.", minutesAgo: 30 });
    const current = await chat(m, { question: "Hi", answer: null, minutesAgo: 1 });
    const plain = await findRecall(db, m, current.id, req({ about: "settlement offer" }), "use the settlement offer from the other chat");
    expect(plain).toEqual({ kind: "none" });
    const lastPlain = await findRecall(db, m, current.id, req({ last: true }), "from last chat");
    expect(lastPlain).toEqual({ kind: "none" });
    const byMatter = await findRecall(db, m, current.id, req({ about: "settlement offer" }), "use the settlement offer from bellhaven contract dispute");
    expect(byMatter).toMatchObject({ kind: "found", source: { conversationId: onMatter.id, matterName: "Bellhaven contract dispute" } });
    const byClient = await findRecall(db, m, current.id, req({ about: "settlement offer" }), "the Bellhaven Marine Supply Inc. settlement offer");
    expect(byClient).toMatchObject({ kind: "found", source: { conversationId: onMatter.id } });
    const picked = await findRecall(db, m, current.id, req({ picked: [onMatter.id] }), "use this");
    expect(picked).toMatchObject({ kind: "found", source: { conversationId: onMatter.id } });
    // A chat on the current matter is searched without naming it.
    const sameMatter = await chat(m, { matterId: contractDispute, question: "Hi", answer: null, minutesAgo: 0 });
    const there = await findRecall(db, m, sameMatter.id, req({ about: "settlement offer" }), "the settlement offer");
    expect(there).toMatchObject({ kind: "found", source: { conversationId: onMatter.id } });
  });

  it("a shared chat and an archived chat can be recalled; a deleted chat cannot", async () => {
    const m = await freshMember();
    const shared = await chat(samM, { question: "Shared warranty clause", answer: "WARRANTY. The goods are fit for purpose.", minutesAgo: 40 });
    expect(await setConversationShares(db, samM, shared.id, { firm: false, members: [m.userId] })).toBe("ok");
    const archived = await chat(m, { question: "Archived confidentiality clause", answer: "CONFIDENTIALITY. Each party keeps...", minutesAgo: 50 });
    expect(await markConversation(db, m, archived.id, { archived: true })).toBe("ok");
    const deleted = await chat(m, { question: "Deleted arbitration clause", answer: "ARBITRATION. Disputes go to...", minutesAgo: 20 });
    expect(await deleteConversation(db, m, deleted.id)).toBe("ok");
    const current = await chat(m, { question: "Hi", answer: null, minutesAgo: 1 });
    expect(await findRecall(db, m, current.id, req({ about: "warranty" }), "the warranty clause")).toMatchObject({
      kind: "found",
      source: { conversationId: shared.id },
    });
    expect(await findRecall(db, m, current.id, req({ about: "confidentiality" }), "the confidentiality clause")).toMatchObject({
      kind: "found",
      source: { conversationId: archived.id },
    });
    expect(await findRecall(db, m, current.id, req({ about: "arbitration" }), "the arbitration clause")).toEqual({ kind: "none" });
    expect(await findRecall(db, m, current.id, req({ picked: [deleted.id] }), "this one")).toEqual({ kind: "none" });
  });

  it('picked ids are used as given (no search), and one the member cannot open is "none"', async () => {
    const m = await freshMember();
    const a = await chat(m, { question: "Board minutes", answer: "Minutes of the board meeting.", minutesAgo: 30 });
    await chat(m, { question: "Lease clause", answer: "Lease clause text.", minutesAgo: 10 });
    const current = await chat(m, { question: "Hi", answer: null, minutesAgo: 1 });
    // The about words match the other chat; the pick still wins.
    expect(await findRecall(db, m, current.id, req({ about: "lease clause", picked: [a.id] }), "use @ the lease clause")).toMatchObject({
      kind: "found",
      source: { conversationId: a.id, title: "Board minutes" },
    });
    const notMine = await chat(samM, { question: "Sam's private notes", answer: "Private.", minutesAgo: 5 });
    expect(await findRecall(db, m, current.id, req({ picked: [notMine.id] }), "this")).toEqual({ kind: "none" });
    expect(await findRecall(db, m, current.id, req({ picked: ["not-a-uuid"] }), "this")).toEqual({ kind: "none" });
  });

  it("text over 12,000 characters keeps start and end with a line saying how much is not shown", async () => {
    const m = await freshMember();
    const long = `START of the lease. ${"Clause text. ".repeat(1_200)}END of the lease.`;
    expect(long.length).toBeGreaterThan(14_000);
    const c = await chat(m, { question: "Long lease draft", answer: long, minutesAgo: 30 });
    const current = await chat(m, { question: "Hi", answer: null, minutesAgo: 1 });
    const r = await findRecall(db, m, current.id, req({ picked: [c.id] }), "use it");
    expect(r.kind).toBe("found");
    if (r.kind !== "found") return;
    expect(r.text.length).toBeLessThanOrEqual(RECALL_TEXT_MAX);
    expect(r.text.startsWith("START of the lease.")).toBe(true);
    expect(r.text.endsWith("END of the lease.")).toBe(true);
    expect(r.text).toMatch(/\[[\d,]+ characters of this earlier answer are not shown here\.\]/);
  });

  it("an unknown or unreadable current chat finds nothing", async () => {
    const m = await freshMember();
    expect(await findRecall(db, m, "not-a-uuid", req({ last: true }), "last chat")).toEqual({ kind: "none" });
    const samsChat = await chat(samM, { question: "Hi", answer: null, minutesAgo: 1 });
    expect(await findRecall(db, m, samsChat.id, req({ last: true }), "last chat")).toEqual({ kind: "none" });
  });
});
