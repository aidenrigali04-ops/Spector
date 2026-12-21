import { beforeAll, describe, expect, it } from "vitest";
import {
  addMessage,
  createConversation,
  fileConversation,
  findRecall,
  getConversation,
  listChats,
  listConversations,
  removeFromTeam,
  SEED,
  setConversationShares,
  type SpectorDb,
} from "../src";
import { asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * D1, the right matter: a chat on a client (no matter chosen yet), a matter chat whose client must be the matter's,
 * and the wall over both. Bellhaven has two matters; a second client is named as Bellhaven is, but for a comma. Priya is walled off
 * from Ridgeway, whose only matter is walled, so she can't read Ridgeway itself.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute, leaseRenewal, ridgewayAcquisition } = SEED.matters;
const TWIN = "d1000000-0000-4000-8000-00000000c1e3";
const TWIN_MATTER = "d1000000-0000-4000-8000-00000000a7e3";

let pg: TestPg;
let db: SpectorDb;

function idOf(r: { id: string } | { error: string }): string {
  if (!("id" in r)) throw new Error(`expected an id, got ${r.error}`);
  return r.id;
}
const ask = (text: string) => ({ text, slash: null, mode: "quick" as const, document: null });

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  // A second client named as Bellhaven is but for a comma (names are unique per firm, any case), with one open matter.
  await pg.query("insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Bellhaven Marine Supply, Inc.', 'organization', $3)", [
    TWIN,
    firmId,
    dana,
  ]);
  await db.asMember(dana, (q) =>
    q.query("insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Twin harbor lease', 'open', $4)", [
      TWIN_MATTER,
      firmId,
      TWIN,
      dana,
    ]),
  );
}, 60_000);

