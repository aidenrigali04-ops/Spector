import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addMessage, createConversation, openLocalDb, recordWork, SEED, seedLocalFirm, setConversationShares, settleAnswer, type LocalDb } from "@spector/db";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** The Defense Report page: an answer the member may read, and not found for everything else, the same way. */

vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
const { firmId } = SEED;
const SAM = { userId: SEED.people.sam, firmId, firmName: "Marrow & Lisle LLP", name: "Sam Reyes", email: "s@x", role: "attorney" };
const PRIYA = { userId: SEED.people.priya, firmId, firmName: "Marrow & Lisle LLP", name: "Priya Natarajan", email: "p@x", role: "paralegal" };
let member: { userId: string; firmId: string; firmName: string; name: string; email: string; role: string } | null = SAM;
vi.mock("@/lib/member", () => ({ currentMember: async () => member }));
let db: LocalDb;
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => db }));
vi.mock("@/lib/chat-server", () => ({ chatOn: () => true }));

const { DefenseReportScreen } = await import("./defense-report-screen");

let chatId = "";
let answerId = "";
let clarifyId = "";

beforeAll(async () => {
  db = await openLocalDb(join(mkdtempSync(join(tmpdir(), "spector-defense-")), "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  // On Ridgeway, walled from Priya.
  ({ id: chatId } = (await createConversation(db, SAM, { matterId: SEED.matters.ridgewayAcquisition })) as { id: string });
  await addMessage(db, SAM, chatId, "user", { text: "Who signed the purchase agreement?", slash: null, mode: "quick", document: null });
  ({ id: answerId } = await addMessage(db, SAM, chatId, "assistant", {
    kind: "answer",
    final: false,
    sources: [],
    answer: {
      bottomLine: "Both officers signed it.",
      why: [{ point: "The signature page shows both.", source: { kind: "none" } }],
      missing: [],
      nextStep: "Confirm the officers' authority.",
      notInRecord: true,
    },
  }));
  await settleAnswer(db, SAM, answerId, []);
  await recordWork(db, {
    at: new Date().toISOString(), purpose: "compose", firmId, memberId: SAM.userId, matterId: SEED.matters.ridgewayAcquisition, runId: null,
    conversationId: chatId, tier: "top", inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0,
    durationMs: 1, firstTokenMs: null, servedByFallback: false, outcome: "ok",
  });
  await addMessage(db, SAM, chatId, "user", { text: "And the date?", slash: null, mode: "quick", document: null });
  ({ id: clarifyId } = await addMessage(db, SAM, chatId, "assistant", { kind: "clarify", question: "Which date?" }));
}, 60_000);

afterAll(async () => {
  await db?.close();
});

const render = async (id: string, messageId: string) =>
  renderToString(await DefenseReportScreen({ params: Promise.resolve({ id, messageId }), env: {} }));

describe("the Defense Report page", () => {
  it("shows the member's answer with its question, statuses, next step and the AI used", async () => {
    member = SAM;
    const html = await render(chatId, answerId);
    expect(html).toContain("Who signed the purchase agreement?");
    expect(html).toContain("Both officers signed it.");
    expect(html).toContain("Unverified");
    expect(html).toContain("Confirm the officers&#x27; authority.");
    expect(html).toContain("Writing an answer: 1 call");
    expect(html).toContain("Ridgeway");
  });

  it("shows the AI used to a member (not an admin) the chat is shared with, and is not found for them before it is", async () => {
    // On an open matter Priya can read; she is a paralegal, so she reads none of Sam's work-log rows herself.
    const { id: open } = (await createConversation(db, SAM, { matterId: SEED.matters.contractDispute })) as { id: string };
    await addMessage(db, SAM, open, "user", { text: "What is the notice period?", slash: null, mode: "quick", document: null });
    const { id: reply } = await addMessage(db, SAM, open, "assistant", {
      kind: "answer",
      final: true,
      sources: [],
      answer: { bottomLine: "Thirty days.", why: [], missing: [], nextStep: "", notInRecord: true },
    });
    await recordWork(db, {
      at: new Date().toISOString(), purpose: "route", firmId, memberId: SAM.userId, matterId: SEED.matters.contractDispute, runId: null,
      conversationId: open, tier: "small", inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0,
      durationMs: 1, firstTokenMs: null, servedByFallback: false, outcome: "ok",
    });
    member = PRIYA;
    await expect(render(open, reply)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(await setConversationShares(db, SAM, open, { firm: false, members: [SEED.people.priya] })).toBe("ok");
    const html = await render(open, reply);
    expect(html).toContain("Reading the question: 1 call");
    expect(html).not.toContain("No AI calls");
  });

  it("is not found behind the wall, for a visitor, for a message that isn't an answer, and for an unknown id", async () => {
    member = PRIYA;
    await expect(render(chatId, answerId)).rejects.toThrow("NEXT_NOT_FOUND");
    member = null;
    await expect(render(chatId, answerId)).rejects.toThrow("NEXT_NOT_FOUND");
    member = SAM;
    await expect(render(chatId, clarifyId)).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(render(chatId, crypto.randomUUID())).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(render("not-a-uuid", answerId)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
