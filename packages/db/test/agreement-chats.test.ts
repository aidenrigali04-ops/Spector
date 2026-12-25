import { beforeAll, describe, expect, it } from "vitest";
import {
  addMessage,
  chatAgreement,
  createConversation,
  getConversation,
  latestAgreementChat,
  listChats,
  markConversation,
  removeFromTeam,
  SEED,
  setConversationShares,
  type SpectorDb,
} from "../src";
import { SEED_AGREEMENTS } from "../src/seed-agreements";
import { asUser, createTestDb, ON_REAL_POSTGRES, restoreAgreementStarters, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * A chat that stays with its agreement (Agreements, slice 25): filed where the agreement is, read only by those who can
 * read the agreement, and gone with it. Priya is walled off from Ridgeway.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const { bellhaven, ridgeway } = SEED.clients;
const { leaseRenewal, contractDispute, ridgewayAcquisition } = SEED.matters;
const NOT_ALLOWED = { error: "not_allowed" };

let pg: TestPg;
let db: SpectorDb;

function idOf(r: { id: string } | { error: string }): string {
  if (!("id" in r)) throw new Error(`expected an id, got ${r.error}`);
  return r.id;
}
const failure = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (err: { code?: string; message?: string }) => `${err.code} ${err.message}`,
  );

let made = 0;
/** A draft of Dana's, for Bellhaven unless said, on a matter or on the client alone. */
async function agreement(at: { client?: string; matter?: string | null } = {}): Promise<string> {
  made += 1;
  const r = await db.asMember(dana, (q) =>
    q.query<{ id: string }>("insert into public.agreements (workspace_id, client_id, matter_id, title) values ($1, $2, $3, $4) returning id", [
      firmId,
      at.client ?? bellhaven,
      at.matter ?? null,
      `Agreement ${made}`,
    ]),
  );
  return r.rows[0]!.id;
}
/** A chat beside it, with one question. */
async function chatOn(by: { userId: string; firmId: string }, agreementId: string, text = "Is anything missing from it?"): Promise<string> {
  const id = idOf(await createConversation(db, by, { kind: "agreement", agreementId }));
  await addMessage(db, by, id, "user", { text, slash: null, mode: "quick", document: null });
  return id;
}
const inTrash = (id: string, gone: boolean) =>
  db.asMember(dana, (q) => q.query("update public.agreements set deleted_at = case when $2 then now() end where id = $1", [id, gone]));

