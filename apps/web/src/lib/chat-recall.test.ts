import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { recallNoneCopy, type ChatEvent } from "@spector/core";
import { getConversation, memberOf, openLocalDb, SEED, seedLocalFirm, setConversationShares, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// Recorded sources and a stand-in verify service: never a paid call, never the network.
import { fixtureCheckDeps } from "../../../../packages/brain/test/conversation-sources";

/**
 * Chat recall through the messages route (recorded replies, the local firm database): "last chat" uses the
 * previous chat's answer and names it, a walled chat is never recalled, an @-picked chat is used as given, and the
 * stored answer keeps where its recalled work came from.
 */

vi.mock("next/server", () => ({ connection: async () => undefined, after: (task: () => unknown) => void task() }));

let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member }));
let db: LocalDb;
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return { ...actual, localDbFromEnv: async (env: Record<string, string | undefined>) => (actual.localDbOn(env) ? db : null) };
});
vi.mock("workflow/api", () => ({
  getRun: () => ({ status: Promise.reject(new Error("WorkflowRunNotFoundError")) }),
}));
vi.mock("@/lib/checks-deps", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/checks-deps")>();
  return {
    citeCheckDeps: async (...args: Parameters<typeof actual.citeCheckDeps>) => {
      const { stopped } = await actual.citeCheckDeps(...args);
      return { ...fixtureCheckDeps(), ...(stopped ? { stopped } : {}) };
    },
    verifyClientFromEnv: () => ({ documentText: async () => ({ text: "" }) }),
  };
});

const { POST: CREATE } = await import("@/app/api/chats/route");
const { POST: SEND } = await import("@/app/api/chats/[id]/messages/route");
const { readChatStream } = await import("./chat-stream-client");

const LANDLORD = "Draft a landlord agreement for 12 Harbor Road.";
const OWNER = "Prepare an agreement for @ the landlord agreement from last chat";
const COVER = "Draft a cover letter for it.";

let dana: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "spector-recall-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
}, 120_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.stubEnv("SPECTOR_CHAT_LIVE", "");
  vi.stubEnv("VERCEL", "");
  member = dana;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function newChat(body: unknown = {}): Promise<string> {
  const res = await CREATE(
    new Request("http://localhost/api/chats", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

const send = (id: string, body: unknown) =>
  SEND(
    new Request(`http://localhost/api/chats/${id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id }) } as never,
  );

async function events(res: Response): Promise<{ events: ChatEvent[]; raw: string }> {
  const raw = await res.clone().text();
  const out: ChatEvent[] = [];
  await readChatStream(res, (e) => out.push(e));
  return { events: out, raw };
}

const of = <K extends ChatEvent["type"]>(events: ChatEvent[], type: K) =>
  events.filter((e): e is Extract<ChatEvent, { type: K }> => e.type === type);

/** A chat of `who`'s with the landlord agreement answered in it. */
async function landlordChat(who: MemberRow, matterId?: string): Promise<string> {
  member = who;
  const id = await newChat(matterId ? { matterId } : {});
  const { events: got } = await events(await send(id, { text: LANDLORD, mode: "quick" }));
  expect(of(got, "answer")).toHaveLength(1);
  return id;
}

describe("chat recall through the messages route", () => {
  it('"last chat" uses the previous chat\'s answer, emits recalled, and the reloaded thread carries it', async () => {
    const earlier = await landlordChat(dana);
    const id = await newChat();
    const { events: got } = await events(await send(id, { text: OWNER, mode: "quick" }));
    expect(got.map((e) => e.type).filter((t) => t !== "text_delta" && t !== "suggestions")).toEqual(["routed", "recalled", "answer", "final"]);
    const source = of(got, "recalled")[0]!.source;
    expect(source).toMatchObject({ conversationId: earlier, title: LANDLORD, matterName: null });

    const stored = await getConversation(db, dana, id);
    const reply = stored!.messages[1]!;
    expect(reply.content).toMatchObject({ kind: "answer", final: true, recalled: source });
    const audit = await db.asServer((q) =>
      q.query<{ recalled_from: string[] }>("select recalled_from::text[] as recalled_from from public.messages where id = $1", [reply.id]),
    );
    expect(audit.rows[0]!.recalled_from).toEqual([earlier]);
  }, 60_000);

  it("a walled chat is never recalled for Priya, by search or by pick", async () => {
    const walled = await landlordChat(dana, SEED.matters.ridgewayAcquisition);
    expect(await setConversationShares(db, dana, walled, { firm: true, members: [] })).toBe("ok");
    member = priya;
    const id = await newChat();
    for (const body of [
      { text: OWNER, mode: "quick" },
      { text: COVER, mode: "quick", recall: [walled] },
    ]) {
      const { events: got, raw } = await events(await send(id, body));
      expect(of(got, "recalled")).toEqual([]);
      expect(of(got, "clarify")).toHaveLength(1);
      expect(raw).not.toMatch(/Ridgeway|Harbor Road/);
    }
    const { events: again } = await events(await send(id, { text: OWNER, mode: "quick" }));
    expect(of(again, "clarify")[0]!.question).toBe(recallNoneCopy("landlord agreement"));
  }, 60_000);

  it("recall: [id] uses that chat", async () => {
    const picked = await landlordChat(dana);
    await landlordChat(dana);
    const id = await newChat();
    const { events: got } = await events(await send(id, { text: COVER, mode: "quick", recall: [picked] }));
    expect(of(got, "recalled")[0]!.source.conversationId).toBe(picked);
    expect(of(got, "answer")).toHaveLength(1);
  }, 60_000);

  it("a bad id, or more than three, gets a 400", async () => {
    const id = await newChat();
    expect((await send(id, { text: COVER, mode: "quick", recall: ["not-a-chat"] })).status).toBe(400);
    const four = Array.from({ length: 4 }, () => crypto.randomUUID());
    expect((await send(id, { text: COVER, mode: "quick", recall: four })).status).toBe(400);
    expect((await send(id, { text: COVER, mode: "quick", recall: "x" })).status).toBe(400);
  });
});
