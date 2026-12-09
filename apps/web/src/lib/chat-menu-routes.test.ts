import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createConversation, memberOf, openLocalDb, SEED, seedLocalFirm, type LocalDb, type MemberRow } from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => undefined, after: (task: () => unknown) => void task() }));

let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member }));
let db: LocalDb;
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return { ...actual, localDbFromEnv: async (env: Record<string, string | undefined>) => (actual.localDbOn(env) ? db : null) };
});

const { GET: LIST } = await import("@/app/api/chats/route");
const { PATCH, DELETE } = await import("@/app/api/chats/[id]/route");
const SHARES = await import("@/app/api/chats/[id]/shares/route");

let dana: MemberRow;
let sam: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "spector-chat-menu-"));
  db = await openLocalDb(join(dir, "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  sam = (await memberOf(db, SEED.people.sam, SEED.firmId))!;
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

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const patch = (id: string, body: unknown) =>
  PATCH(new Request(`http://localhost/api/chats/${id}`, { method: "PATCH", body: JSON.stringify(body) }), ctx(id));
const share = (id: string, body: unknown) =>
  SHARES.PUT(new Request(`http://localhost/api/chats/${id}/shares`, { method: "PUT", body: JSON.stringify(body) }), ctx(id));
const list = async (query = "") => {
  const res = await LIST(new Request(`http://localhost/api/chats?limit=50${query}`));
  return ((await res.json()) as { chats: { id: string; title: string | null; pinned: boolean; owned: boolean; sharedBy: string | null }[] }).chats;
};
async function newChat(by: MemberRow, matterId: string | null = null): Promise<string> {
  const made = await createConversation(db, by, { matterId });
  if (!("id" in made)) throw new Error("not made");
  return made.id;
}

describe("the chat menu's routes", () => {
  it("renames, pins, archives and restores a chat", async () => {
    const id = await newChat(dana);
    expect((await patch(id, { title: "   " })).status).toBe(400);
    expect((await patch(id, { title: "Lease notice" })).status).toBe(204);
    expect((await patch(id, { pinned: true })).status).toBe(204);
    expect((await list())[0]).toMatchObject({ id, title: "Lease notice", pinned: true, owned: true });
    expect((await patch(id, { archived: true })).status).toBe(204);
    expect((await list()).map((c) => c.id)).not.toContain(id);
    expect((await list("&archived=1")).map((c) => c.id)).toContain(id);
    expect((await patch(id, { archived: false })).status).toBe(204);
    expect((await list()).map((c) => c.id)).toContain(id);
    expect((await patch(id, { pinned: "yes" })).status).toBe(400);
  });

  it("adds an unfiled chat to a matter the member can see, and never moves it again", async () => {
    member = priya;
    const id = await newChat(priya);
    expect((await patch(id, { matterId: SEED.matters.ridgewayAcquisition })).status).toBe(404);
    expect((await patch(id, { matterId: SEED.matters.leaseRenewal })).status).toBe(204);
    expect((await patch(id, { matterId: SEED.matters.contractDispute })).status).toBe(409);
  });

  it("shares with firm members only; the recipient sees it under Shared with me, read-only", async () => {
    member = sam;
    const id = await newChat(sam);
    await patch(id, { title: "For Priya" });
    const got = await SHARES.GET(new Request(`http://localhost/api/chats/${id}/shares`), ctx(id));
    const body = (await got.json()) as { firm: boolean; members: string[]; people: { id: string }[] };
    expect(body).toMatchObject({ firm: false, members: [] });
    expect(body.people.map((p) => p.id).sort()).toEqual([dana.userId, priya.userId].sort());
    expect((await share(id, { firm: false, members: ["0c7a0000-0000-4000-8000-0000000000aa"] })).status).toBe(400);
    expect((await share(id, { firm: false, members: [priya.userId] })).status).toBe(204);

    member = priya;
    expect((await list()).find((c) => c.id === id)).toMatchObject({ owned: false, sharedBy: expect.any(String) });
    // Read-only: no rename, share or delete; her own pin is fine.
    expect((await patch(id, { title: "Mine now" })).status).toBe(404);
    expect((await share(id, { firm: true, members: [] })).status).toBe(404);
    expect((await DELETE(new Request(`http://localhost/api/chats/${id}`), ctx(id))).status).toBe(404);
    expect((await patch(id, { pinned: true })).status).toBe(204);

    member = dana;
    expect((await list()).map((c) => c.id)).not.toContain(id);
  });

  it("a chat on a walled matter stays hidden from a walled-off member, even shared with the firm", async () => {
    member = sam;
    const id = await newChat(sam, SEED.matters.ridgewayAcquisition);
    expect((await share(id, { firm: true, members: [priya.userId] })).status).toBe(204);
    member = priya;
    expect((await list()).map((c) => c.id)).not.toContain(id);
    member = dana;
    expect((await list()).map((c) => c.id)).toContain(id);
  });

  it("deletes the owner's chat", async () => {
    const id = await newChat(dana);
    expect((await DELETE(new Request(`http://localhost/api/chats/${id}`), ctx(id))).status).toBe(204);
    expect((await DELETE(new Request(`http://localhost/api/chats/${id}`), ctx(id))).status).toBe(404);
  });

  it("answers a visitor 401", async () => {
    member = null;
    const id = await newChat(dana);
    expect((await patch(id, { pinned: true })).status).toBe(401);
  });
});
