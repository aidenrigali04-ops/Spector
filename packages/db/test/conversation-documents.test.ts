import { beforeAll, describe, expect, it } from "vitest";
import {
  chatDocument,
  chatFileTakenOut,
  clearChatDocument,
  createConversation,
  createMatter,
  deleteConversationWithFiles,
  getConversation,
  saveChatDocument,
  SEED,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * A chat's stored document (Files API, brain phase 2): one per chat, with the name, hash and length of the
 * document and the server-side reference to the stored file. The reference never reaches the browser, so no
 * member reads the table directly; the server reads and writes it for a member who can read the chat. A new
 * document replaces the chat's old one, and the old file's reference comes back for removal.
 */
const { dana, sam } = SEED.people;
const firmId = SEED.firmId;
const danaM = { userId: dana, firmId };
const samM = { userId: sam, firmId };
const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

let pg: TestPg;
let db: SpectorDb;
let danaChat: string;

function idOf(r: { id: string } | { error: string }): string {
  if (!("id" in r)) throw new Error(`expected an id, got ${r.error}`);
  return r.id;
}

const refused = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (err: { code?: string; message?: string }) => err.code ?? err.message,
  );

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  danaChat = idOf(await createConversation(db, danaM, { matterId: null }));
}, 60_000);

describe("a chat's stored document", () => {
  const lease = (fileRef: string) => ({ conversationId: danaChat, name: "Lease.pdf", sha256: SHA_A, chars: 1200, fileRef });

  it("is saved for the chat's member and read back", async () => {
    expect(await saveChatDocument(db, danaM, lease("file_a"))).toEqual({ fileRef: "file_a", replaced: [] });
    expect(await chatDocument(db, danaM, danaChat)).toEqual({ name: "Lease.pdf", sha256: SHA_A, chars: 1200, fileRef: "file_a", savedAt: expect.any(String) });
  });

  it("keeps the first file saved for the same document: a second save is told the one kept, and replaces nothing", async () => {
    expect(await saveChatDocument(db, danaM, lease("file_dup"))).toEqual({ fileRef: "file_a", replaced: [] });
    expect(await chatDocument(db, danaM, danaChat)).toMatchObject({ fileRef: "file_a" });
  });

  it("is replaced by the chat's next document, whose save answers the old file to remove", async () => {
    const notice = { conversationId: danaChat, name: "Notice.pdf", sha256: SHA_B, chars: 300, fileRef: "file_b" };
    expect(await saveChatDocument(db, danaM, notice)).toEqual({ fileRef: "file_b", replaced: ["file_a"] });
    expect(await chatDocument(db, danaM, danaChat)).toEqual({ name: "Notice.pdf", sha256: SHA_B, chars: 300, fileRef: "file_b", savedAt: expect.any(String) });
    const rows = await pg.query("select 1 from public.conversation_documents where conversation_id = $1", [danaChat]);
    expect(rows.rows).toHaveLength(1);
  });

  it("is cleared (the chip removed): its file comes back for removal, and nothing is attached after", async () => {
    expect(await clearChatDocument(db, samM, danaChat)).toEqual([]);
    expect(await clearChatDocument(db, danaM, danaChat)).toEqual(["file_b"]);
    expect(await chatDocument(db, danaM, danaChat)).toBeNull();
    expect(await clearChatDocument(db, danaM, danaChat)).toEqual([]);
  });

  it("is dropped by its file alone (a file found gone), leaving a newer document in place", async () => {
    await saveChatDocument(db, danaM, lease("file_c"));
    expect(await clearChatDocument(db, danaM, danaChat, "file_old")).toEqual([]);
    expect(await chatDocument(db, danaM, danaChat)).toMatchObject({ fileRef: "file_c" });
    expect(await clearChatDocument(db, danaM, danaChat, "file_c")).toEqual(["file_c"]);
    expect(await chatDocument(db, danaM, danaChat)).toBeNull();
  });

  it("is neither read, written nor cleared by a member who can't read the chat", async () => {
    await saveChatDocument(db, danaM, lease("file_d"));
    expect(await chatDocument(db, samM, danaChat)).toBeNull();
    expect(await saveChatDocument(db, samM, { ...lease("file_x"), sha256: "c".repeat(64) })).toBeNull();
    expect(await clearChatDocument(db, samM, danaChat)).toEqual([]);
    expect(await chatDocument(db, danaM, danaChat)).toMatchObject({ fileRef: "file_d" });
  });

  it("follows the chat's matter wall: walled off the matter, its chat's document is unreadable", async () => {
    const walled = idOf(await createMatter(db, samM, { name: "Sam's review", clientId: SEED.clients.bellhaven, access: "walled" }));
    const samChat = idOf(await createConversation(db, samM, { matterId: walled }));
    await saveChatDocument(db, samM, { conversationId: samChat, name: "Memo.pdf", sha256: SHA_A, chars: 10, fileRef: "file_sam" });
    expect(await chatDocument(db, samM, samChat)).toMatchObject({ fileRef: "file_sam" });
    expect(await chatDocument(db, danaM, samChat)).toBeNull();
  });

  it("can't be read or written directly by a signed-in member, even their own, or by an anonymous caller", async () => {
    expect(await refused(asUser(pg, dana, (tx) => tx.query("select file_ref from public.conversation_documents")))).toBe("42501");
    expect(
      await refused(
        asUser(pg, dana, (tx) =>
          tx.query(
            "insert into public.conversation_documents (workspace_id, conversation_id, name, sha256, chars, file_ref, created_by) values ($1, $2, 'x', $3, 1, 'f', $4)",
            [firmId, danaChat, "d".repeat(64), dana],
          ),
        ),
      ),
    ).toBe("42501");
    expect(await refused(asAnon(pg, (tx) => tx.query("select 1 from public.conversation_documents")))).toBe("42501");
    const rls = await pg.query<{ on: boolean }>("select relrowsecurity as on from pg_class where oid = 'public.conversation_documents'::regclass");
    expect(rls.rows[0]!.on).toBe(true);
  });

  it("goes with its chat: deleting it returns the file reference to remove; another member's delete returns nothing", async () => {
    const chat = idOf(await createConversation(db, danaM, { matterId: null }));
    await saveChatDocument(db, danaM, { conversationId: chat, name: "One.pdf", sha256: SHA_A, chars: 1, fileRef: "file_1" });
    expect(await deleteConversationWithFiles(db, samM, chat)).toEqual({ status: "not_found", fileRefs: [] });
    expect(await chatDocument(db, danaM, chat)).toMatchObject({ fileRef: "file_1" });
    expect(await deleteConversationWithFiles(db, danaM, chat)).toEqual({ status: "ok", fileRefs: ["file_1"] });
    expect(await getConversation(db, danaM, chat)).toBeNull();
    const left = await pg.query("select 1 from public.conversation_documents where conversation_id = $1", [chat]);
    expect(left.rows).toEqual([]);
  });

  it("whose file was taken out keeps its name, and nothing answers a reference to remove for it", async () => {
    const chat = idOf(await createConversation(db, danaM, { matterId: null }));
    const doc = { conversationId: chat, name: "One.pdf", sha256: SHA_A, chars: 1, fileRef: "file_out" };
    await saveChatDocument(db, danaM, doc);
    // Another firm's, or a file the chat no longer holds: nothing changes.
    await chatFileTakenOut(db, "00000000-0000-4000-8000-0000000000ff", "file_out");
    await chatFileTakenOut(db, firmId, "file_before");
    expect(await chatDocument(db, danaM, chat)).toEqual({ name: "One.pdf", sha256: SHA_A, chars: 1, fileRef: "file_out", savedAt: expect.any(String) });
    await chatFileTakenOut(db, firmId, "file_out");
    expect(await chatDocument(db, danaM, chat)).toMatchObject({ name: "One.pdf", gone: true });
    // The same document added again is stored anew, with its own file.
    expect(await saveChatDocument(db, danaM, { ...doc, fileRef: "file_new" })).toEqual({ fileRef: "file_new", replaced: [] });
    expect(await chatDocument(db, danaM, chat)).toEqual({ name: "One.pdf", sha256: SHA_A, chars: 1, fileRef: "file_new", savedAt: expect.any(String) });
    await chatFileTakenOut(db, firmId, "file_new");
    expect(await saveChatDocument(db, danaM, { ...doc, sha256: SHA_B, fileRef: "file_other" })).toEqual({ fileRef: "file_other", replaced: [] });
    await chatFileTakenOut(db, firmId, "file_other");
    expect(await clearChatDocument(db, danaM, chat)).toEqual([]);
    expect(await chatDocument(db, danaM, chat)).toBeNull();
    await saveChatDocument(db, danaM, doc);
    await chatFileTakenOut(db, firmId, "file_out");
    expect(await deleteConversationWithFiles(db, danaM, chat)).toEqual({ status: "ok", fileRefs: [] });
  });

  it("can't be saved into a deleted chat: the save answers null, so the caller removes its upload", async () => {
    const chat = idOf(await createConversation(db, danaM, { matterId: null }));
    await deleteConversationWithFiles(db, danaM, chat);
    expect(await saveChatDocument(db, danaM, { conversationId: chat, name: "Late.pdf", sha256: SHA_A, chars: 1, fileRef: "file_late" })).toBeNull();
  });

  it("refuses a malformed hash, an empty name or reference", async () => {
    const chat = idOf(await createConversation(db, danaM, { matterId: null }));
    const doc = { conversationId: chat, name: "x", sha256: "e".repeat(64), chars: 1, fileRef: "f" };
    expect(await refused(saveChatDocument(db, danaM, { ...doc, sha256: "not-a-hash" }))).toBe("23514");
    expect(await refused(saveChatDocument(db, danaM, { ...doc, name: "" }))).toBe("23514");
    expect(await refused(saveChatDocument(db, danaM, { ...doc, fileRef: "" }))).toBe("23514");
  });
});
