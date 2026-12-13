import { beforeAll, describe, expect, it } from "vitest";
import {
  addMessage,
  buildChatContext,
  conversationShares,
  createConversation,
  deleteConversation,
  fileConversation,
  getConversation,
  listChats,
  markConversation,
  renameConversation,
  SEED,
  setConversationShares,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, createUser, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * Chats in the shell's list (20261223001700): pins and archives are each member's own, and a chat is shared inside
 * the firm only, read-only for the people it's shared with. The matter wall still wins: Priya is walled off from
 * Ridgeway, so a Ridgeway chat shared with her, or with the whole firm, stays hidden from her.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const priyaM = { userId: priya, firmId };
const ridgeway = SEED.matters.ridgewayAcquisition;
const OUTSIDER = "0c7a0000-0000-4000-8000-0000000000aa";
const OTHER_FIRM = "0c7a0000-0000-4000-8000-0000000000f1";

let pg: TestPg;
let db: SpectorDb;

function idOf(r: { id: string } | { error: string }): string {
  if (!("id" in r)) throw new Error(`expected an id, got ${r.error}`);
  return r.id;
}

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (err: { code?: string; message?: string }) => err.code ?? err.message,
  );

async function chatWithQuestion(by: { userId: string; firmId: string }, matterId: string | null, text: string): Promise<string> {
  const id = idOf(await createConversation(db, by, { matterId }));
  await addMessage(db, by, id, "user", { text, slash: null, mode: "quick", document: null });
  return id;
}

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await createUser(pg, OUTSIDER, "outsider@example.com");
  await pg.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Elsewhere LLP', $2)", [OTHER_FIRM, OUTSIDER]);
  await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner') on conflict do nothing", [
    OTHER_FIRM,
    OUTSIDER,
  ]);
}, 60_000);

