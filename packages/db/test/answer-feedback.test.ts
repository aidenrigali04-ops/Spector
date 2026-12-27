import { beforeAll, describe, expect, it } from "vitest";
import {
  addAnswerFeedback,
  addMessage,
  buildChatContext,
  createConversation,
  deleteConversation,
  FEEDBACK_REASON_MAX,
  listAnswerFeedback,
  listWork,
  recordWork,
  SEED,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, testSpectorDb } from "./harness";

/**
 * Feedback on answers (`answer_feedback`, chat phase 1): a member writes and reads only their own, only on an
 * answer in a chat they can read; the wall follows the chat's current matter; no updates or deletes by
 * members; nothing for anon. Also: the work log takes the general answer's purpose.
 */
const { sam, priya } = SEED.people;
const firmId = SEED.firmId;
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;

let pg: Awaited<ReturnType<typeof createTestDb>>;
let db: SpectorDb;
let samsChat: string;
let samsQuestion: string;
let samsAnswer: string;

const idOf = (r: { id: string } | { error: string }) => {
  if (!("id" in r)) throw new Error(r.error);
  return r.id;
};

/** A chat of `m`'s with one question and one general answer. */
async function chatWithAnswer(m: { userId: string; firmId: string }) {
  const chat = idOf(await createConversation(db, m, { matterId: null }));
  const question = (await addMessage(db, m, chat, "user", { text: "Hi", slash: null, mode: "quick", document: null })).id;
  const answer = (
    await addMessage(db, m, chat, "assistant", {
      kind: "answer",
      answer: { kind: "general", text: "Hello.", general: true, citations: [], quotes: [] },
      sources: [],
      final: true,
    })
  ).id;
  return { chat, question, answer };
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  ({ chat: samsChat, question: samsQuestion, answer: samsAnswer } = await chatWithAnswer(samM));
}, 120_000);

describe("answer feedback: writing", () => {
  it("records a thumbs up, and a thumbs down with a reason and a sentence; the member reads both, newest first", async () => {
    expect(await addAnswerFeedback(db, samM, { messageId: samsAnswer, rating: "up" })).toMatchObject({ id: expect.any(String) });
    expect(await addAnswerFeedback(db, samM, { messageId: samsAnswer, rating: "down", reason: "  Wrong date. ", sentenceIndex: 1 })).toMatchObject({
      id: expect.any(String),
    });
    const rows = await listAnswerFeedback(db, samM, samsAnswer);
    expect(rows.map((r) => [r.rating, r.reason, r.sentenceIndex, r.conversationId])).toEqual([
      ["down", "Wrong date.", 1, samsChat],
      ["up", null, null, samsChat],
    ]);
  });

  it("refuses input past the limits, and feedback on a question, an unknown id or a non-id, alike", async () => {
    expect(await addAnswerFeedback(db, samM, { messageId: samsAnswer, rating: "down", reason: "x".repeat(FEEDBACK_REASON_MAX + 1) })).toBe("invalid");
    expect(await addAnswerFeedback(db, samM, { messageId: samsAnswer, rating: "up", sentenceIndex: -1 })).toBe("invalid");
    expect(await addAnswerFeedback(db, samM, { messageId: samsAnswer, rating: "meh" as never })).toBe("invalid");
    expect(await addAnswerFeedback(db, samM, { messageId: samsQuestion, rating: "up" })).toBe("not_found");
    expect(await addAnswerFeedback(db, samM, { messageId: crypto.randomUUID(), rating: "up" })).toBe("not_found");
    expect(await addAnswerFeedback(db, samM, { messageId: "nope", rating: "up" })).toBe("not_found");
    // Named with the wrong chat: not found, though the member can read both.
    const other = idOf(await createConversation(db, samM, { matterId: null }));
    expect(await addAnswerFeedback(db, samM, { messageId: samsAnswer, conversationId: other, rating: "up" })).toBe("not_found");
  });

  it("takes the chat and firm from the message, whatever the caller writes", async () => {
    const other = idOf(await createConversation(db, samM, { matterId: null }));
    const row = await asUser(pg, sam, async (tx) => {
      const r = await tx.query<{ conversation_id: string }>(
        "insert into public.answer_feedback (workspace_id, member_id, conversation_id, message_id, rating) values ($1, $2, $3, $4, 'up') returning conversation_id::text",
        [firmId, sam, other, samsAnswer],
      );
      return r.rows[0]!;
    });
    expect(row.conversation_id).toBe(samsChat);
  });
});