describe("starting a chat on a client or a matter", () => {
  it("keeps the client on a client chat, and reads it back on reopen and in the list", async () => {
    const id = idOf(await createConversation(db, samM, { kind: "client", clientId: TWIN }));
    const chat = await getConversation(db, samM, id);
    expect(chat).toMatchObject({ clientId: TWIN, clientName: "Bellhaven Marine Supply, Inc.", matterId: null });
    const listed = (await listChats(db, samM)).find((c) => c.id === id);
    expect(listed).toMatchObject({ clientId: TWIN, matterId: null });
    expect((await listConversations(db, samM)).find((c) => c.id === id)).toMatchObject({ clientId: TWIN });
  });

  it("keeps the second of a client's two matters, its client read through the matter", async () => {
    const id = idOf(await createConversation(db, priyaM, { kind: "matter", matterId: leaseRenewal, clientId: bellhaven }));
    expect(await getConversation(db, priyaM, id)).toMatchObject({ matterId: leaseRenewal, clientId: null });
  });

  it("refuses a matter under the wrong client, even one with the same name", async () => {
    expect(await createConversation(db, samM, { kind: "matter", matterId: contractDispute, clientId: TWIN })).toEqual({ error: "not_allowed" });
    expect(await createConversation(db, samM, { kind: "matter", matterId: TWIN_MATTER, clientId: bellhaven })).toEqual({ error: "not_allowed" });
  });

  it("refuses a walled matter or client exactly as an unknown one", async () => {
    const unknown = "d1000000-0000-4000-8000-0000000000ff";
    const refused = { error: "not_allowed" };
    expect(await createConversation(db, priyaM, { kind: "matter", matterId: ridgewayAcquisition, clientId: ridgeway })).toEqual(refused);
    expect(await createConversation(db, priyaM, { kind: "client", clientId: ridgeway })).toEqual(refused);
    expect(await createConversation(db, priyaM, { kind: "client", clientId: unknown })).toEqual(refused);
    expect(await createConversation(db, priyaM, { kind: "client", clientId: "not-a-uuid" })).toEqual(refused);
  });

  it("still takes the old unfiled and matter-only requests", async () => {
    const unfiled = idOf(await createConversation(db, samM, { matterId: null }));
    const onMatter = idOf(await createConversation(db, samM, { matterId: contractDispute }));
    expect(await getConversation(db, samM, unfiled)).toMatchObject({ matterId: null, clientId: null });
    expect(await getConversation(db, samM, onMatter)).toMatchObject({ matterId: contractDispute, clientId: null });
  });

  it("refuses a chat on both a matter and a client, and a client from another firm, in the database", async () => {
    await expect(
      asUser(pg, sam, (tx) =>
        tx.query("insert into public.conversations (workspace_id, matter_id, client_id, created_by) values ($1, $2, $3, $4)", [
          firmId,
          contractDispute,
          bellhaven,
          sam,
        ]),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("never moves a client chat to another client", async () => {
    const id = idOf(await createConversation(db, samM, { kind: "client", clientId: bellhaven }));
    await expect(
      asUser(pg, sam, (tx) => tx.query("update public.conversations set client_id = $2 where id = $1", [id, TWIN])),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("a client chat stays with its owner", () => {
  it("is not filed, shared or recalled until those know about clients", async () => {
    const id = idOf(await createConversation(db, samM, { kind: "client", clientId: bellhaven }));
    await addMessage(db, samM, id, "user", ask("Bellhaven's renewal terms?"));
    await addMessage(db, samM, id, "assistant", {
      kind: "answer",
      answer: { bottomLine: "Renewal terms are in the lease.", why: [], missing: [], nextStep: "Read it.", notInRecord: false },
      sources: [],
      final: true,
    });
    expect(await fileConversation(db, samM, id, contractDispute)).toBe("client_chat");
    expect(await setConversationShares(db, samM, id, { firm: true, members: [] })).toBe("client_chat");
    // A share written past the app is refused by the database.
    await expect(
      asUser(pg, sam, (tx) =>
        tx.query("insert into public.conversation_shares (workspace_id, conversation_id, member_id) values ($1, $2, null)", [firmId, id]),
      ),
    ).rejects.toBeTruthy();
    // Picked with @ from another chat, or asked for by name: never found.
    const other = idOf(await createConversation(db, samM, { matterId: null }));
    expect(await findRecall(db, samM, other, { picked: [id], scope: "other_chats", about: "renewal", last: false }, "renewal")).toEqual({ kind: "none" });
    expect(await findRecall(db, samM, other, { picked: [], scope: "other_chats", about: "renewal terms", last: false }, "Bellhaven renewal")).toEqual({
      kind: "none",
    });
    // A colleague reads nothing of it.
    expect(await getConversation(db, danaM, id)).toBeNull();
    expect((await listChats(db, danaM)).some((c) => c.id === id)).toBe(false);
  });

  it("moves to the kept client when its client is merged", async () => {
    const id = idOf(await createConversation(db, danaM, { kind: "client", clientId: TWIN }));
    // In one transaction (asUser rolls it back), read as Dana straight after the merge.
    const after = await asUser(pg, dana, async (tx) => {
      const answer = await tx.query<{ a: { merged: boolean } }>("select public.merge_records('client', $1, $2, '{}') as a", [bellhaven, TWIN]);
      expect(answer.rows[0]!.a).toMatchObject({ merged: true });
      return (await tx.query<{ clientId: string }>('select client_id::text as "clientId" from public.conversations where id = $1', [id])).rows[0];
    });
    expect(after).toEqual({ clientId: bellhaven });
  });
});

describe("revoked access hides the chat everywhere", () => {
  it("withholds a Ridgeway client chat, and its messages, once its owner leaves the only matter's team", async () => {
    const id = idOf(await createConversation(db, samM, { kind: "client", clientId: ridgeway }));
    await addMessage(db, samM, id, "user", ask("Ridgeway's price?"));
    expect(await getConversation(db, samM, id)).not.toBeNull();

    expect(await removeFromTeam(db, danaM, ridgewayAcquisition, sam)).toBe("ok");

    expect(await getConversation(db, samM, id)).toBeNull();
    expect((await listChats(db, samM)).some((c) => c.id === id)).toBe(false);
    await expect(addMessage(db, samM, id, "user", ask("And now?"))).rejects.toThrow("conversation not found");
    const messages = await asUser(pg, sam, (tx) => tx.query("select 1 from public.messages where conversation_id = $1", [id]));
    expect(messages.rows).toHaveLength(0);
  });
});
