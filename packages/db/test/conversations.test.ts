import { beforeAll, describe, expect, it } from "vitest";
import {
  addMessage,
  createConversation,
  createMatter,
  deleteConversation,
  getConversation,
  listConversations,
  markChangeOffered,
  SEED,
  saveSuggestions,
  settleAnswer,
  type SpectorDb,
} from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/** Conversations belong to one member, optionally to a matter, and are read through can_read_conversation. */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };

let pg: TestPg;
let db: SpectorDb;
let danaUnfiled: string;
let danaOnDispute: string;
/** A walled matter Sam made and leads; Dana (the owner) is not on its team. */
let samsMatter: string;

function idOf(r: { id: string } | { error: string }): string {
  if (!("id" in r)) throw new Error(`expected an id, got ${r.error}`);
  return r.id;
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  danaUnfiled = idOf(await createConversation(db, danaM, { matterId: null }));
  danaOnDispute = idOf(await createConversation(db, danaM, { matterId: SEED.matters.contractDispute }));
  await addMessage(db, danaM, danaOnDispute, "user", {
    text: "What does the indemnity clause cover?",
    slash: null,
    mode: "quick",
    document: { name: "Supply agreement.pdf", sha256: "ab".repeat(32) },
  });
  samsMatter = idOf(await createMatter(db, samM, { name: "Sam's private review", clientId: SEED.clients.bellhaven, access: "walled" }));
}, 60_000);