describe("answer feedback: the walls", () => {
  it("another member can neither give feedback on the answer nor read the author's", async () => {
    expect(await addAnswerFeedback(db, priyaM, { messageId: samsAnswer, rating: "down" })).toBe("not_found");
    expect(await listAnswerFeedback(db, priyaM, samsAnswer)).toEqual([]);
    const direct = await asUser(pg, priya, (tx) =>
      tx
        .query("insert into public.answer_feedback (workspace_id, member_id, conversation_id, message_id, rating) values ($1, $2, $3, $4, 'down')", [
          firmId,
          priya,
          samsChat,
          samsAnswer,
        ])
        .then(
          () => "ok",
          (err: { code?: string }) => err.code,
        ),
    );
    expect(direct).toBe("42501");
    const seen = await asUser(pg, priya, (tx) => tx.query("select id from public.answer_feedback"));
    expect(seen.rows).toEqual([]);
  });

  it("no one writes as someone else", async () => {
    const forged = await asUser(pg, priya, (tx) =>
      tx
        .query("insert into public.answer_feedback (workspace_id, member_id, conversation_id, message_id, rating) values ($1, $2, $3, $4, 'up')", [
          firmId,
          sam,
          samsChat,
          samsAnswer,
        ])
        .then(
          () => "ok",
          (err: { code?: string }) => err.code,
        ),
    );
    expect(forged).toBe("42501");
  });

  it("members can't change or delete feedback, not even their own", async () => {
    const changed = await asUser(pg, sam, (tx) =>
      tx.query("update public.answer_feedback set rating = 'up'").then(
        () => "ok",
        (err: { code?: string }) => err.code,
      ),
    );
    const deleted = await asUser(pg, sam, (tx) =>
      tx.query("delete from public.answer_feedback").then(
        () => "ok",
        (err: { code?: string }) => err.code,
      ),
    );
    expect([changed, deleted]).toEqual(["42501", "42501"]);
    expect(await listAnswerFeedback(db, samM, samsAnswer)).toHaveLength(2); // the direct insert above was rolled back
  });

  it("anon reads and writes nothing", async () => {
    const read = await asAnon(pg, (tx) =>
      tx.query("select id from public.answer_feedback").then(
        () => "ok",
        (err: { code?: string }) => err.code,
      ),
    );
    expect(read).toBe("42501");
  });

  it("follows the chat's filing: a chat filed later into a matter the author is walled off from hides its feedback", async () => {
    const { chat, answer } = await chatWithAnswer(priyaM);
    expect(await addAnswerFeedback(db, priyaM, { messageId: answer, rating: "up" })).toMatchObject({ id: expect.any(String) });
    expect(await listAnswerFeedback(db, priyaM, answer)).toHaveLength(1);
    // Filed by the server into Ridgeway, which walls Priya off.
    await pg.query("update public.conversations set matter_id = $1 where id = $2", [ridgeway, chat]);
    expect(await listAnswerFeedback(db, priyaM, answer)).toEqual([]);
    const seen = await asUser(pg, priya, (tx) => tx.query("select id from public.answer_feedback where conversation_id = $1", [chat]));
    expect(seen.rows).toEqual([]);
    expect(await addAnswerFeedback(db, priyaM, { messageId: answer, rating: "down" })).toBe("not_found");
    // The row is still there (the server sees it): hidden by the wall, not deleted.
    const kept = await pg.query("select id from public.answer_feedback where conversation_id = $1", [chat]);
    expect(kept.rows).toHaveLength(1);
  });

  it("goes with its chat when the member deletes the chat", async () => {
    const { chat, answer } = await chatWithAnswer(samM);
    await addAnswerFeedback(db, samM, { messageId: answer, rating: "down" });
    expect(await deleteConversation(db, samM, chat)).toBe("ok");
    const left = await pg.query("select id from public.answer_feedback where conversation_id = $1", [chat]);
    expect(left.rows).toEqual([]);
  });
});

describe("the work log takes the general answer's purpose", () => {
  it("records a chat_general row", async () => {
    await recordWork(db, {
      at: new Date().toISOString(),
      purpose: "chat_general",
      firmId,
      memberId: sam,
      matterId: null,
      runId: null,
      conversationId: samsChat,
      tier: "mid",
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0,
      durationMs: 1,
      firstTokenMs: null,
      servedByFallback: false,
      outcome: "stopped",
    });
    const rows = await listWork(db, samM, { limit: 50 });
    expect(rows.some((r) => r.purpose === "chat_general" && r.outcome === "stopped")).toBe(true);
  });
});

