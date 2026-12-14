import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Duplicates and merge (Task 33) against a local Postgres on disk with the seeded firm (Marrow & Lisle LLP):
 * a suggested pair, reviewed and merged through the actions, leaves the list; Not duplicates and its Undo; who may
 * merge; and the merged record's page saying where it went. The two Quarry Lane clients are synthetic.
 */

let db: SpectorDb | null = null;
const { dana, sam, priya } = SEED.people;
const ROLES: Record<string, string> = { [dana]: "owner", [sam]: "attorney", [priya]: "paralegal" };
let signedIn: string = dana;

vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: signedIn, role: ROLES[signedIn], firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));
vi.mock("@/lib/member", () => ({
  currentMember: async () => ({ userId: signedIn, firmId: SEED.firmId, firmName: "Marrow & Lisle LLP", name: "", email: "", role: ROLES[signedIn] }),
}));

const { duplicatePairs } = await import("@/server/crm/merge");
const { getClientRecord } = await import("@/server/crm/client-record");
const { getTimeline } = await import("@/server/crm/timeline");
const { dismissDuplicate, findMergeCandidates, loadMergePreview, mergeRecords, undoDismissDuplicate } = await import("./merge-actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
let kept: string;
let other: string;
let matter: string;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const id = async (sql: string, params: unknown[]) => (await q<{ id: string }>(sql, params))[0]!.id;
const paired = async () => (await duplicatePairs("client")).some((p) => [p.a.id, p.b.id].sort().join() === [kept, other].sort().join());

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-merge-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  kept = await id(
    "insert into public.clients (workspace_id, kind, name, status, domain, created_by, created_at) values ($1, 'organization', 'Quarry Lane Partners', 'client', 'quarrylane.example', $2, '2026-01-05') returning id",
    [SEED.firmId, dana],
  );
  other = await id(
    "insert into public.clients (workspace_id, kind, name, status, domain, email, created_by) values ($1, 'organization', 'Quarry Lane', 'lead', 'quarrylane.example', 'office@quarrylane.example', $2) returning id",
    [SEED.firmId, sam],
  );
  matter = await id("insert into public.matters (workspace_id, client_id, name, practice_area, access, created_by) values ($1, $2, 'Quarry lease', 'Real estate', 'open', $3) returning id", [
    SEED.firmId,
    other,
    sam,
  ]);
  await q("insert into public.activities (workspace_id, kind, client_id, body, created_by) values ($1, 'note', $2, 'Wants the lease by Friday.', $3)", [SEED.firmId, other, sam]);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  signedIn = dana;
});

describe("duplicates and merge", () => {
  it("suggests the pair, older record first, with why", async () => {
    const pair = (await duplicatePairs("client")).find((p) => p.a.id === kept || p.b.id === kept);
    expect(pair).toMatchObject({ a: { id: kept, name: "Quarry Lane Partners", detail: "quarrylane.example" }, b: { id: other, name: "Quarry Lane" }, reasons: ["domain"] });
  });

  it("marks a pair as not duplicates, and Undo brings it back", async () => {
    expect(await dismissDuplicate({ object: "client", a: other, b: kept })).toEqual({ ok: true });
    expect(await paired()).toBe(false);
    expect(await undoDismissDuplicate({ object: "client", a: kept, b: other })).toEqual({ ok: true });
    expect(await paired()).toBe(true);
  });

  it("finds records to merge with by name, leaving out the record itself", async () => {
    const found = await findMergeCandidates({ object: "client", query: "quarry", exclude: kept });
    expect(found.map((r) => r.name)).toEqual(["Quarry Lane"]);
  });

  it("shows both records side by side with what would move", async () => {
    const loaded = await loadMergePreview({ object: "client", keep: kept, other });
    if (!loaded.ok) throw new Error(loaded.message);
    expect(loaded.preview.sides.map((s) => s.name)).toEqual(["Quarry Lane Partners", "Quarry Lane"]);
    expect(loaded.preview.sides[1].values).toMatchObject({ email: "office@quarrylane.example", status: "lead" });
    expect(loaded.preview.sides[1].counts).toMatchObject({ matters: 1, activities: 1 });
    expect(loaded.preview.canMerge).toBe(true);
  });

  it("refuses a paralegal, saying who may", async () => {
    signedIn = priya;
    expect(await mergeRecords({ object: "client", keep: kept, other, take: [] })).toEqual({
      ok: false,
      reason: "not_allowed",
      message: "Only the firm's owners, admins and attorneys merge records.",
    });
  });

  it("merges: the matter and note move, the picked email is saved, the pair leaves the list and the other's page says where it went", async () => {
    signedIn = sam;
    expect(await mergeRecords({ object: "client", keep: kept, other, take: ["email"] })).toEqual({
      ok: true,
      moved: { matters: 1, people: 0, parties: 0, activities: 1, tasks: 0, documents: 0, emails: 0 },
    });
    const [m] = await q<{ client_id: string }>("select client_id from public.matters where id = $1", [matter]);
    const [c] = await q<{ email: string }>("select email from public.clients where id = $1", [kept]);
    expect(m!.client_id).toBe(kept);
    expect(c!.email).toBe("office@quarrylane.example");
    expect(await paired()).toBe(false);
    const gone = await getClientRecord(other);
    expect(gone?.client.deleted?.mergedInto).toEqual({ id: kept, name: "Quarry Lane Partners" });
  });

  it("says on both timelines who merged which record into which", async () => {
    signedIn = sam;
    const merges = async (id: string) => (await getTimeline({ object: "client", id })).items.filter((i) => i.kind === "merge");
    expect(await merges(kept)).toEqual([
      expect.objectContaining({ kind: "merge", role: "kept", by: "Sam Reyes", other: { object: "client", id: other, name: "Quarry Lane" }, moved: expect.objectContaining({ matters: 1, activities: 1 }) }),
    ]);
    expect(await merges(other)).toEqual([expect.objectContaining({ kind: "merge", role: "merged", other: { object: "client", id: kept, name: "Quarry Lane Partners" } })]);
  });
});
