import { beforeAll, describe, expect, it } from "vitest";
import {
  addMessage,
  createConversation,
  getConversation,
  listChats,
  noteConversationReads,
  SEED,
  setConversationShares,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * What a chat's answers read (20261227000101): a chat shared inside the firm is read by the people it's shared with
 * only while they can read every client and matter it read. Priya is walled off from Ridgeway (its matter, and so its
 * client), so an unfiled chat whose answer read Ridgeway stays hidden from her, shared or not; one that read only
 * Bellhaven reaches her.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const ridgewayMatter = SEED.matters.ridgewayAcquisition;
const ridgewayClient = SEED.clients.ridgeway;
const bellhaven = SEED.clients.bellhaven;
const dispute = SEED.matters.contractDispute;

let pg: TestPg;
let db: SpectorDb;

async function sharedChat(by: typeof samM, text: string, read: { clients: string[]; matters: string[] }): Promise<string> {
  const created = await createConversation(db, by, { matterId: null });
  if (!("id" in created)) throw new Error(created.error);
  await addMessage(db, by, created.id, "user", { text, slash: null, mode: "quick", document: null });
  await noteConversationReads(db, by, created.id, read);
  expect(await setConversationShares(db, by, created.id, { firm: true, members: [priya] })).toBe("ok");
  return created.id;
}

const rawAs = (user: string, chat: string) =>
  asUser(pg, user, async (tx) => ({
    chats: (await tx.query("select id from public.conversations where id = $1", [chat])).rows.length,
    messages: (await tx.query("select id from public.messages where conversation_id = $1", [chat])).rows.length,
  }));

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (err: { code?: string; message?: string }) => err.code ?? err.message,
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 60_000);

describe("a shared chat stays behind the walls of what it read", () => {
  it("an unfiled chat that read a walled matter is hidden from someone walled off from it, messages and all", async () => {
    const chat = await sharedChat(samM, "Where is the Ridgeway closing?", { clients: [], matters: [ridgewayMatter] });
    expect(await getConversation(db, priyaM, chat)).toBeNull();
    expect((await listChats(db, priyaM)).map((c) => c.id)).not.toContain(chat);
    expect(await rawAs(priya, chat)).toEqual({ chats: 0, messages: 0 });
    // Dana is on Ridgeway's team: the firm share reaches her, and the owner still reads his own chat.
    expect(await getConversation(db, danaM, chat)).not.toBeNull();
    expect(await rawAs(dana, chat)).toEqual({ chats: 1, messages: 1 });
    expect(await getConversation(db, samM, chat)).not.toBeNull();
  });

  it("so is one that read the walled matter's client", async () => {
    const chat = await sharedChat(samM, "What does Ridgeway have open?", { clients: [ridgewayClient], matters: [] });
    expect(await getConversation(db, priyaM, chat)).toBeNull();
    expect(await rawAs(priya, chat)).toEqual({ chats: 0, messages: 0 });
    expect(await getConversation(db, danaM, chat)).not.toBeNull();
  });

  it("a chat that read only what she can read reaches her", async () => {
    const chat = await sharedChat(samM, "What is open for Bellhaven?", { clients: [bellhaven], matters: [dispute] });
    expect(await getConversation(db, priyaM, chat)).not.toBeNull();
    expect(await rawAs(priya, chat)).toEqual({ chats: 1, messages: 1 });
  });

  it("a later answer that reads a walled matter hides a chat that was already shared", async () => {
    const chat = await sharedChat(samM, "Bellhaven first", { clients: [bellhaven], matters: [] });
    expect(await getConversation(db, priyaM, chat)).not.toBeNull();
    await noteConversationReads(db, samM, chat, { clients: [], matters: [ridgewayMatter] });
    expect(await getConversation(db, priyaM, chat)).toBeNull();
  });

  it("a read whose client or matter is gone keeps the chat hidden from the people it was shared with", async () => {
    const chat = await sharedChat(samM, "An old question", { clients: [], matters: [] });
    expect(await getConversation(db, priyaM, chat)).not.toBeNull();
    await pg.query("insert into public.conversation_reads (workspace_id, conversation_id, matter_id) values ($1, $2, $3)", [
      firmId,
      chat,
      "0c7a0000-0000-4000-8000-00000000dead",
    ]);
    expect(await getConversation(db, priyaM, chat)).toBeNull();
    expect(await getConversation(db, samM, chat)).not.toBeNull();
  });
});