describe("sharing a chat", () => {
  it("shares with a named member, who reads it and its messages but can't write to it", async () => {
    const chat = await chatWithQuestion(samM, null, "Is the notice period 30 days?");
    expect(await getConversation(db, priyaM, chat)).toBeNull();
    expect(await setConversationShares(db, samM, chat, { firm: false, members: [priya] })).toBe("ok");
    expect(await conversationShares(db, samM, chat)).toEqual({ firm: false, members: [priya] });

    const seen = await getConversation(db, priyaM, chat);
    expect(seen).toMatchObject({ owned: false, sharedBy: expect.any(String) });
    expect(seen!.messages).toHaveLength(1);
    expect((await listChats(db, priyaM)).map((c) => [c.id, c.owned])).toContainEqual([chat, false]);

    // Read-only: no message, title, matter, delete or share of her own; no context for a turn either.
    await expect(addMessage(db, priyaM, chat, "user", { text: "Mine", slash: null, mode: "quick", document: null })).rejects.toThrow();
    expect(await renameConversation(db, priyaM, chat, "Taken over")).toBe("not_found");
    expect(await fileConversation(db, priyaM, chat, SEED.matters.leaseRenewal)).toBe("not_found");
    expect(await deleteConversation(db, priyaM, chat)).toBe("not_found");
    expect(await setConversationShares(db, priyaM, chat, { firm: true, members: [] })).toBe("not_found");
    expect(await conversationShares(db, priyaM, chat)).toBeNull();
    expect(await buildChatContext(db, priyaM, chat, [])).toBeNull();
    expect((await getConversation(db, samM, chat))!.title).toBe("Is the notice period 30 days?");

    // Dana wasn't named.
    expect(await getConversation(db, danaM, chat)).toBeNull();
  });

  it("shares with the whole firm, and unsharing takes it back", async () => {
    const chat = await chatWithQuestion(danaM, null, "Firm-wide question");
    expect(await setConversationShares(db, danaM, chat, { firm: true, members: [] })).toBe("ok");
    expect(await getConversation(db, samM, chat)).not.toBeNull();
    expect(await getConversation(db, priyaM, chat)).not.toBeNull();
    expect(await setConversationShares(db, danaM, chat, { firm: false, members: [] })).toBe("ok");
    expect(await getConversation(db, samM, chat)).toBeNull();
  });

  it("the matter wall wins: a Ridgeway chat shared with Priya, or the firm, stays hidden from her", async () => {
    const chat = await chatWithQuestion(samM, ridgeway, "Ridgeway price?");
    expect(await setConversationShares(db, samM, chat, { firm: true, members: [priya] })).toBe("ok");
    expect(await getConversation(db, priyaM, chat)).toBeNull();
    expect((await listChats(db, priyaM)).map((c) => c.id)).not.toContain(chat);
    const raw = await asUser(pg, priya, async (tx) => ({
      chats: (await tx.query("select id from public.conversations where id = $1", [chat])).rows.length,
      messages: (await tx.query("select id from public.messages where conversation_id = $1", [chat])).rows.length,
    }));
    expect(raw).toEqual({ chats: 0, messages: 0 });
    // Dana is on Ridgeway's team: the firm share reaches her.
    expect(await getConversation(db, danaM, chat)).not.toBeNull();
  });

  it("filing a shared chat on a walled matter hides it from those the wall keeps out", async () => {
    const chat = await chatWithQuestion(samM, null, "Later filed");
    await setConversationShares(db, samM, chat, { firm: false, members: [priya] });
    expect(await getConversation(db, priyaM, chat)).not.toBeNull();
    expect(await fileConversation(db, samM, chat, ridgeway)).toBe("ok");
    expect(await getConversation(db, priyaM, chat)).toBeNull();
    // Once filed it stays on its matter.
    expect(await fileConversation(db, samM, chat, SEED.matters.contractDispute)).toBe("filed");
  });

  it("refuses a share with someone outside the firm, or with oneself", async () => {
    const chat = await chatWithQuestion(samM, null, "Outsider?");
    expect(await setConversationShares(db, samM, chat, { firm: false, members: [OUTSIDER] })).toBe("not_allowed");
    expect(await setConversationShares(db, samM, chat, { firm: false, members: [sam] })).toBe("not_allowed");
    expect(await conversationShares(db, samM, chat)).toEqual({ firm: false, members: [] });
    const direct = await code(
      asUser(pg, sam, (tx) =>
        tx.query("insert into public.conversation_shares (workspace_id, conversation_id, member_id) values ($1, $2, $3)", [firmId, chat, OUTSIDER]),
      ),
    );
    expect(direct).toBe("42501");
    // Not another member's chat either.
    const notMine = await code(
      asUser(pg, priya, (tx) =>
        tx.query("insert into public.conversation_shares (workspace_id, conversation_id, member_id) values ($1, $2, null)", [firmId, chat]),
      ),
    );
    expect(notMine).toBe("42501");
  });

  it("a member since removed from the firm drops out of the shares, and never blocks a later save", async () => {
    const LEAVER = "0c7a0000-0000-4000-8000-0000000000bb";
    await createUser(pg, LEAVER, "leaver@example.com");
    await pg.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'staff')", [firmId, LEAVER]);
    const chat = await chatWithQuestion(samM, null, "Shared before someone left");
    expect(await setConversationShares(db, samM, chat, { firm: false, members: [LEAVER, priya] })).toBe("ok");
    await pg.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [firmId, LEAVER]);

    // Read back without the leaver; a save that still names them (an old dialog) drops them and keeps the rest.
    expect(await conversationShares(db, samM, chat)).toEqual({ firm: false, members: [priya] });
    expect(await setConversationShares(db, samM, chat, { firm: true, members: [LEAVER, priya] })).toBe("ok");
    expect(await conversationShares(db, samM, chat)).toEqual({ firm: true, members: [priya] });
    const rows = await pg.query("select 1 from public.conversation_shares where conversation_id = $1 and member_id = $2", [chat, LEAVER]);
    expect(rows.rows).toHaveLength(0);
    // Someone who was never shared with and isn't at the firm is still refused.
    expect(await setConversationShares(db, samM, chat, { firm: false, members: [OUTSIDER] })).toBe("not_allowed");
  });

  it("anonymous callers read and write nothing", async () => {
    expect(await code(asAnon(pg, (tx) => tx.query("select 1 from public.conversation_shares")))).toBe("42501");
    expect(await code(asAnon(pg, (tx) => tx.query("select 1 from public.conversation_marks")))).toBe("42501");
    const rls = await pg.query<{ name: string; on: boolean }>(
      "select relname as name, relrowsecurity as on from pg_class where oid in ('public.conversation_shares'::regclass, 'public.conversation_marks'::regclass) order by 1",
    );
    expect(rls.rows).toEqual([
      { name: "conversation_marks", on: true },
      { name: "conversation_shares", on: true },
    ]);
  });
});

