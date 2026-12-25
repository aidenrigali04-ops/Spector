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
const { inquiriesForClient } = await import("@/server/intake");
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
  await q(
    "insert into public.events (workspace_id, kind, title, client_id, organizer_id, starts_at, ends_at, time_zone, created_by) values ($1, 'meeting', 'Quarry call', $2, $3, '2026-12-01T15:00Z', '2026-12-01T16:00Z', 'America/New_York', $3)",
    [SEED.firmId, other, sam],
  );
  await q("insert into public.time_entries (workspace_id, client_id, matter_id, timekeeper_id, work_date, minutes, created_by) values ($1, $2, $3, $4, '2026-12-01', 30, $4)", [SEED.firmId, other, matter, sam]);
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
    expect(loaded.preview.sides[1].counts).toMatchObject({ matters: 1, activities: 1, meetings: 0, events: 1, invoices: 0, time: 1, expenses: 0, rates: 0 });
    expect(loaded.preview.canMerge).toBe(true);
    const nobody = { opens: null, shared: 0, closes: [], portal: { sees: [], loses: [] } };
    expect(loaded.preview.effects).toEqual({ kept: [nobody, nobody] });
  });

  it("keeps two clients with a wall between them apart, whichever is kept, and says why", async () => {
    // The Ridgeway review is walled to Dana and Sam; Priya can open Bellhaven.
    const { bellhaven, ridgeway } = SEED.clients;
    const why = "Some people at the firm are kept out of one of these clients. Merged, its notes, events and messages would open to them, so these two stay apart.";
    const loaded = await loadMergePreview({ object: "client", keep: bellhaven, other: ridgeway });
    if (!loaded.ok) throw new Error(loaded.message);
    expect(loaded.preview.effects?.kept.map((k) => k.opens)).toEqual(["walled", "walled"]);
    for (const [keep, gone] of [
      [bellhaven, ridgeway],
      [ridgeway, bellhaven],
    ] as const)
      expect(await mergeRecords({ object: "client", keep, other: gone, take: [] })).toEqual({ ok: false, reason: "walled", message: why });
    const [left] = await q<{ n: number }>("select count(*)::int as n from public.clients where id = any($1::uuid[]) and deleted_at is null", [[bellhaven, ridgeway]]);
    expect(left!.n).toBe(2);
  });

  it("tells someone who can't see the wall only that part of one is on a matter they can't open", async () => {
    // Bellhaven's lease renewal is its team's (Dana, Priya). Sam can open Bellhaven by its other matter.
    signedIn = sam;
    const { bellhaven } = SEED.clients;
    const [lease] = await q<{ id: string }>("select id from public.matters where client_id = $1 and access = 'team'", [bellhaven]);
    const loaded = await loadMergePreview({ object: "client", keep: kept, other: bellhaven });
    if (!loaded.ok) throw new Error(loaded.message);
    // The other way round nothing of Bellhaven's moves, and everyone can open it already.
    expect(loaded.preview.effects?.kept.map((k) => k.opens)).toEqual(["restricted", null]);
    const message = "Part of the other record is on a matter you can't open. Someone who can open that matter may be able to merge them.";
    expect(await mergeRecords({ object: "client", keep: kept, other: bellhaven, take: [] })).toEqual({ ok: false, reason: "restricted", message });
    expect(lease).toBeTruthy();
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
      moved: { matters: 1, people: 0, parties: 0, activities: 1, tasks: 0, documents: 0, events: 1, meetings: 0 },
    });
    const [m] = await q<{ client_id: string }>("select client_id from public.matters where id = $1", [matter]);
    const [c] = await q<{ email: string }>("select email from public.clients where id = $1", [kept]);
    expect(m!.client_id).toBe(kept);
    // What's on the matter or the client goes too: the time logged and the call in the calendar.
    expect(await q("select client_id from public.time_entries where matter_id = $1 union all select client_id from public.events where title = 'Quarry call'", [matter])).toEqual([
      { client_id: kept },
      { client_id: kept },
    ]);
    expect(c!.email).toBe("office@quarrylane.example");
    expect(await paired()).toBe(false);
    const gone = await getClientRecord(other);
    expect(gone?.client.deleted?.mergedInto).toEqual({ id: kept, name: "Quarry Lane Partners" });
  });

  it("keeps both inquiries when two leads are one person, the latest first, and stops calling either a possible client", async () => {
    const lead = (name: string) => id("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'person', $2, 'lead', $3) returning id", [SEED.firmId, name, dana]);
    const [first, again] = [await lead("Marla Quince"), await lead("Marla Quince (web inquiry)")];
    const wrote = (client: string, summary: string, at: string) =>
      q(
        `insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, summary, possible_conflict, matches_client, created_at)
         values (gen_random_uuid(), $1, $2, 'person', 'Marla Quince', $3, true, true, $4)`,
        [SEED.firmId, client, summary, at],
      );
    await wrote(first, "A dispute with my builder.", "2026-11-02T15:00Z");
    await wrote(again, "The builder has stopped answering.", "2026-12-02T15:00Z");
    expect(await inquiriesForClient(again)).toMatchObject([{ summary: "The builder has stopped answering.", matchesClient: true }]);

    expect(await mergeRecords({ object: "client", keep: first, other: again, take: [] })).toMatchObject({ ok: true });
    const both = await inquiriesForClient(first);
    expect(both.map((i) => [i.summary, i.matchesClient])).toEqual([
      ["The builder has stopped answering.", false],
      ["A dispute with my builder.", false],
    ]);
    // The lead that was merged in isn't a match for its own inquiry.
    expect(both.flatMap((i) => i.searches.flatMap((s) => s.hits.map((h) => h.id)))).not.toContain(again);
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