describe("a stored general answer", () => {
  it("is a history turn by its text on the chat's next question", async () => {
    const ctx = await buildChatContext(db, samM, samsChat, []);
    expect(ctx!.history.turns).toEqual([
      { role: "user", text: "Hi" },
      { role: "assistant", text: "Hello.", general: true },
    ]);
  });

  it("keeps the chat's first message in view once it falls out of the last six turns", async () => {
    const chat = idOf(await createConversation(db, samM, { matterId: null }));
    await addMessage(db, samM, chat, "user", { text: "I act for Harbor Point Bakery against its landlord.", slash: null, mode: "quick", document: null });
    await addMessage(db, samM, chat, "assistant", { kind: "answer", answer: { kind: "general", text: "Understood.", general: true, citations: [], quotes: [] }, sources: [], final: true });
    const early = await buildChatContext(db, samM, chat, []);
    expect(early!.history.opening).toBeUndefined();
    for (let i = 1; i <= 3; i++) {
      await addMessage(db, samM, chat, "user", { text: `Question ${i}`, slash: null, mode: "quick", document: null });
      await addMessage(db, samM, chat, "assistant", { kind: "answer", answer: { kind: "general", text: `Reply ${i}`, general: true, citations: [], quotes: [] }, sources: [], final: true });
    }
    const later = await buildChatContext(db, samM, chat, []);
    expect(later!.history.turns).toHaveLength(6);
    expect(later!.history.turns[0]).toMatchObject({ role: "user", text: "Question 1" });
    expect(later!.history.opening).toBe("I act for Harbor Point Bakery against its landlord.");
  });

  it("carries what its source checks found into the next question: what didn't verify, with the reason, and how many did", async () => {
    const chat = idOf(await createConversation(db, samM, { matterId: null }));
    await addMessage(db, samM, chat, "user", { text: "Does a commercial landlord have to mitigate?", slash: null, mode: "quick", document: null });
    const cite = (rawText: string, badge: string, checks: Record<string, unknown>) => ({ type: "source", citation: { id: rawText, rawText, badge, checks } });
    await addMessage(db, samM, chat, "assistant", {
      kind: "answer",
      answer: { kind: "general", text: "Yes, under Holy Properties.", general: true, citations: [], quotes: [] },
      sources: [
        cite("Holy Properties Ltd. v. Kenneth Cole Productions, 87 N.Y.2d 130 (1995)", "unverified", {
          existence: { outcome: "pass", reason: "Found." },
          proposition_support: { outcome: "fail", reason: "The court held a commercial landlord has no duty to mitigate; the answer says it does." },
        }),
        cite("Alpha v. Beta, 1 N.Y.2d 1 (1956)", "verified", { existence: { outcome: "pass", reason: "Found." } }),
        // The same case again, for a second point that fails: its own check, kept.
        { type: "mention", citation: { id: "alpha-2", rawText: "Alpha v. Beta, 1 N.Y.2d 1 (1956)", badge: "unverified", checks: { proposition_support: { outcome: "fail", reason: "The court said nothing about notice." } } } },
        cite("Epsilon v. Zeta, 2 N.Y.2d 2 (1957)", "caution", {
          quote_fidelity: { outcome: "not_applicable", reason: "The brief quotes nothing from this case." },
          proposition_support: { outcome: "warn", reason: "The court held this only for residential leases." },
        }),
        cite("Eta v. Theta, 3 N.Y.2d 3 (1958)", "out_of_coverage", {}),
        cite("Gamma v. Delta, 9 F.9th 9 (2099)", "unverified", { existence: { outcome: "fail", reason: "No case is reported at that page." } }),
        { type: "text_unchecked" },
      ] as never,
      final: true,
    });
    const ctx = await buildChatContext(db, samM, chat, []);
    expect(ctx!.history.turns[1]!.checked).toEqual([
      "Gamma v. Delta, 9 F.9th 9 (2099): Not found. No case is reported at that page.",
      "Holy Properties Ltd. v. Kenneth Cole Productions, 87 N.Y.2d 130 (1995): Mismatch. The court held a commercial landlord has no duty to mitigate; the answer says it does.",
      "Alpha v. Beta, 1 N.Y.2d 1 (1956): Mismatch. The court said nothing about notice.",
      "Epsilon v. Zeta, 2 N.Y.2d 2 (1957): Needs review. The court held this only for residential leases.",
      "1 could not be checked.",
      "1 other citation verified.",
    ]);
    expect(ctx!.history.turns[0]!.checked).toBeUndefined();
  });

  it("is marked general from its stored kind; a fixed-order reply (it may quote a document) never is", async () => {
    const chat = idOf(await createConversation(db, samM, { matterId: null }));
    await addMessage(db, samM, chat, "user", { text: "When does the lease end?", slash: null, mode: "quick", document: { name: "lease.txt", sha256: "0".repeat(64) } });
    await addMessage(db, samM, chat, "assistant", {
      kind: "answer",
      answer: { bottomLine: "On 31 March 2027.", why: [], missing: [], nextStep: "Diary it.", notInRecord: false },
      sources: [],
      final: true,
    });
    await addMessage(db, samM, chat, "user", { text: "Write an email.", slash: null, mode: "quick", document: null });
    await addMessage(db, samM, chat, "assistant", {
      kind: "answer",
      answer: { kind: "general", text: "Dear team,", general: true, citations: [], quotes: [] },
      sources: [],
      final: true,
    });
    const ctx = await buildChatContext(db, samM, chat, []);
    expect(ctx!.history.turns).toEqual([
      { role: "user", text: "When does the lease end?" },
      { role: "assistant", text: "On 31 March 2027.\nDiary it." },
      { role: "user", text: "Write an email." },
      { role: "assistant", text: "Dear team,", general: true },
    ]);
  });

  it("is never general when its question was sent with a document (stored before 2026-12-07, it may hold the document's words)", async () => {
    const chat = idOf(await createConversation(db, samM, { matterId: null }));
    await addMessage(db, samM, chat, "user", { text: "Rewrite clause 5.", slash: null, mode: "quick", document: { name: "lease.txt", sha256: "0".repeat(64) } });
    await addMessage(db, samM, chat, "assistant", {
      kind: "answer",
      answer: { kind: "general", text: "Clause 5: the landlord may enter on notice.", general: true, citations: [], quotes: [] },
      sources: [],
      final: true,
    });
    const ctx = await buildChatContext(db, samM, chat, []);
    expect(ctx!.history.turns).toEqual([
      { role: "user", text: "Rewrite clause 5." },
      { role: "assistant", text: "Clause 5: the landlord may enter on notice." },
    ]);
  });

  it("says what a text the member asked for was written from; one written from a document is never general", async () => {
    const chat = idOf(await createConversation(db, samM, { matterId: null }));
    const lease = { id: "5eed0000-0000-4000-8000-0000000d0c03", name: "Lease amendment", part: null };
    const ask = (text: string, more: object = {}) => addMessage(db, samM, chat, "user", { text, slash: null, mode: "quick", document: null, ...more });
    const reply = (text: string, more: object = {}) =>
      addMessage(db, samM, chat, "assistant", { kind: "answer", answer: { kind: "general", text, general: true, citations: [], quotes: [], ...more }, sources: [], final: true });
    await ask("Email Sam the end date.", { reads: [lease], writes: true });
    await reply("The term ends on 31 March 2027.", { writtenFrom: ["Lease amendment"] });
    // Asked for with nothing attached: it holds only what the member typed.
    await ask("Email Sam that I'm out on Friday.", { writes: true });
    await reply("I'm out on Friday.", { writtenFrom: [] });
    // Damaged: which documents it holds isn't known, and its question named one.
    await ask("Email Priya the same.", { reads: [lease], writes: true });
    await reply("The same.", { writtenFrom: "Lease amendment" });
    const ctx = await buildChatContext(db, samM, chat, []);
    expect(ctx!.history.turns.filter((t) => t.role === "assistant")).toEqual([
      { role: "assistant", text: "The term ends on 31 March 2027.", writtenFrom: ["Lease amendment"] },
      { role: "assistant", text: "I'm out on Friday.", general: true, writtenFrom: [] },
      { role: "assistant", text: "The same." },
    ]);
  });

  it("knows its question past the last six turns, and reads a malformed stored answer as not general, without throwing", async () => {
    const chat = idOf(await createConversation(db, samM, { matterId: null }));
    const ask = (text: string) => addMessage(db, samM, chat, "user", { text, slash: null, mode: "quick", document: null });
    const general = (text: string) =>
      addMessage(db, samM, chat, "assistant", { kind: "answer", answer: { kind: "general", text, general: true, citations: [], quotes: [] }, sources: [], final: true });
    await ask("Q1");
    await general("A1");
    await ask("Q2");
    await addMessage(db, samM, chat, "assistant", { kind: "answer", answer: null as never, sources: [], final: true });
    await ask("Q3");
    await addMessage(db, samM, chat, "assistant", { kind: "answer", answer: "text" as never, sources: [], final: true });
    await ask("Q4");
    const ctx = await buildChatContext(db, samM, chat, []);
    // The last six start at A1, whose question (Q1, no document) is outside them; the malformed replies have
    // no text and are dropped.
    expect(ctx!.history.turns).toEqual([
      { role: "assistant", text: "A1", general: true },
      { role: "user", text: "Q2" },
      { role: "user", text: "Q3" },
      { role: "user", text: "Q4" },
    ]);
  });
});