describe("conversations are per member", () => {
  it("the owner reads her own conversation, with its matter and messages", async () => {
    const c = await getConversation(db, danaM, danaOnDispute);
    expect(c).not.toBeNull();
    expect(c!.matterId).toBe(SEED.matters.contractDispute);
    expect(c!.matterName).toBe("Bellhaven contract dispute");
    expect(c!.messages).toHaveLength(1);
    expect(c!.messages[0]!.role).toBe("user");
    expect(c!.messages[0]!.content).toMatchObject({ text: "What does the indemnity clause cover?", mode: "quick" });
  });

  it("Sam can't read Dana's unfiled conversation", async () => {
    expect(await getConversation(db, samM, danaUnfiled)).toBeNull();
    const raw = await db.asMember(sam, (q) => q.query("select id from public.conversations where id = $1", [danaUnfiled]));
    expect(raw.rows).toHaveLength(0);
  });

  it("Sam can't read Dana's conversation on a matter he is on the team of", async () => {
    expect(await getConversation(db, samM, danaOnDispute)).toBeNull();
    const raw = await db.asMember(sam, async (q) => ({
      conversations: (await q.query("select id from public.conversations where id = $1", [danaOnDispute])).rows.length,
      messages: (await q.query("select id from public.messages where conversation_id = $1", [danaOnDispute])).rows.length,
    }));
    expect(raw).toEqual({ conversations: 0, messages: 0 });
    expect((await listConversations(db, samM)).map((c) => c.id)).not.toContain(danaOnDispute);
  });

  it("nobody can write into someone else's conversation", async () => {
    await expect(addMessage(db, samM, danaOnDispute, "user", { text: "hi", slash: null, mode: "quick", document: null })).rejects.toThrow();
    const n = await pg.query("select id from public.messages where conversation_id = $1", [danaOnDispute]);
    expect(n.rows).toHaveLength(1);
  });

  it("a conversation can't be created as someone else", async () => {
    await expect(
      db.asMember(sam, (q) =>
        q.query("insert into public.conversations (id, workspace_id, created_by) values ($1, $2, $3)", [crypto.randomUUID(), firmId, dana]),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("creating a conversation on a matter", () => {
  it("on a matter the member can't read gives not_allowed", async () => {
    expect(await createConversation(db, danaM, { matterId: samsMatter })).toEqual({ error: "not_allowed" });
    expect(await createConversation(db, priyaM, { matterId: SEED.matters.ridgewayAcquisition })).toEqual({ error: "not_allowed" });
  });

  it("an unknown or malformed matter id gives not_allowed", async () => {
    expect(await createConversation(db, danaM, { matterId: crypto.randomUUID() })).toEqual({ error: "not_allowed" });
    expect(await createConversation(db, danaM, { matterId: "not-a-uuid" })).toEqual({ error: "not_allowed" });
  });

  it("a matter of another firm is refused by the database", async () => {
    const otherFirm = await pg.query<{ id: string }>("select id from public.workspaces where kind = 'personal' and created_by = $1", [dana]);
    await expect(
      pg.query("insert into public.conversations (workspace_id, matter_id, created_by) values ($1, $2, $3)", [
        otherFirm.rows[0]!.id,
        SEED.matters.contractDispute,
        dana,
      ]),
    ).rejects.toThrow(/not in workspace/);
  });

  it("matter_id can't be changed once set, even by the server", async () => {
    await expect(
      db.asMember(dana, (q) => q.query("update public.conversations set matter_id = $2 where id = $1", [danaOnDispute, SEED.matters.leaseRenewal])),
    ).rejects.toThrow(/cannot move/);
    await expect(
      db.asServer((q) => q.query("update public.conversations set matter_id = null where id = $1", [danaOnDispute])),
    ).rejects.toThrow(/cannot move/);
    const c = await getConversation(db, danaM, danaOnDispute);
    expect(c!.matterId).toBe(SEED.matters.contractDispute);
  });
});

describe("messages", () => {
  it("can't be deleted, even by the conversation's member", async () => {
    const r = await db.asMember(dana, (q) => q.query("delete from public.messages where conversation_id = $1 returning id", [danaOnDispute]));
    expect(r.rows).toHaveLength(0);
    const n = await pg.query("select id from public.messages where conversation_id = $1", [danaOnDispute]);
    expect(n.rows).toHaveLength(1);
  });

  it("are user or assistant, never system", async () => {
    await expect(
      db.asMember(dana, (q) =>
        q.query("insert into public.messages (conversation_id, workspace_id, role, content, created_by) values ($1, $2, 'system', '{}', $3)", [
          danaUnfiled,
          firmId,
          dana,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("the first question becomes the title, cut at 80 characters; later ones don't change it", async () => {
    const id = idOf(await createConversation(db, danaM, { matterId: null }));
    const long = `  ${"Does the limitation of liability clause survive termination of the agreement ".repeat(2)}`;
    await addMessage(db, danaM, id, "user", { text: long, slash: null, mode: "thorough", document: null });
    await addMessage(db, danaM, id, "user", { text: "Another question", slash: null, mode: "quick", document: null });
    const c = await getConversation(db, danaM, id);
    expect(c!.title).toBe(long.trim().slice(0, 80).trimEnd());
    expect(c!.title!.length).toBeLessThanOrEqual(80);
  });

  it("an assistant answer is written as the member and settled with its sources", async () => {
    const id = idOf(await createConversation(db, danaM, { matterId: null }));
    await addMessage(db, danaM, id, "user", { text: "Is Smith v. Jones good law?", slash: null, mode: "quick", document: null });
    const answer = { bottomLine: "Not from the record.", why: [], missing: [], nextStep: "", notInRecord: true };
    const msg = await addMessage(db, danaM, id, "assistant", { kind: "answer", answer, sources: [], final: false });
    const source = { type: "source", item: "why", index: 0, citation: null, quote: "exact" };
    await settleAnswer(db, danaM, msg.id, [source]);
    const c = await getConversation(db, danaM, id);
    const last = c!.messages.at(-1)!;
    expect(last.role).toBe("assistant");
    expect(last.content).toEqual({ kind: "answer", answer, sources: [source], final: true });
    const author = await pg.query<{ created_by: string }>("select created_by from public.messages where id = $1", [msg.id]);
    expect(author.rows[0]!.created_by).toBe(dana);
  });

  it("saveSuggestions stores next prompts with the member's own answer only, never on a clarify or someone else's", async () => {
    const id = idOf(await createConversation(db, danaM, { matterId: null }));
    const answer = { bottomLine: "x", why: [], missing: [], nextStep: "", notInRecord: false };
    const msg = await addMessage(db, danaM, id, "assistant", { kind: "answer", answer, sources: [], final: true });
    const ask = await addMessage(db, danaM, id, "assistant", { kind: "clarify", question: "Which court?" });
    await saveSuggestions(db, samM, msg.id, ["Draft the notice"]);
    await saveSuggestions(db, danaM, ask.id, ["Draft the notice"]);
    let c = await getConversation(db, danaM, id);
    expect(c!.messages[0]!.content).not.toHaveProperty("suggestions");
    expect(c!.messages[1]!.content).not.toHaveProperty("suggestions");
    await saveSuggestions(db, danaM, msg.id, ["Draft the notice", "When does it end?"]);
    c = await getConversation(db, danaM, id);
    expect(c!.messages[0]!.content).toEqual({ kind: "answer", answer, sources: [], final: true, suggestions: ["Draft the notice", "When does it end?"] });
  });

  it("markChangeOffered marks the member's own answer or question back, never someone else's", async () => {
    const id = idOf(await createConversation(db, danaM, { matterId: null }));
    const answer = { bottomLine: "x", why: [], missing: [], nextStep: "", notInRecord: false };
    const msg = await addMessage(db, danaM, id, "assistant", { kind: "answer", answer, sources: [], final: true });
    const ask = await addMessage(db, danaM, id, "assistant", { kind: "clarify", question: "Which court?" });
    await markChangeOffered(db, samM, msg.id);
    let c = await getConversation(db, danaM, id);
    expect(c!.messages[0]!.content).not.toHaveProperty("changeOffered");
    await markChangeOffered(db, danaM, msg.id);
    await markChangeOffered(db, danaM, ask.id);
    c = await getConversation(db, danaM, id);
    expect(c!.messages[0]!.content).toMatchObject({ kind: "answer", changeOffered: true });
    expect(c!.messages[1]!.content).toEqual({ kind: "clarify", question: "Which court?", changeOffered: true });
  });

  it("settleAnswer on someone else's message changes nothing", async () => {
    const id = idOf(await createConversation(db, danaM, { matterId: null }));
    const answer = { bottomLine: "x", why: [], missing: [], nextStep: "", notInRecord: false };
    const msg = await addMessage(db, danaM, id, "assistant", { kind: "answer", answer, sources: [], final: false });
    await settleAnswer(db, samM, msg.id, [{ type: "source" }]);
    const c = await getConversation(db, danaM, id);
    expect(c!.messages[0]!.content).toMatchObject({ final: false, sources: [] });
  });
});

describe("listing and deleting", () => {
  it("lists the member's own conversations, newest first, optionally by matter", async () => {
    const all = await listConversations(db, danaM);
    expect(all.length).toBeGreaterThanOrEqual(2);
    const times = all.map((c) => c.updatedAt);
    expect([...times].sort().reverse()).toEqual(times);
    const onDispute = await listConversations(db, danaM, { matterId: SEED.matters.contractDispute });
    expect(onDispute.map((c) => c.id)).toEqual([danaOnDispute]);
    expect(onDispute[0]).toMatchObject({ matterName: "Bellhaven contract dispute", title: "What does the indemnity clause cover?" });
    expect(await listConversations(db, danaM, { limit: 1 })).toHaveLength(1);
    expect(await listConversations(db, danaM, { matterId: "nope" })).toEqual([]);
  });

  it("only the member deletes a conversation, and its messages go with it", async () => {
    const id = idOf(await createConversation(db, danaM, { matterId: null }));
    await addMessage(db, danaM, id, "user", { text: "to be deleted", slash: null, mode: "quick", document: null });
    expect(await deleteConversation(db, samM, id)).toBe("not_found");
    expect(await getConversation(db, danaM, id)).not.toBeNull();
    expect(await deleteConversation(db, danaM, id)).toBe("ok");
    expect(await getConversation(db, danaM, id)).toBeNull();
    const left = await pg.query("select id from public.messages where conversation_id = $1", [id]);
    expect(left.rows).toHaveLength(0);
    expect(await deleteConversation(db, danaM, id)).toBe("not_found");
    expect(await deleteConversation(db, danaM, "nope")).toBe("not_found");
  });
});
