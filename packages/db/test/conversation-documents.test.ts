import { beforeAll, describe, expect, it } from "vitest";
import {
  chatDocumentFile,
  createConversation,
  createMatter,
  deleteConversationWithFiles,
  getConversation,
  latestChatDocument,
  saveChatDocumentFile,
  SEED,
  type SpectorDb,
} from "../src";
import { asAnon, asUser, createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * A chat's stored document (Files API, brain phase 2): the name, hash and length of the document a chat was
 * asked about, and the server-side reference to the stored file. The reference never reaches the browser, so
 * no member reads the table directly; the server reads and writes it for a member who can read the chat.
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

describe("a chat's stored documents", () => {
  it("are saved for the chat's member and read back by hash; the latest is the newest", async () => {
    expect(await saveChatDocumentFile(db, danaM, { conversationId: danaChat, name: "Lease.pdf", sha256: SHA_A, chars: 1200, fileRef: "file_a" })).toEqual({ fileRef: "file_a" });
    expect(await chatDocumentFile(db, danaM, danaChat, SHA_A)).toEqual({ fileRef: "file_a" });
    expect(await chatDocumentFile(db, danaM, danaChat, SHA_B)).toBeNull();
    expect(await latestChatDocument(db, danaM, danaChat)).toEqual({ name: "Lease.pdf", chars: 1200, fileRef: "file_a" });
    await saveChatDocumentFile(db, danaM, { conversationId: danaChat, name: "Notice.pdf", sha256: SHA_B, chars: 300, fileRef: "file_b" });
    expect(await latestChatDocument(db, danaM, danaChat)).toEqual({ name: "Notice.pdf", chars: 300, fileRef: "file_b" });
  });

  it("keep the first file saved for the same document: a second save is told the one kept", async () => {
    expect(await saveChatDocumentFile(db, danaM, { conversationId: danaChat, name: "Lease.pdf", sha256: SHA_A, chars: 1200, fileRef: "file_dup" })).toEqual({ fileRef: "file_a" });
    expect(await chatDocumentFile(db, danaM, danaChat, SHA_A)).toEqual({ fileRef: "file_a" });
  });

  it("are neither read nor written by a member who can't read the chat", async () => {
    expect(await chatDocumentFile(db, samM, danaChat, SHA_A)).toBeNull();
    expect(await latestChatDocument(db, samM, danaChat)).toBeNull();
    expect(await saveChatDocumentFile(db, samM, { conversationId: danaChat, name: "x", sha256: "c".repeat(64), chars: 1, fileRef: "file_x" })).toBeNull();
    expect(await chatDocumentFile(db, danaM, danaChat, "c".repeat(64))).toBeNull();
  });

  it("follow the chat's matter wall: walled off the matter, its chat's documents are unreadable", async () => {
    const walled = idOf(await createMatter(db, samM, { name: "Sam's review", clientId: SEED.clients.bellhaven, access: "walled" }));
    const samChat = idOf(await createConversation(db, samM, { matterId: walled }));
    await saveChatDocumentFile(db, samM, { conversationId: samChat, name: "Memo.pdf", sha256: SHA_A, chars: 10, fileRef: "file_sam" });
    expect(await latestChatDocument(db, samM, samChat)).toMatchObject({ fileRef: "file_sam" });
    expect(await latestChatDocument(db, danaM, samChat)).toBeNull();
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

  it("go with their chat: deleting it returns the file references to remove", async () => {
    const chat = idOf(await createConversation(db, danaM, { matterId: null }));
    await saveChatDocumentFile(db, danaM, { conversationId: chat, name: "One.pdf", sha256: SHA_A, chars: 1, fileRef: "file_1" });
    await saveChatDocumentFile(db, danaM, { conversationId: chat, name: "Two.pdf", sha256: SHA_B, chars: 1, fileRef: "file_2" });
    expect(await deleteConversationWithFiles(db, samM, chat)).toEqual({ status: "not_found", fileRefs: [] });
    const done = await deleteConversationWithFiles(db, danaM, chat);
    expect(done.status).toBe("ok");
    expect([...done.fileRefs].sort()).toEqual(["file_1", "file_2"]);
    expect(await getConversation(db, danaM, chat)).toBeNull();
    const left = await pg.query("select 1 from public.conversation_documents where conversation_id = $1", [chat]);
    expect(left.rows).toEqual([]);
  });

  it("refuse a malformed hash, an empty name or reference", async () => {
    expect(await refused(saveChatDocumentFile(db, danaM, { conversationId: danaChat, name: "x", sha256: "not-a-hash", chars: 1, fileRef: "f" }))).toBe("23514");
    expect(await refused(saveChatDocumentFile(db, danaM, { conversationId: danaChat, name: "", sha256: "e".repeat(64), chars: 1, fileRef: "f" }))).toBe("23514");
    expect(await refused(saveChatDocumentFile(db, danaM, { conversationId: danaChat, name: "x", sha256: "e".repeat(64), chars: 1, fileRef: "" }))).toBe("23514");
  });
});
