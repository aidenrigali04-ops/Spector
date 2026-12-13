import { beforeAll, describe, expect, it } from "vitest";
import {
  addMessage,
  buildChatContext,
  createConversation,
  getConversation,
  listConversations,
  removeFromTeam,
  SEED,
  type SpectorDb,
} from "../src";
import { createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * The wall in a chat: the model receives only what buildChatContext returns, and it returns only rows the
 * signed-in member may read. Priya is walled off from Ridgeway; so is an admin who is not on its team.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const ADMIN = "3a110000-0000-4000-8000-0000000000ae";
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const adminM = { userId: ADMIN, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const SECRET = "Ridgeway pays 41 million";
const DOCS = [{ name: "Notes.txt", text: "Priya's own notes." }];

let pg: TestPg;
let db: SpectorDb;
let samsRidgeway: string;
let priyaConversations: string[];
let priyaOnDispute: string;

function idOf(r: { id: string } | { error: string }): string {
  if (!("id" in r)) throw new Error(`expected an id, got ${r.error}`);
  return r.id;
}

async function fileCheck(runRef: string, matterId: string, documentName: string, line: string, by = sam): Promise<void> {
  const id = crypto.randomUUID();
  await db.asMember(by, async (q) => {
    await q.query(
      `insert into public.verification_runs (id, workspace_id, task, spector_model, status, created_by, document_name, run_ref, summary)
       values ($1, $2, 'cite_check', 'auto', 'completed', $3, $4, $5, $6)`,
      [id, firmId, by, documentName, runRef, JSON.stringify({ counts: { verified: 3 }, line })],
    );
    await q.query("update public.verification_runs set matter_id = $1 where id = $2", [matterId, id]);
  });
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, ADMIN, "admin2@example.com");
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'admin')", [firmId, ADMIN]);

  // A Ridgeway check filed by Sam, and one on the open contract dispute (Priya may read that one).
  await fileCheck("run-ridgeway-memo", ridgeway, "Ridgeway memo.docx", `${SECRET}; 3 verified`);
  await fileCheck("run-dispute-brief", SEED.matters.contractDispute, "Dispute brief.docx", "4 citations: 4 verified");

  // Sam's Ridgeway conversation, with the secret in a question and an answer.
  samsRidgeway = idOf(await createConversation(db, samM, { matterId: ridgeway }));
  await addMessage(db, samM, samsRidgeway, "user", { text: `Does the memo say ${SECRET}?`, slash: null, mode: "quick", document: null });
  await addMessage(db, samM, samsRidgeway, "assistant", {
    kind: "answer",
    answer: { bottomLine: `Yes: ${SECRET}.`, why: [{ point: "The memo says so." }], missing: [], nextStep: "Confirm the price.", notInRecord: false },
    sources: [],
    final: true,
  });
  await pg.query("update public.conversations set summary = $2 where id = $1", [samsRidgeway, `Sam asked whether ${SECRET}.`]);

  // Priya's own conversations: unfiled, on the open dispute, on the lease she's on.
  const unfiled = idOf(await createConversation(db, priyaM, { matterId: null }));
  priyaOnDispute = idOf(await createConversation(db, priyaM, { matterId: SEED.matters.contractDispute }));
  const lease = idOf(await createConversation(db, priyaM, { matterId: SEED.matters.leaseRenewal }));
  priyaConversations = [unfiled, priyaOnDispute, lease];
  for (const id of priyaConversations) {
    await addMessage(db, priyaM, id, "user", { text: "What did Ridgeway agree to?", slash: null, mode: "quick", document: null });
  }
}, 60_000);

function leaks(value: unknown): boolean {
  const s = JSON.stringify(value);
  return s.includes(SECRET) || s.includes("run-ridgeway-memo") || s.includes("Ridgeway memo") || s.includes(ridgeway);
}