describe("recording what a chat read", () => {
  it("is the owner's alone, and leaves out what isn't the firm's or what the owner can't read", async () => {
    const created = await createConversation(db, priyaM, { matterId: null });
    if (!("id" in created)) throw new Error(created.error);
    const chat = created.id;
    const note = (tx: Parameters<Parameters<typeof asUser>[2]>[0], clients: string[], matters: string[]) =>
      tx.query<{ n: number }>("select public.conversation_note_reads($1, $2::uuid[], $3::uuid[]) as n", [chat, clients, matters]).then((r) => r.rows[0]!.n);
    // Priya can't read Ridgeway, so nothing of it was read: it isn't recorded. An unknown id isn't either, and a
    // client already recorded is recorded once. (Each `asUser` is rolled back.)
    expect(
      await asUser(pg, priya, async (tx) => [
        await note(tx, [bellhaven, ridgewayClient], [ridgewayMatter, "0c7a0000-0000-4000-8000-00000000dead"]),
        await note(tx, [bellhaven], []),
      ]),
    ).toEqual([1, 0]);
    await noteConversationReads(db, priyaM, chat, { clients: [bellhaven, ridgewayClient], matters: [ridgewayMatter] });
    // Someone else, even one the chat is shared with, records nothing on it.
    expect(await setConversationShares(db, priyaM, chat, { firm: true, members: [] })).toBe("ok");
    expect(await asUser(pg, sam, (tx) => code(note(tx, [], [dispute])))).toBe("P0002");
    await expect(noteConversationReads(db, samM, chat, { clients: [], matters: [dispute] })).rejects.toThrow();
    const rows = await pg.query<{ client: string | null; matter: string | null }>(
      "select client_id::text as client, matter_id::text as matter from public.conversation_reads where conversation_id = $1",
      [chat],
    );
    expect(rows.rows).toEqual([{ client: bellhaven, matter: null }]);
  });

  it("is seen by the chat's owner only, and never written, changed or removed by hand", async () => {
    const chat = await sharedChat(samM, "Bellhaven again", { clients: [bellhaven], matters: [] });
    const count = (user: string) =>
      asUser(pg, user, (tx) => tx.query("select id from public.conversation_reads where conversation_id = $1", [chat]).then((r) => r.rows.length));
    expect(await count(sam)).toBe(1);
    expect(await count(priya)).toBe(0);
    expect(await count(dana)).toBe(0);
    expect(await asAnon(pg, (tx) => code(tx.query("select id from public.conversation_reads")))).toBe("42501");
    expect(
      await asUser(pg, sam, (tx) =>
        code(tx.query("insert into public.conversation_reads (workspace_id, conversation_id, matter_id) values ($1, $2, $3)", [firmId, chat, dispute])),
      ),
    ).toBe("42501");
    expect(await asUser(pg, sam, (tx) => code(tx.query("delete from public.conversation_reads where conversation_id = $1", [chat])))).toBe("42501");
    expect(await asUser(pg, sam, (tx) => code(tx.query("update public.conversation_reads set matter_id = null where conversation_id = $1", [chat])))).toBe("42501");
    expect(await count(sam)).toBe(1);
  });

  it("has row-level security on", async () => {
    const { rows } = await pg.query<{ on: boolean }>("select relrowsecurity as on from pg_class where oid = 'public.conversation_reads'::regclass");
    expect(rows[0]!.on).toBe(true);
  });
});
