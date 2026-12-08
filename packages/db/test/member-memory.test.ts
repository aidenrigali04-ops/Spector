import { beforeAll, describe, expect, it } from "vitest";
import {
  addMemory,
  addMessage,
  buildChatContext,
  CONTEXT_MEMORIES_MAX,
  createConversation,
  deleteMemory,
  getPreferences,
  listMemories,
  SEED,
  setPreferences,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * C6: answer preferences and remembered items. Each belongs to one member: nobody else reads, adds or
 * deletes them. A memory saved in a matter chat belongs to that matter: it follows the matter's wall and
 * never reaches another matter's chat. A walled matter's id answers exactly like a missing one.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const dispute = SEED.matters.contractDispute;
const lease = SEED.matters.leaseRenewal;
const MISSING = "0badc0de-0000-4000-8000-000000000000";

let pg: TestPg;
let db: SpectorDb;

const chatOn = async (m: { userId: string; firmId: string }, matterId: string | null): Promise<string> => {
  const r = await createConversation(db, m, { matterId });
  if (!("id" in r)) throw new Error(String(r));
  return r.id;
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  expect(await addMemory(db, danaM, { text: "I practise in New York.", matterId: null })).toBe("ok");
  expect(await addMemory(db, danaM, { text: "Ridgeway's counsel is Lee & Park.", matterId: ridgeway })).toBe("ok");
  expect(await addMemory(db, danaM, { text: "The dispute is about late deliveries.", matterId: dispute })).toBe("ok");
}, 120_000);

describe("preferences", () => {
  it("default to standard length, Bluebook and no jurisdiction, and save per member", async () => {
    expect(await getPreferences(db, samM)).toEqual({ answerLength: "standard", defaultJurisdiction: null, citationStyle: "bluebook" });
    expect(await setPreferences(db, danaM, { answerLength: "short", defaultJurisdiction: " California ", citationStyle: "plain" })).toBe("ok");
    expect(await getPreferences(db, danaM)).toEqual({ answerLength: "short", defaultJurisdiction: "California", citationStyle: "plain" });
    expect(await setPreferences(db, danaM, { answerLength: "short", defaultJurisdiction: "", citationStyle: "bluebook" })).toBe("ok");
    expect(await getPreferences(db, danaM)).toEqual({ answerLength: "short", defaultJurisdiction: null, citationStyle: "bluebook" });
    expect(await getPreferences(db, samM)).toEqual({ answerLength: "standard", defaultJurisdiction: null, citationStyle: "bluebook" });
  });

  it("Sam can't read or change Dana's preferences, even with SQL", async () => {
    const read = await asUser(pg, sam, (tx) => tx.query("select * from public.member_preferences where user_id = $1", [dana]));
    expect(read.rows).toHaveLength(0);
    const changed = await asUser(pg, sam, (tx) => tx.query("update public.member_preferences set answer_length = 'standard' where user_id = $1", [dana]));
    expect(changed.affectedRows ?? 0).toBe(0);
    const forged = await asUser(pg, sam, (tx) =>
      tx
        .query("insert into public.member_preferences (user_id, workspace_id) values ($1, $2)", [dana, firmId])
        .then(() => "inserted", () => "refused"),
    );
    expect(forged).toBe("refused");
    expect((await getPreferences(db, danaM)).answerLength).toBe("short");
  });
});

