import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  addMessage,
  clientContextFor,
  createConversation,
  memberOf,
  openLocalDb,
  SEED,
  seedLocalFirm,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => undefined }));

// The signed-in member, and the local firm database on a fresh folder (the real migrations and seed).
let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => ({ ...(await importActual<typeof import("@/lib/member")>()), currentMember: async () => member }));
let db: LocalDb;
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return { ...actual, localDbFromEnv: async (env: Record<string, string | undefined>) => (actual.localDbOn(env) ? db : null) };
});

const { POST } = await import("@/app/api/clients/[id]/notes-from-chat/route");

let dana: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "spector-notes-"));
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
  vi.stubEnv("VERCEL", "");
  member = dana;
});

/** A chat of `by`'s with one stored answer. */
async function answered(by: MemberRow, matterId: string | null) {
  const made = await createConversation(db, by, { matterId });
  if (!("id" in made)) throw new Error(made.error);
  const { id: messageId } = await addMessage(db, by, made.id, "assistant", {
    kind: "answer",
    answer: { kind: "general", text: "Rent is due on the first.", general: true, citations: [], quotes: [] },
    sources: [],
    final: true,
  });
  return { conversationId: made.id, messageId };
}

const post = (clientId: string, body: unknown) =>
  POST(
    new Request(`http://localhost/api/clients/${clientId}/notes-from-chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: clientId }) } as never,
  );

describe("POST /api/clients/[id]/notes-from-chat", () => {
  it("adds the note with its source, and the client's chats see it", async () => {
    const source = await answered(dana, SEED.matters.contractDispute);
    const res = await post(SEED.clients.bellhaven, { title: "Rent", body: "Rent is due on the first.", ...source });
    expect(res.status).toBe(201);
    expect(await clientContextFor(db, dana, SEED.matters.leaseRenewal)).toContain("Rent\nRent is due on the first.");
  });

  it("refuses a member outside the wall with 404, not 403, as for a client that doesn't exist", async () => {
    member = priya;
    const source = await answered(priya, null);
    const walled = await post(SEED.clients.ridgeway, { title: null, body: "Priya's note", ...source });
    const missing = await post("0c7a0000-0000-4000-8000-0000000000ee", { title: null, body: "Priya's note", ...source });
    expect(walled.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await walled.json()).toEqual(await missing.json());
  });

  it("refuses a body it can't read with 400, and a signed-out request with 401", async () => {
    const source = await answered(dana, null);
    expect((await post(SEED.clients.bellhaven, "{")).status).toBe(400);
    expect((await post(SEED.clients.bellhaven, { body: "", ...source, title: null })).status).toBe(400);
    member = null;
    expect((await post(SEED.clients.bellhaven, { title: null, body: "x", ...source })).status).toBe(401);
  });
});