describe("pins, archives, rename and matter", () => {
  it("pins sort first, archives leave the list for the Archived view, and marks are the member's own", async () => {
    const older = await chatWithQuestion(danaM, null, "Older one");
    const newer = await chatWithQuestion(danaM, null, "Newer one");
    const before = await pg.query<{ at: string }>("select updated_at::text as at from public.conversations where id = $1", [older]);
    expect(await markConversation(db, danaM, older, { pinned: true })).toBe("ok");
    const list = await listChats(db, danaM);
    expect(list[0]).toMatchObject({ id: older, pinned: true });
    expect(list.map((c) => c.id).indexOf(newer)).toBeGreaterThan(0);
    // A mark never moves the chat.
    const after = await pg.query<{ at: string }>("select updated_at::text as at from public.conversations where id = $1", [older]);
    expect(after.rows[0]!.at).toBe(before.rows[0]!.at);

    expect(await markConversation(db, danaM, newer, { archived: true })).toBe("ok");
    expect((await listChats(db, danaM)).map((c) => c.id)).not.toContain(newer);
    expect((await listChats(db, danaM, { archived: true })).map((c) => c.id)).toEqual([newer]);
    expect(await markConversation(db, danaM, newer, { archived: false })).toBe("ok");
    expect((await listChats(db, danaM)).map((c) => c.id)).toContain(newer);
    expect(await markConversation(db, danaM, older, { pinned: false })).toBe("ok");
    expect((await getConversation(db, danaM, older))!.pinned).toBe(false);

    // Sam can't mark Dana's unshared chat, nor read Dana's marks.
    expect(await markConversation(db, samM, older, { pinned: true })).toBe("not_found");
    const marks = await asUser(pg, sam, (tx) => tx.query("select 1 from public.conversation_marks where conversation_id = $1", [older]));
    expect(marks.rows).toHaveLength(0);
  });

  it("a member pins a chat shared with them without changing the owner's list", async () => {
    const chat = await chatWithQuestion(samM, null, "Shared and pinned");
    await setConversationShares(db, samM, chat, { firm: false, members: [dana] });
    expect(await markConversation(db, danaM, chat, { pinned: true })).toBe("ok");
    expect((await listChats(db, danaM))[0]).toMatchObject({ id: chat, pinned: true, owned: false });
    expect((await listChats(db, samM)).find((c) => c.id === chat)).toMatchObject({ pinned: false, owned: true });
    // A mark can't be written for someone else.
    const forged = await code(
      asUser(pg, dana, (tx) =>
        tx.query("insert into public.conversation_marks (conversation_id, user_id, workspace_id, pinned_at) values ($1, $2, $3, now())", [chat, sam, firmId]),
      ),
    );
    expect(forged).toBe("42501");
  });

  it("renames the owner's chat, refusing a blank title", async () => {
    const chat = await chatWithQuestion(samM, null, "First question");
    expect(await renameConversation(db, samM, chat, "  ")).toBe("invalid");
    expect(await renameConversation(db, samM, chat, "  Notice  period ")).toBe("ok");
    expect((await getConversation(db, samM, chat))!.title).toBe("Notice period");
  });

  it("files an unfiled chat only on a matter the member can read", async () => {
    const chat = await chatWithQuestion(priyaM, null, "Unfiled");
    expect(await fileConversation(db, priyaM, chat, ridgeway)).toBe("not_allowed");
    expect((await getConversation(db, priyaM, chat))!.matterId).toBeNull();
    expect(await fileConversation(db, priyaM, chat, SEED.matters.leaseRenewal)).toBe("ok");
    expect((await getConversation(db, priyaM, chat))!.matterId).toBe(SEED.matters.leaseRenewal);
  });
});