describe("the wall in the chat context", () => {
  it("the team gets the walled matter's check and history", async () => {
    const ctx = await buildChatContext(db, samM, samsRidgeway, []);
    expect(ctx).not.toBeNull();
    expect(ctx!.checks).toEqual([{ runRef: "run-ridgeway-memo", documentName: "Ridgeway memo.docx", line: `${SECRET}; 3 verified` }]);
    expect(ctx!.history.summary).toBe(`Sam asked whether ${SECRET}.`);
    expect(ctx!.history.turns.map((t) => t.role)).toEqual(["user", "assistant"]);
    expect(ctx!.history.turns[1]!.text).toContain(`Yes: ${SECRET}.`);
  });

  it("as Priya, none of her conversations' contexts holds a Ridgeway check, fact or text", async () => {
    for (const id of priyaConversations) {
      const ctx = await buildChatContext(db, priyaM, id, DOCS);
      expect(ctx).not.toBeNull();
      expect(leaks(ctx)).toBe(false);
      expect(ctx!.checks.map((c) => c.runRef)).not.toContain("run-ridgeway-memo");
      expect(ctx!.facts).toEqual([]);
      expect(ctx!.documents).toEqual(DOCS);
    }
  });

  it("the filter isn't vacuous: Priya's dispute conversation gets the dispute check", async () => {
    const ctx = await buildChatContext(db, priyaM, priyaOnDispute, []);
    expect(ctx!.checks).toEqual([{ runRef: "run-dispute-brief", documentName: "Dispute brief.docx", line: "4 citations: 4 verified" }]);
  });

  it("as Priya, Sam's Ridgeway conversation doesn't exist", async () => {
    expect(await getConversation(db, priyaM, samsRidgeway)).toBeNull();
    expect(await buildChatContext(db, priyaM, samsRidgeway, DOCS)).toBeNull();
    expect(leaks(await listConversations(db, priyaM))).toBe(false);
    expect(await listConversations(db, priyaM, { matterId: ridgeway })).toEqual([]);
    const raw = await db.asMember(priya, async (q) => ({
      conversations: (await q.query("select id from public.conversations where matter_id = $1 or id = $2", [ridgeway, samsRidgeway])).rows.length,
      messages: (await q.query("select id from public.messages where conversation_id = $1", [samsRidgeway])).rows.length,
      allMessages: (await q.query<{ content: unknown }>("select content from public.messages")).rows.filter((r) => leaks(r.content)).length,
    }));
    expect(raw).toEqual({ conversations: 0, messages: 0, allMessages: 0 });
  });

  it("Priya can't start a conversation on Ridgeway, or write into Sam's", async () => {
    expect(await createConversation(db, priyaM, { matterId: ridgeway })).toEqual({ error: "not_allowed" });
    await expect(addMessage(db, priyaM, samsRidgeway, "user", { text: "hi", slash: null, mode: "quick", document: null })).rejects.toThrow();
  });

  it("an admin off the Ridgeway team gets nothing either", async () => {
    expect(await getConversation(db, adminM, samsRidgeway)).toBeNull();
    expect(await buildChatContext(db, adminM, samsRidgeway, [])).toBeNull();
    const own = idOf(await createConversation(db, adminM, { matterId: null }));
    expect(leaks(await buildChatContext(db, adminM, own, []))).toBe(false);
  });

  it("after Sam is removed from the Ridgeway team, his Ridgeway conversation is gone for him too", async () => {
    expect(await removeFromTeam(db, { userId: dana, firmId }, ridgeway, sam)).toBe("ok");
    expect(await getConversation(db, samM, samsRidgeway)).toBeNull();
    expect(await buildChatContext(db, samM, samsRidgeway, [])).toBeNull();
    expect((await listConversations(db, samM)).map((c) => c.id)).not.toContain(samsRidgeway);
    const raw = await db.asMember(sam, (q) => q.query("select id from public.messages where conversation_id = $1", [samsRidgeway]));
    expect(raw.rows).toHaveLength(0);
  });
});

describe("what the context holds", () => {
  it("history is the stored summary and the last six turns, oldest first, without errors", async () => {
    const id = idOf(await createConversation(db, priyaM, { matterId: null }));
    for (let i = 1; i <= 4; i++) {
      await addMessage(db, priyaM, id, "user", { text: `Question ${i}`, slash: null, mode: "quick", document: null });
      await addMessage(db, priyaM, id, "assistant", { kind: "clarify", question: `Clarify ${i}` });
    }
    await addMessage(db, priyaM, id, "assistant", { kind: "error", message: "Spector couldn't complete this request." });
    const ctx = await buildChatContext(db, priyaM, id, []);
    expect(ctx!.history.summary).toBeNull();
    expect(ctx!.history.turns).toEqual([
      { role: "user", text: "Question 2" },
      { role: "assistant", text: "Clarify 2" },
      { role: "user", text: "Question 3" },
      { role: "assistant", text: "Clarify 3" },
      { role: "user", text: "Question 4" },
      { role: "assistant", text: "Clarify 4" },
    ]);
  });

  it("carries the firm's time zone (today's date is the firm's), the default until the firm sets one", async () => {
    const id = priyaConversations[0]!;
    expect((await buildChatContext(db, priyaM, id, []))!.timezone).toBe("America/New_York");
    await pg.query("update public.workspaces set timezone = $2 where id = $1", [firmId, "Pacific/Kiritimati"]);
    try {
      expect((await buildChatContext(db, priyaM, id, []))!.timezone).toBe("Pacific/Kiritimati");
    } finally {
      await pg.query("update public.workspaces set timezone = 'America/New_York' where id = $1", [firmId]);
    }
  });

  it("an unfiled conversation has no checks, facts or jurisdiction, and default preferences", async () => {
    const ctx = await buildChatContext(db, priyaM, priyaConversations[0]!, []);
    expect(ctx).toMatchObject({
      checks: [],
      facts: [],
      jurisdiction: null,
      memories: [],
      preferences: { answerLength: "standard", citationStyle: "bluebook" },
    });
  });

  it("an unknown or malformed id gives null", async () => {
    expect(await buildChatContext(db, priyaM, crypto.randomUUID(), [])).toBeNull();
    expect(await buildChatContext(db, priyaM, "nope", [])).toBeNull();
  });
});
