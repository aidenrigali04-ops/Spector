import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A matter's conflict search and its review, against a local Postgres on disk with the seeded firm, where part
 * of a matter is behind a wall the reader isn't on. Sam is an attorney, so he may clear conflicts; a new client,
 * Quarry Point, has one walled matter with only Dana on it.
 */

let db: SpectorDb | null = null;
let viewer = SEED.people.dana as string;
const refresh = vi.fn();

vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  getViewer: async () => ({ id: viewer, role: viewer === SEED.people.dana ? "owner" : "attorney", firm: { id: SEED.firmId, name: SEED.firmName, timezone: "America/New_York" } }),
}));

const { checkConflicts, decideConflicts } = await import("./actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const QUARRY = "5eed0000-0000-4000-8000-0000000c11e9";
const QUARRY_MATTER = "5eed0000-0000-4000-8000-00000000a779";
const AUDIT = "5eed0000-0000-4000-8000-00000000a77a";
const { dana, sam } = SEED.people;
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const statusOf = async (matter: string) =>
  (await q<{ status: string; count: number }>("select conflicts_status::text as status, conflicts_hit_count as count from public.matters where id = $1", [matter]))[0];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-conflicts-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, 'Quarry Point Partners', 'organization', $3)", [
    QUARRY,
    SEED.firmId,
    dana,
  ]);
  await q("insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Quarry Point review', 'walled', $4)", [
    QUARRY_MATTER,
    SEED.firmId,
    QUARRY,
    dana,
  ]);
  // An open Bellhaven matter, with Quarry Point as an adverse party by name only: Sam sees the name, not the client it finds.
  await q("insert into public.matters (id, workspace_id, client_id, name, access, created_by) values ($1, $2, $3, 'Bellhaven supply audit', 'open', $4)", [
    AUDIT,
    SEED.firmId,
    SEED.clients.bellhaven,
    dana,
  ]);
  await q("insert into public.matter_parties (workspace_id, matter_id, role, organization, created_by) values ($1, $2, 'adverse_party', 'Quarry Point Partners', $3)", [
    SEED.firmId,
    AUDIT,
    dana,
  ]);
}, 60_000);

afterEach(() => {
  viewer = dana;
  refresh.mockClear();
});

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("a matter's conflict search behind a wall", () => {
  it("doesn't run for someone who can't see every party, and reads the record again to say why", async () => {
    await q("insert into public.matter_parties (workspace_id, matter_id, role, client_id, created_by) values ($1, $2, 'related_party', $3, $4)", [
      SEED.firmId,
      SEED.matters.contractDispute,
      QUARRY,
      dana,
    ]);
    viewer = sam;
    expect(await checkConflicts(SEED.matters.contractDispute)).toEqual({ ok: false, reason: "partial" });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(await statusOf(SEED.matters.contractDispute)).toMatchObject({ status: "not_started" });

    viewer = dana;
    expect(await checkConflicts(SEED.matters.contractDispute)).toMatchObject({ ok: true });
    viewer = sam;
    expect(await decideConflicts({ id: SEED.matters.contractDispute, expected: "in_review", value: "cleared" })).toEqual({
      ok: false,
      reason: "invalid",
      message: "A party on this matter is behind a wall you're not on. Someone who can see every party clears conflicts.",
    });
    expect(await statusOf(SEED.matters.contractDispute)).toMatchObject({ status: "in_review" });
  });

  it("leaves searching again and clearing to someone who can see everything the search found", async () => {
    // Quarry Point the client, and the party the first test put on the contract dispute.
    expect(await checkConflicts(AUDIT)).toEqual({ ok: true, hits: 2 });
    const searched = await statusOf(AUDIT);
    expect(searched).toEqual({ status: "in_review", count: 2 });

    viewer = sam;
    refresh.mockClear();
    // Searching again would drop what Sam can't see: refused, and the record reads again.
    expect(await checkConflicts(AUDIT)).toEqual({ ok: false, reason: "partial" });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(await statusOf(AUDIT)).toEqual(searched);
    expect(await decideConflicts({ id: AUDIT, expected: "in_review", value: "cleared" })).toEqual({
      ok: false,
      reason: "invalid",
      message: "Some of what the conflict search found is behind a wall you're not on. Someone who can see it clears conflicts.",
    });
    // Marking a conflict hides nothing, so Sam may.
    expect(await decideConflicts({ id: AUDIT, expected: "in_review", value: "conflict" })).toMatchObject({ ok: true });

    viewer = dana;
    expect(await decideConflicts({ id: AUDIT, expected: "conflict", value: "cleared" })).toMatchObject({ ok: true });
    expect(await statusOf(AUDIT)).toEqual({ status: "cleared", count: 2 });
  });
});