describe("remembered items", () => {
  it("are listed newest first with their matter, and Sam can't read or delete Dana's", async () => {
    const mine = await listMemories(db, danaM);
    expect(mine.map((r) => r.text)).toEqual(["The dispute is about late deliveries.", "Ridgeway's counsel is Lee & Park.", "I practise in New York."]);
    expect(mine[0]).toMatchObject({ matterId: dispute, matterName: "Bellhaven contract dispute" });
    expect(mine[2]).toMatchObject({ matterId: null, matterName: null });
    expect(await listMemories(db, samM)).toEqual([]);
    const read = await asUser(pg, sam, (tx) => tx.query("select * from public.member_memories"));
    expect(read.rows).toHaveLength(0);
    expect(await deleteMemory(db, samM, mine[2]!.id)).toBe("not_allowed");
    const forged = await asUser(pg, sam, (tx) =>
      tx
        .query("insert into public.member_memories (user_id, workspace_id, text) values ($1, $2, 'x')", [dana, firmId])
        .then(() => "inserted", () => "refused"),
    );
    expect(forged).toBe("refused");
    expect(await listMemories(db, danaM)).toHaveLength(3);
  });

  it("filter to the global ones, or the global ones plus one matter's", async () => {
    expect((await listMemories(db, danaM, { matterId: null })).map((r) => r.text)).toEqual(["I practise in New York."]);
    expect((await listMemories(db, danaM, { matterId: dispute })).map((r) => r.text)).toEqual([
      "The dispute is about late deliveries.",
      "I practise in New York.",
    ]);
  });

  it("Priya can't add a memory on Ridgeway: the same answer as a missing matter, with SQL too", async () => {
    expect(await addMemory(db, priyaM, { text: "Ridgeway note", matterId: ridgeway })).toBe("not_allowed");
    expect(await addMemory(db, priyaM, { text: "Ridgeway note", matterId: MISSING })).toBe("not_allowed");
    const tryInsert = (matterId: string) =>
      asUser(pg, priya, (tx) =>
        tx
          .query("insert into public.member_memories (workspace_id, matter_id, text) values ($1, $2, 'x')", [firmId, matterId])
          .then(() => "inserted", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`),
      );
    const walled = await tryInsert(ridgeway);
    expect(walled).not.toBe("inserted");
    expect(walled).toBe(await tryInsert(MISSING));
    expect(await listMemories(db, priyaM)).toEqual([]);
  });

  it("refuse empty and overlong text, and a member deletes their own", async () => {
    expect(await addMemory(db, samM, { text: "  ", matterId: null })).toBe("invalid");
    expect(await addMemory(db, samM, { text: "x".repeat(501), matterId: null })).toBe("invalid");
    expect(await addMemory(db, samM, { text: "Short answers on Fridays.", matterId: null })).toBe("ok");
    const [row] = await listMemories(db, samM);
    expect(await deleteMemory(db, samM, row!.id)).toBe("ok");
    expect(await listMemories(db, samM)).toEqual([]);
  });

  it("a matter memory leaves the list when the member is walled off from the matter", async () => {
    // Priya is on the lease renewal team; she remembers something there, then leaves the team.
    expect(await addMemory(db, priyaM, { text: "Landlord wants five years.", matterId: lease })).toBe("ok");
    expect(await listMemories(db, priyaM)).toHaveLength(1);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [lease, priya]);
    expect(await listMemories(db, priyaM)).toEqual([]);
    await pg.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $3)", [lease, priya, dana]);
  });
});

describe("the chat context", () => {
  it("carries the member's preferences, global memories and only this matter's", async () => {
    await setPreferences(db, danaM, { answerLength: "short", defaultJurisdiction: null, citationStyle: "plain" });
    const disputeChat = await chatOn(danaM, dispute);
    const ctx = (await buildChatContext(db, danaM, disputeChat, []))!;
    expect(ctx.preferences).toEqual({ answerLength: "short", citationStyle: "plain" });
    expect(ctx.memories).toEqual(["I practise in New York.", "The dispute is about late deliveries."]);
    expect(ctx.memories.join(" ")).not.toContain("Ridgeway");

    const unfiled = (await buildChatContext(db, danaM, await chatOn(danaM, null), []))!;
    expect(unfiled.memories).toEqual(["I practise in New York."]);

    const ridgewayCtx = (await buildChatContext(db, danaM, await chatOn(danaM, ridgeway), []))!;
    expect(ridgewayCtx.memories).toEqual(["I practise in New York.", "Ridgeway's counsel is Lee & Park."]);

    // Another member's memories never reach their chat.
    const samCtx = (await buildChatContext(db, samM, await chatOn(samM, dispute), []))!;
    expect(samCtx.memories).toEqual([]);
    expect(samCtx.preferences).toEqual({ answerLength: "standard", citationStyle: "bluebook" });
  });

  it("uses the default jurisdiction only when the matter sets none", async () => {
    await setPreferences(db, samM, { answerLength: "standard", defaultJurisdiction: "Texas", citationStyle: "bluebook" });
    const chat = await chatOn(samM, dispute);
    expect((await buildChatContext(db, samM, chat, []))!.jurisdiction).toBe("Texas");
    await pg.query(
      "insert into public.matter_facts (matter_id, workspace_id, kind, label, value, approved_by) values ($1, $2, 'jurisdiction', 'Governing law', 'New York', $3)",
      [dispute, firmId, dana],
    );
    expect((await buildChatContext(db, samM, chat, []))!.jurisdiction).toBe("New York");
    await setPreferences(db, samM, { answerLength: "standard", defaultJurisdiction: null, citationStyle: "bluebook" });
  });

  it("gives the model at most CONTEXT_MEMORIES_MAX memories, the newest", async () => {
    for (let i = 0; i < CONTEXT_MEMORIES_MAX + 3; i++) {
      expect(await addMemory(db, samM, { text: `Note ${i}`, matterId: null })).toBe("ok");
      // An item is stamped with now(); a fast machine can stamp two alike, and ties have no order.
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const ctx = (await buildChatContext(db, samM, await chatOn(samM, null), []))!;
    expect(ctx.memories).toHaveLength(CONTEXT_MEMORIES_MAX);
    expect(ctx.memories.at(-1)).toBe(`Note ${CONTEXT_MEMORIES_MAX + 2}`);
    expect(ctx.memories).not.toContain("Note 0");
  });

  it("leaves /remember turns out of the history", async () => {
    const chat = await chatOn(danaM, null);
    await addMessage(db, danaM, chat, "user", { text: "/remember I bill in tenths.", slash: "remember", mode: "quick", document: null });
    await addMessage(db, danaM, chat, "assistant", { kind: "clarify", question: "Remembered. See or delete it in Settings.", slash: "remember" });
    await addMessage(db, danaM, chat, "user", { text: "What is a tolling agreement?", slash: null, mode: "quick", document: null });
    const ctx = (await buildChatContext(db, danaM, chat, []))!;
    expect(ctx.history.turns).toEqual([{ role: "user", text: "What is a tolling agreement?" }]);
  });
});
