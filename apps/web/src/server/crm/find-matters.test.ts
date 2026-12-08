import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openLocalDb, SEED, seedLocalFirm, type LocalDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** ⌘K's matter search (C1): only the viewer's current firm, behind the walls, and a wildcard matches nothing. */

let db: LocalDb;
let viewer = { id: SEED.people.dana as string, firm: { id: SEED.firmId as string } };
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({ getViewer: async () => viewer }));

const { findMatters } = await import("./matters");
const OTHER_FIRM = "5eed0000-0000-4000-8000-0000000f0002";

beforeAll(async () => {
  db = await openLocalDb(join(mkdtempSync(join(tmpdir(), "spector-find-")), "db"), resolve(process.cwd(), "..", "..", "supabase", "migrations"));
  await seedLocalFirm(db);
  // Dana is also in another firm, which has its own Bellhaven matter.
  await db.asServer(async (q) => {
    await q.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Elsewhere LLP', $2)", [OTHER_FIRM, SEED.people.dana]);
    const c = await q.query<{ id: string }>(
      "insert into public.clients (workspace_id, name, kind, created_by) values ($1, 'Bellhaven Elsewhere Ltd.', 'organization', $2) returning id",
      [OTHER_FIRM, SEED.people.dana],
    );
    await q.query("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, 'Bellhaven elsewhere claim', 'open', $3)", [
      OTHER_FIRM,
      c.rows[0]!.id,
      SEED.people.dana,
    ]);
  });
}, 120_000);
afterAll(async () => db?.close());

describe("findMatters", () => {
  it("finds only the viewer's current firm's matters, even when they are in another firm too", async () => {
    viewer = { id: SEED.people.dana, firm: { id: SEED.firmId } };
    const here = await findMatters("bellhaven");
    expect(here.map((m) => m.name).sort()).toEqual(["Bellhaven contract dispute", "Bellhaven lease renewal"]);
    expect(here[0]).toMatchObject({ id: expect.any(String), number: expect.any(String), clientName: expect.stringContaining("Bellhaven") });
    viewer = { id: SEED.people.dana, firm: { id: OTHER_FIRM } };
    expect((await findMatters("bellhaven")).map((m) => m.name)).toEqual(["Bellhaven elsewhere claim"]);
  });

  it("keeps the walls: a paralegal off the walled team doesn't find it", async () => {
    viewer = { id: SEED.people.priya, firm: { id: SEED.firmId } };
    expect(await findMatters("ridgeway")).toEqual([]);
    viewer = { id: SEED.people.sam, firm: { id: SEED.firmId } };
    expect((await findMatters("ridgeway")).map((m) => m.id)).toEqual([SEED.matters.ridgewayAcquisition]);
  });

  it("a blank or wildcard-only search lists nothing, rather than the firm's first matters", async () => {
    viewer = { id: SEED.people.dana, firm: { id: SEED.firmId } };
    for (const q of ["", "   ", "*", " * ** "]) expect(await findMatters(q)).toEqual([]);
  });
});
