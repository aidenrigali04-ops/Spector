import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The data quality list (Task 33c) against a local Postgres on disk with the seeded firm (Marrow & Lisle LLP):
 * formatting fixes, people with no role at their client and quiet clients; a dismissal hiding a row until its
 * value changes; an accepted fix leaving the list; and walls. Harbor & Reed, Quarry Lane, Fresh Co and their
 * people are synthetic.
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

const { dataQuality } = await import("@/server/crm/data-quality");
const { dismissIssue, undoDismissIssue } = await import("./data-quality-actions");
const { saveProperty } = await import("./property-actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
const NOW = new Date("2026-12-13T15:00:00.000Z");
let dir: string;
let harbor: string;
let quarry: string;
let fresh: string;
let jordan: string;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const id = async (sql: string, params: unknown[]) => (await q<{ id: string }>(sql, params))[0]!.id;
const fixes = async () => (await dataQuality(NOW)).formatting.map((f) => [f.name, f.property, f.from, f.to]);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-data-quality-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  harbor = await id(
    "insert into public.clients (workspace_id, kind, name, status, email, phone, created_by, created_at) values ($1, 'organization', 'harbor & reed llp', 'lead', 'Office@HarborReed.example', '555.010.0142', $2, '2026-01-05') returning id",
    [SEED.firmId, dana],
  );
  quarry = await id("insert into public.clients (workspace_id, kind, name, status, created_by, created_at) values ($1, 'organization', 'Quarry Lane', 'client', $2, '2025-06-01') returning id", [
    SEED.firmId,
    dana,
  ]);
  fresh = await id("insert into public.clients (workspace_id, kind, name, status, created_by, created_at) values ($1, 'organization', 'Fresh Co', 'lead', $2, '2026-12-01') returning id", [
    SEED.firmId,
    dana,
  ]);
  jordan = await id("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, 'JORDAN', 'park', $2, $3) returning id", [SEED.firmId, harbor, dana]);
  await q("insert into public.people (workspace_id, first_name, last_name, client_id, client_roles, created_by) values ($1, 'Lena', 'Marsh', $2, '{primary_contact}', $3)", [
    SEED.firmId,
    harbor,
    dana,
  ]);
  await q("insert into public.people (workspace_id, first_name, last_name, created_by) values ($1, 'Noor', 'Haddad', $2)", [SEED.firmId, dana]);
  // Ridgeway's only matter is walled (Dana and Sam): Priya can't see it.
  await q("update public.clients set email = 'Legal@Ridgeway.example' where id = $1", [SEED.clients.ridgeway]);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  signedIn = dana;
});

describe("the data quality list", () => {
  it("lists each formatting fix with what it would write", async () => {
    expect(await fixes()).toEqual(
      expect.arrayContaining([
        ["harbor & reed llp", "name", "harbor & reed llp", "Harbor & Reed LLP"],
        ["harbor & reed llp", "email", "Office@HarborReed.example", "office@harborreed.example"],
        ["harbor & reed llp", "phone", "555.010.0142", "(555) 010-0142"],
        ["Ridgeway Holdings LLC", "email", "Legal@Ridgeway.example", "legal@ridgeway.example"],
        ["JORDAN park", "first_name", "JORDAN", "Jordan"],
        ["JORDAN park", "last_name", "park", "Park"],
      ]),
    );
    expect((await fixes()).filter(([name]) => name === "Fresh Co" || name === "Lena Marsh")).toEqual([]);
  });

  it("lists people at a client with no role, and no one else", async () => {
    const { roles } = await dataQuality(NOW);
    // The seeded firm has role-less people of its own (the agreements seed); this test's people are at Harbor or none.
    expect(roles.filter((r) => r.client.id === harbor).map((r) => [r.name, r.client.name])).toEqual([["JORDAN park", "harbor & reed llp"]]);
    expect(roles.some((r) => r.name === "Lena Marsh" || r.name === "Noor Haddad")).toBe(false);
  });

  it("lists leads quiet for 90 days and clients with no open matter quiet for a year, the longest quiet first", async () => {
    const { stale } = await dataQuality(NOW);
    expect(stale.map((s) => [s.name, s.reason])).toEqual([
      ["Quarry Lane", "quiet"],
      ["harbor & reed llp", "lead"],
    ]);
    expect(stale.some((s) => s.id === fresh)).toBe(false);
  });

  it("hides a dismissed suggestion until its value changes, and Undo brings it back", async () => {
    const issue = { object: "client" as const, id: harbor, issue: "format:email", value: "Office@HarborReed.example" };
    expect(await dismissIssue(issue)).toEqual({ ok: true });
    expect((await fixes()).some(([, property, from]) => property === "email" && from === "Office@HarborReed.example")).toBe(false);
    expect(await undoDismissIssue(issue)).toEqual({ ok: true });
    expect((await fixes()).some(([, property, from]) => property === "email" && from === "Office@HarborReed.example")).toBe(true);

    await dismissIssue(issue);
    await q("update public.clients set email = 'Desk@HarborReed.example' where id = $1", [harbor]);
    expect(await fixes()).toEqual(expect.arrayContaining([["harbor & reed llp", "email", "Desk@HarborReed.example", "desk@harborreed.example"]]));
  });

  it("hides a dismissed quiet client while it stays quiet", async () => {
    const row = (await dataQuality(NOW)).stale.find((s) => s.id === quarry)!;
    await dismissIssue({ object: "client", id: quarry, issue: "stale", value: row.since });
    expect((await dataQuality(NOW)).stale.some((s) => s.id === quarry)).toBe(false);
  });

  it("takes an accepted fix out of the list", async () => {
    expect(await saveProperty({ object: "person", id: jordan, property: "first_name", expected: "JORDAN", value: "Jordan" })).toMatchObject({ ok: true });
    expect((await fixes()).some(([, property]) => property === "first_name")).toBe(false);
  });

  it("lists nothing behind a wall to someone outside it, and won't let them dismiss it", async () => {
    signedIn = priya;
    expect((await fixes()).some(([name]) => name === "Ridgeway Holdings LLC")).toBe(false);
    expect(await dismissIssue({ object: "client", id: SEED.clients.ridgeway, issue: "format:email", value: "Legal@Ridgeway.example" })).toEqual({
      ok: false,
      message: "This record was deleted, or you can't open it.",
    });
  });
});
