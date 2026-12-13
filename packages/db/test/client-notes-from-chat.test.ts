import { beforeAll, describe, expect, it } from "vitest";
import {
  addClientNoteFromChat,
  addMessage,
  buildChatContext,
  CLIENT_CONTEXT_CHARS_MAX,
  CLIENT_CONTEXT_NOTES_MAX,
  clientContextFor,
  createConversation,
  deleteConversation,
  SEED,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Client notes added from a chat (20261223002100): an `activities` note that names its chat and answer, and the
 * client context chats on that client's matters receive. Priya is walled off from Ridgeway; Dana and Sam are on it.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;

let pg: TestPg;
let db: SpectorDb;

function idOf(r: { id: string } | { error: string }): string {
  if (!("id" in r)) throw new Error(`expected an id, got ${r.error}`);
  return r.id;
}

/** A chat with one question and one general answer; returns the chat and the answer's ids. */
async function chatWithAnswer(by: { userId: string; firmId: string }, matterId: string | null, answer: string) {
  const conversationId = idOf(await createConversation(db, by, { matterId }));
  await addMessage(db, by, conversationId, "user", { text: "Draft it.", slash: null, mode: "quick", document: null });
  const { id: messageId } = await addMessage(db, by, conversationId, "assistant", {
    kind: "answer",
    answer: { kind: "general", text: answer, general: true, citations: [], quotes: [] },
    sources: [],
    final: true,
  });
  return { conversationId, messageId };
}

const sourceOf = (id: string) =>
  pg.query<{ c: string | null; m: string | null; kind: string; client: string }>(
    "select source_conversation_id::text as c, source_message_id::text as m, kind::text as kind, client_id::text as client from public.activities where id = (select id from public.activities where body = $1)",
    [id],
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 60_000);

describe("adding a client note from a chat", () => {
  it("adds a note on the client with its chat and answer as the source", async () => {
    const { conversationId, messageId } = await chatWithAnswer(danaM, contractDispute, "Clause 4 caps liability at fees paid.");
    const body = "Clause 4 caps liability at fees paid.";
    expect(await addClientNoteFromChat(db, danaM, { clientId: bellhaven, title: "Liability cap", body, conversationId, messageId })).toBe("ok");
    const row = (await sourceOf(body)).rows[0]!;
    expect(row).toEqual({ c: conversationId, m: messageId, kind: "note", client: bellhaven });
  });

  it("refuses a member who can't see the client, as not_allowed", async () => {
    const { conversationId, messageId } = await chatWithAnswer(priyaM, null, "A note Priya wants on Ridgeway.");
    expect(
      await addClientNoteFromChat(db, priyaM, { clientId: ridgeway, title: null, body: "A note Priya wants on Ridgeway.", conversationId, messageId }),
    ).toBe("not_allowed");
    expect((await sourceOf("A note Priya wants on Ridgeway.")).rows).toHaveLength(0);
  });

  it("refuses a source the member can't read, and a message from another chat", async () => {
    const sams = await chatWithAnswer(samM, null, "Sam's private answer.");
    expect(
      await addClientNoteFromChat(db, priyaM, { clientId: bellhaven, title: null, body: "Copied from Sam", conversationId: sams.conversationId, messageId: sams.messageId }),
    ).toBe("not_allowed");
    const danas = await chatWithAnswer(danaM, null, "Dana's answer.");
    expect(
      await addClientNoteFromChat(db, danaM, { clientId: bellhaven, title: null, body: "Mixed source", conversationId: danas.conversationId, messageId: sams.messageId }),
    ).toBe("not_allowed");
    expect((await sourceOf("Copied from Sam")).rows).toHaveLength(0);
  });

  it("refuses an empty note and ids that aren't ids", async () => {
    const { conversationId, messageId } = await chatWithAnswer(danaM, null, "Anything.");
    expect(await addClientNoteFromChat(db, danaM, { clientId: bellhaven, title: null, body: "   ", conversationId, messageId })).toBe("not_allowed");
    expect(await addClientNoteFromChat(db, danaM, { clientId: "nope", title: null, body: "x", conversationId, messageId })).toBe("not_allowed");
  });

  it("can't point a note at another source later, and deleting the chat keeps the note", async () => {
    const a = await chatWithAnswer(danaM, null, "First source.");
    const b = await chatWithAnswer(danaM, null, "Second source.");
    expect(await addClientNoteFromChat(db, danaM, { clientId: bellhaven, title: null, body: "Kept after delete", ...a })).toBe("ok");
    await expect(
      asUser(pg, dana, (tx) =>
        tx.query("update public.activities set source_conversation_id = $1, source_message_id = $2 where body = 'Kept after delete'", [b.conversationId, b.messageId]),
      ),
    ).rejects.toThrow(/can't be changed/);
    expect(await deleteConversation(db, danaM, a.conversationId)).toBe("ok");
    expect((await sourceOf("Kept after delete")).rows[0]).toMatchObject({ c: null, m: null, kind: "note" });
  });
});

describe("client context for a matter", () => {
  it("gives the pinned note first, then notes from chats newest first, and nothing else", async () => {
    const fresh = await createTestDb();
    await seedTestFirm(fresh);
    const fdb = testSpectorDb(fresh);
    const conversationId = idOf(await createConversation(fdb, danaM, { matterId: contractDispute }));
    const { id: messageId } = await addMessage(fdb, danaM, conversationId, "assistant", {
      kind: "answer",
      answer: { kind: "general", text: "x", general: true, citations: [], quotes: [] },
      sources: [],
      final: true,
    });
    const at = (n: number) => new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString();
    const pin = (
      await fresh.query<{ id: string }>(
        "insert into public.activities (workspace_id, kind, client_id, body, created_by, occurred_at) values ($1, 'note', $2, 'Prefers email.', $3, $4) returning id",
        [firmId, bellhaven, dana, at(0)],
      )
    ).rows[0]!.id;
    await fresh.query("insert into public.record_pins (workspace_id, object, record_id, activity_id, pinned_by) values ($1, 'client', $2, $3, $4)", [
      firmId,
      bellhaven,
      pin,
      dana,
    ]);
    // A plain note (not from a chat) stays out.
    await fresh.query("insert into public.activities (workspace_id, kind, client_id, body, created_by) values ($1, 'note', $2, 'Called about invoices.', $3)", [
      firmId,
      bellhaven,
      dana,
    ]);
    for (let i = 1; i <= CLIENT_CONTEXT_NOTES_MAX + 3; i++) {
      await fresh.query(
        `insert into public.activities (workspace_id, kind, client_id, title, body, created_by, occurred_at, source_conversation_id, source_message_id)
         values ($1, 'note', $2, $3, $4, $5, $6, $7, $8)`,
        [firmId, bellhaven, i === 1 ? "Oldest" : null, `Chat note ${i}`, dana, at(i), conversationId, messageId],
      );
    }
    const notes = await clientContextFor(fdb, danaM, leaseRenewal);
    expect(notes).toHaveLength(CLIENT_CONTEXT_NOTES_MAX);
    expect(notes[0]).toBe("Prefers email.");
    expect(notes[1]).toBe(`Chat note ${CLIENT_CONTEXT_NOTES_MAX + 3}`);
    expect(notes).not.toContain("Called about invoices.");
    // An unfiled matter id, a bad id: nothing.
    expect(await clientContextFor(fdb, danaM, "nope")).toEqual([]);
  }, 60_000);

  it("keeps to the character cap", async () => {
    const { conversationId, messageId } = await chatWithAnswer(danaM, ridgewayAcquisition, "Long.");
    const long = "a".repeat(3000);
    for (let i = 0; i < 4; i++) {
      expect(await addClientNoteFromChat(db, danaM, { clientId: ridgeway, title: null, body: `${i}${long}`, conversationId, messageId })).toBe("ok");
    }
    const notes = await clientContextFor(db, samM, ridgewayAcquisition);
    expect(notes.join("").length).toBeLessThanOrEqual(CLIENT_CONTEXT_CHARS_MAX);
    expect(notes[0]!.startsWith("3")).toBe(true);
    expect(notes.length).toBeGreaterThanOrEqual(2);
  });

  it("never gives a walled client's notes to a member outside the wall", async () => {
    expect(await clientContextFor(db, priyaM, ridgewayAcquisition)).toEqual([]);
    // Even read straight from the table.
    const seen = await asUser(pg, priya, (tx) => tx.query("select 1 from public.activities where client_id = $1", [ridgeway]));
    expect(seen.rows).toHaveLength(0);
  });
});

describe("client context in a chat's context", () => {
  it("a chat on one of the client's matters sees the notes; an unfiled chat sees none", async () => {
    const source = await chatWithAnswer(danaM, contractDispute, "Notice goes to the registered office.");
    const note = "Notice goes to the registered office.";
    expect(await addClientNoteFromChat(db, danaM, { clientId: bellhaven, title: "Notices", body: note, ...source })).toBe("ok");

    const onMatter = idOf(await createConversation(db, danaM, { matterId: leaseRenewal }));
    expect((await buildChatContext(db, danaM, onMatter, []))!.clientContext).toContain(`Notices\n${note}`);

    const unfiled = idOf(await createConversation(db, danaM, { matterId: null }));
    expect((await buildChatContext(db, danaM, unfiled, []))!.clientContext).toEqual([]);
  });

  it("another client's matter never sees them", async () => {
    const onRidgeway = idOf(await createConversation(db, danaM, { matterId: ridgewayAcquisition }));
    const ctx = await buildChatContext(db, danaM, onRidgeway, []);
    expect(ctx!.clientContext.join("\n")).not.toContain("registered office");
  });
});
