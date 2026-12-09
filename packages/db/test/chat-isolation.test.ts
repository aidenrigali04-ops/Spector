import { beforeAll, describe, expect, it } from "vitest";
import { addMemory, addMessage, buildChatContext, chatDocument, createConversation, saveChatDocument, SEED, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Context isolation between one member's chats (owner, 2026-12-08: "things get mixed between chats"). A chat's
 * history, summary and stored document belong to that chat only: none of chat A's reaches chat B's context, the one
 * object every prompt of B's turns is built from. What crosses chats is only what the member chose to keep with
 * /remember (all their chats, or one matter's chats), and a matter's own facts in that matter's chats.
 */
const { dana } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const dispute = SEED.matters.contractDispute;

const A_QUESTION = "A-ONLY question: what does the Zephyr supply contract say about late delivery?";
const A_ANSWER = "A-ONLY answer: the Zephyr contract allows 10 days of grace.";
const A_SUMMARY = "A-ONLY summary: the member reviewed the Zephyr contract.";
const A_DOCUMENT = "Zephyr supply contract.pdf";
const REMEMBERED = "Always cite New York cases first.";

let pg: TestPg;
let db: SpectorDb;

const chatOn = async (matterId: string | null): Promise<string> => {
  const r = await createConversation(db, danaM, { matterId });
  if (!("id" in r)) throw new Error(String(r));
  return r.id;
};

/** Chat A: a turn, a summary and a stored document. */
async function fillChat(id: string): Promise<void> {
  await addMessage(db, danaM, id, "user", { text: A_QUESTION, slash: null, mode: "quick", document: { name: A_DOCUMENT, sha256: "a".repeat(64) } });
  await addMessage(db, danaM, id, "assistant", { kind: "answer", answer: { kind: "general", text: A_ANSWER, general: true, citations: [], quotes: [] }, sources: [], final: true });
  await pg.query("update public.conversations set summary = $2 where id = $1", [id, A_SUMMARY]);
  expect(await saveChatDocument(db, danaM, { conversationId: id, name: A_DOCUMENT, sha256: "a".repeat(64), chars: 100, fileRef: "file-a" })).not.toBeNull();
}

const A_MARKERS = ["A-ONLY", "Zephyr", "file-a"];

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  expect(await addMemory(db, danaM, { text: REMEMBERED, matterId: null })).toBe("ok");
}, 120_000);

describe("one member's chats never share context", () => {
  it("chat A's history, summary and document never reach chat B (unfiled chats)", async () => {
    const a = await chatOn(null);
    const b = await chatOn(null);
    await fillChat(a);
    const ctxA = await buildChatContext(db, danaM, a, []);
    expect(JSON.stringify(ctxA)).toContain("A-ONLY question");
    expect(ctxA!.history.summary).toBe(A_SUMMARY);

    const ctxB = await buildChatContext(db, danaM, b, []);
    const seen = JSON.stringify(ctxB);
    for (const marker of A_MARKERS) expect(seen, marker).not.toContain(marker);
    expect(ctxB!.history).toEqual({ summary: null, turns: [] });
    expect(ctxB!.documents).toEqual([]);
    expect(await chatDocument(db, danaM, b)).toBeNull();
    // The one thing that crosses chats: what the member kept with /remember.
    expect(ctxB!.memories).toEqual([REMEMBERED]);
  });

  it("two chats on the same matter share the matter's facts and /remember items, never each other's turns or document", async () => {
    const a = await chatOn(dispute);
    const b = await chatOn(dispute);
    await fillChat(a);
    expect(await addMemory(db, danaM, { text: "The dispute turns on the June deliveries.", matterId: dispute })).toBe("ok");
    const ctxA = await buildChatContext(db, danaM, a, []);
    const ctxB = await buildChatContext(db, danaM, b, []);
    const seen = JSON.stringify(ctxB);
    for (const marker of A_MARKERS) expect(seen, marker).not.toContain(marker);
    expect(ctxB!.history.turns).toEqual([]);
    expect(ctxB!.facts).toEqual(ctxA!.facts);
    expect(ctxB!.memories).toEqual([REMEMBERED, "The dispute turns on the June deliveries."]);
    // A matter's /remember item stays in that matter's chats.
    const unfiled = await buildChatContext(db, danaM, await chatOn(null), []);
    expect(unfiled!.memories).toEqual([REMEMBERED]);
  });

  it("a turn's document goes only to the chat it was sent with", async () => {
    const a = await chatOn(null);
    const b = await chatOn(null);
    const withDoc = await buildChatContext(db, danaM, a, [{ name: A_DOCUMENT, text: "A-ONLY clause text." }]);
    expect(withDoc!.documents).toHaveLength(1);
    const ctxB = await buildChatContext(db, danaM, b, []);
    expect(ctxB!.documents).toEqual([]);
    expect(JSON.stringify(ctxB)).not.toContain("A-ONLY");
  });
});