beforeAll(async () => {
  pg = await createTestDb();
  if (ON_REAL_POSTGRES) await restoreAgreementStarters(pg);
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 120_000);

describe("a chat beside an agreement", () => {
  it("is filed where the agreement is, and says which one it is", async () => {
    const [onMatter, onClient] = [await agreement({ matter: leaseRenewal }), await agreement()];
    const [first, second] = [await chatOn(danaM, onMatter), await chatOn(danaM, onClient)];
    expect(await getConversation(db, danaM, first)).toMatchObject({ matterId: leaseRenewal, clientId: null });
    expect(await getConversation(db, danaM, second)).toMatchObject({ matterId: null, clientId: bellhaven });
    expect(await chatAgreement(db, danaM, first)).toEqual({ id: onMatter, title: "Agreement 1" });
    const plain = idOf(await createConversation(db, danaM, { matterId: leaseRenewal }));
    expect(await chatAgreement(db, danaM, plain)).toBeNull();
  });

  it("comes back as the reader's own latest, never a colleague's or one they archived", async () => {
    const ag = await agreement({ matter: contractDispute });
    expect(await latestAgreementChat(db, danaM, ag)).toBeNull();
    const older = await chatOn(danaM, ag, "What does it say?");
    const newer = await chatOn(danaM, ag, "How does it end?");
    const theirs = await chatOn(samM, ag);
    expect(await latestAgreementChat(db, danaM, ag)).toMatchObject({ id: newer, messages: [{ role: "user", content: { text: "How does it end?" } }] });
    expect(await latestAgreementChat(db, samM, ag)).toMatchObject({ id: theirs });
    await markConversation(db, danaM, newer, { archived: true });
    expect(await latestAgreementChat(db, danaM, ag)).toMatchObject({ id: older });
    // Asked again in the older one: it's the latest.
    await addMessage(db, danaM, older, "user", { text: "And the fee?", slash: null, mode: "quick", document: null });
    await markConversation(db, danaM, newer, { archived: false });
    expect(await latestAgreementChat(db, danaM, ag)).toMatchObject({ id: older });
  });

  it("comes back as the one asked in last, whatever else touched them", async () => {
    const ag = await agreement();
    const [older, newer] = [await chatOn(danaM, ag), await chatOn(danaM, ag)];
    // Made and never asked in: a first question that was refused.
    idOf(await createConversation(db, danaM, { kind: "agreement", agreementId: ag }));
    await pg.query("update public.conversations set updated_at = now() + interval '1 minute' where id = $1", [older]);
    expect((await latestAgreementChat(db, danaM, ag))?.id).toBe(newer);
  });

  it("can't be started on one that's walled off, in the trash or not there: all the same", async () => {
    const trashed = await agreement({ matter: leaseRenewal });
    await inTrash(trashed, true);
    const missing = "a9ee1000-0000-4000-8000-0000000000ff";
    for (const agreementId of [SEED_AGREEMENTS.ndaWalledDraft, missing, "not-a-uuid"]) {
      expect(await createConversation(db, priyaM, { kind: "agreement", agreementId })).toEqual(NOT_ALLOWED);
    }
    expect(await createConversation(db, danaM, { kind: "agreement", agreementId: trashed })).toEqual(NOT_ALLOWED);
    // Written past the app, a walled one fails as one that isn't there.
    const insert = (agreementId: string) =>
      failure(asUser(pg, priya, (tx) => tx.query("insert into public.conversations (workspace_id, created_by, agreement_id) values ($1, $2, $3)", [firmId, priya, agreementId])));
    const walled = await insert(SEED_AGREEMENTS.ndaWalledDraft);
    expect(walled).toMatch(/^23503 /);
    expect(await insert(missing)).toBe(walled);
  });

  it("is never filed anywhere else, and stays with the one agreement", async () => {
    const [ag, other] = [await agreement({ matter: leaseRenewal }), await agreement({ matter: leaseRenewal })];
    const insert = (matter: string | null, client: string | null) =>
      failure(
        asUser(pg, dana, (tx) =>
          tx.query("insert into public.conversations (workspace_id, created_by, agreement_id, matter_id, client_id) values ($1, $2, $3, $4, $5)", [firmId, dana, ag, matter, client]),
        ),
      );
    expect(await insert(leaseRenewal, null)).toBe("ok");
    for (const wrong of [insert(contractDispute, null), insert(null, bellhaven), insert(null, null)]) expect(await wrong).toMatch(/^23503 /);
    const chat = await chatOn(danaM, ag);
    const plain = idOf(await createConversation(db, danaM, { matterId: leaseRenewal }));
    const put = (id: string, to: string | null) => failure(asUser(pg, dana, (tx) => tx.query("update public.conversations set agreement_id = $2 where id = $1", [id, to])));
    for (const moved of [put(chat, other), put(chat, null), put(plain, ag)]) expect(await moved).toMatch(/^23514 /);
  });
});

describe("losing the agreement loses the chat", () => {
  it("behind the Ridgeway wall, Priya can't open one, shared with the firm or not", async () => {
    const chat = await chatOn(danaM, SEED_AGREEMENTS.ndaWalledDraft);
    expect(await setConversationShares(db, danaM, chat, { firm: true, members: [] })).toBe("ok");
    expect(await getConversation(db, samM, chat)).toMatchObject({ owned: false });
    expect(await chatAgreement(db, samM, chat)).toMatchObject({ id: SEED_AGREEMENTS.ndaWalledDraft });

    expect(await getConversation(db, priyaM, chat)).toBeNull();
    expect(await chatAgreement(db, priyaM, chat)).toBeNull();
    expect((await listChats(db, priyaM)).some((c) => c.id === chat)).toBe(false);
    const messages = await asUser(pg, priya, (tx) => tx.query("select 1 from public.messages where conversation_id = $1", [chat]));
    expect(messages.rows).toHaveLength(0);
  });

  it("takes the reader's own chat too, once they leave the matter's team", async () => {
    const chat = await chatOn(samM, SEED_AGREEMENTS.ndaWalledDraft);
    expect(await latestAgreementChat(db, samM, SEED_AGREEMENTS.ndaWalledDraft)).toMatchObject({ id: chat });
    expect(await removeFromTeam(db, danaM, ridgewayAcquisition, sam)).toBe("ok");
    expect(await getConversation(db, samM, chat)).toBeNull();
    expect(await latestAgreementChat(db, samM, SEED_AGREEMENTS.ndaWalledDraft)).toBeNull();
  });

  it("goes to the trash with it, comes back with it, and is deleted with it for good", async () => {
    const ag = await agreement({ matter: leaseRenewal });
    const chat = await chatOn(danaM, ag);
    await inTrash(ag, true);
    expect(await getConversation(db, danaM, chat)).toBeNull();
    expect((await listChats(db, danaM, { limit: 50 })).some((c) => c.id === chat)).toBe(false);
    await expect(addMessage(db, danaM, chat, "user", { text: "And now?", slash: null, mode: "quick", document: null })).rejects.toThrow("conversation not found");
    await inTrash(ag, false);
    expect(await getConversation(db, danaM, chat)).toMatchObject({ messages: [{ content: { text: "Is anything missing from it?" } }] });

    await pg.query("delete from public.agreements where id = $1", [ag]);
    expect((await pg.query("select 1 from public.conversations where id = $1", [chat])).rows).toHaveLength(0);
  });
});

describe("the chat goes where the agreement goes", () => {
  it("onto the matter it's filed under later, behind that matter's wall", async () => {
    const ag = await agreement({ client: ridgeway });
    const chats = [await chatOn(danaM, ag), await chatOn(danaM, ag, "What does it say?")];
    // Sam is off the only Ridgeway matter's team by now, so he can't read the client, nor start one here.
    expect(await createConversation(db, samM, { kind: "agreement", agreementId: ag })).toEqual(NOT_ALLOWED);
    await db.asServer((q) => q.query("update public.agreements set matter_id = $2 where id = $1", [ag, ridgewayAcquisition]));
    for (const id of chats) expect(await getConversation(db, danaM, id)).toMatchObject({ matterId: ridgewayAcquisition, clientId: null });
    // Still never taken off its client by hand.
    const loose = await chatOn(danaM, await agreement());
    expect(await failure(asUser(pg, dana, (tx) => tx.query("update public.conversations set client_id = null where id = $1", [loose])))).toMatch(/^23514 /);
  });

  it("off a matter it was filed on by mistake, and onto the right one", async () => {
    const ag = await agreement();
    const file = (matter: string | null) => db.asServer((q) => q.query("update public.agreements set matter_id = $2 where id = $1", [ag, matter]));
    const before = await chatOn(danaM, ag);
    await file(contractDispute);
    const during = await chatOn(samM, ag);
    await setConversationShares(db, samM, during, { firm: true, members: [] });
    expect(await getConversation(db, priyaM, during)).not.toBeNull();
    // Walled off from Sam by the time it's found out: what he was told there was that matter's, and stays with it.
    await pg.query("update public.matters set access = 'walled' where id = $1", [contractDispute]);
    await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'lead', $3) on conflict do nothing", [contractDispute, firmId, dana]);
    await pg.query("delete from public.matter_team where matter_id = $1 and user_id = $2", [contractDispute, sam]);
    await file(null);
    expect(await getConversation(db, danaM, before)).toMatchObject({ matterId: null, clientId: bellhaven });
    expect(await getConversation(db, samM, during)).toBeNull();
    expect(await latestAgreementChat(db, samM, ag)).toBeNull();
    await file(leaseRenewal);
    expect(await getConversation(db, danaM, before)).toMatchObject({ matterId: leaseRenewal, clientId: null });
    expect(await getConversation(db, samM, during)).toBeNull();
    await pg.query("update public.matters set access = 'open' where id = $1", [contractDispute]);
    // It's an ordinary chat of that matter's now.
    expect(await getConversation(db, samM, during)).toMatchObject({ matterId: contractDispute });
    expect(await chatAgreement(db, samM, during)).toBeNull();
  });

  it("to the kept client, when two are merged", async () => {
    const twin = (await pg.query<{ id: string }>(
      "insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Bellhaven Marine Supply, Inc.', 'organization', $2) returning id",
      [firmId, dana],
    )).rows[0]!.id;
    const ag = await agreement({ client: twin });
    const chat = await chatOn(danaM, ag);
    await db.asMember(dana, (q) => q.query("select public.merge_records('client', $1, $2, '{}')", [bellhaven, twin]));
    expect(await getConversation(db, danaM, chat)).toMatchObject({ clientId: bellhaven });
    expect(await latestAgreementChat(db, danaM, ag)).toMatchObject({ id: chat });
    expect((await pg.query("select client_id from public.agreements where id = $1", [ag])).rows).toEqual([{ client_id: bellhaven }]);
  });
});
