import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FirmProfile } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Settings, Firm, as its read and save run: against a local Postgres on disk with the seeded firm
 * (Marrow & Lisle LLP), signed in as Dana, its owner, unless a test signs in as someone else.
 */

let db: SpectorDb | null = null;
let viewer: { id: string; role: string } = { id: SEED.people.dana, role: "owner" };
const refreshed = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => refreshed() }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: viewer.id, role: viewer.role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const { saveFirmProfile } = await import("./actions");
const { firmProfile } = await import("@/server/firm-profile");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const profileLines = () =>
  q<{ action: string; actor_label: string; summary: string }>(
    "select action, actor_label, summary from public.audit_events where workspace_id = $1 and action in ('firm.profile_changed', 'firm.new_matter_access_changed', 'firm.renamed', 'firm.timezone_changed') order by at, id",
    [SEED.firmId],
  );

const SEEDED: FirmProfile = {
  name: "Marrow & Lisle LLP",
  timezone: "America/New_York",
  size: "11_50",
  states: ["NJ", "NY"],
  practiceAreas: ["business", "employment", "estate_planning", "litigation"],
  feeModels: ["hourly", "flat", "contingency"],
  newMatterAccess: "team",
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-firm-profile-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  viewer = { id: SEED.people.dana, role: "owner" };
  refreshed.mockClear();
  await q(
    `update public.workspaces set name = $2, timezone = $3, size = $4, states = $5, practice_areas = $6, fee_models = $7,
       new_matter_access = $8 where id = $1`,
    [SEED.firmId, SEEDED.name, SEEDED.timezone, SEEDED.size, SEEDED.states, SEEDED.practiceAreas, SEEDED.feeModels, SEEDED.newMatterAccess],
  );
});

describe("reading the firm profile", () => {
  it("reads the seeded firm's profile, editable by its owner", async () => {
    expect(await firmProfile()).toEqual({ profile: SEEDED, canEdit: true });
  });

  it("is read-only to an attorney", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    expect(await firmProfile()).toEqual({ profile: SEEDED, canEdit: false });
  });
});

describe("saving the firm profile", () => {
  it("the owner saves every field, and the page refreshes", async () => {
    const next: FirmProfile = {
      name: "Marrow, Lisle & Park LLP",
      timezone: "America/Chicago",
      size: "51_200",
      states: ["IL", "NY"],
      practiceAreas: ["litigation", "tax"],
      feeModels: ["flat"],
      newMatterAccess: "open",
    };
    expect(await saveFirmProfile({ profile: next, seen: SEEDED })).toEqual({ ok: true, profile: next });
    expect((await firmProfile()).profile).toEqual(next);
    expect(refreshed).toHaveBeenCalledTimes(1);
    expect((await profileLines()).slice(-4).map((l) => l.action)).toEqual([
      "firm.renamed",
      "firm.timezone_changed",
      "firm.profile_changed",
      "firm.new_matter_access_changed",
    ]);
  });

  it("an attorney is told who can change it, and nothing changes", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    const before = await profileLines();
    expect(await saveFirmProfile({ profile: { ...SEEDED, practiceAreas: ["tax"] }, seen: SEEDED })).toEqual({
      ok: false,
      reason: "forbidden",
      message: "Only owners and admins can change the firm's profile.",
    });
    expect((await firmProfile()).profile).toEqual(SEEDED);
    expect(await profileLines()).toEqual(before);
    expect(refreshed).not.toHaveBeenCalled();
  });

  it("names each field that needs a change, and writes nothing", async () => {
    const before = await profileLines();
    const r = await saveFirmProfile({ profile: { ...SEEDED, name: " ", timezone: "Mars/Olympus" }, seen: SEEDED });
    expect(r).toEqual({
      ok: false,
      reason: "invalid",
      message: "Check the fields marked below.",
      errors: { name: "Add the firm's name", timezone: "Choose a time zone from the list" },
    });
    expect(await profileLines()).toEqual(before);
  });

  it("a save that changes nothing writes nothing", async () => {
    const before = await profileLines();
    expect(await saveFirmProfile({ profile: SEEDED, seen: SEEDED })).toEqual({ ok: true, profile: SEEDED });
    expect(await profileLines()).toEqual(before);
  });

  it("two admins change different fields from the same page, and both changes stay", async () => {
    await q("update public.workspace_members set role = 'admin' where workspace_id = $1 and user_id = $2", [SEED.firmId, SEED.people.sam]);
    try {
      expect(await saveFirmProfile({ profile: { ...SEEDED, practiceAreas: ["tax"] }, seen: SEEDED })).toMatchObject({ ok: true });
      viewer = { id: SEED.people.sam, role: "admin" };
      // Sam opened the page before Dana saved; he changes only the fee models.
      const r = await saveFirmProfile({ profile: { ...SEEDED, feeModels: ["contingency"] }, seen: SEEDED });
      expect(r).toEqual({ ok: true, profile: { ...SEEDED, practiceAreas: ["tax"], feeModels: ["contingency"] } });
    } finally {
      await q("update public.workspace_members set role = 'attorney' where workspace_id = $1 and user_id = $2", [SEED.firmId, SEED.people.sam]);
    }
  });

  it("without what the page showed, saves every field", async () => {
    await q("update public.workspaces set fee_models = '{retainer}' where id = $1", [SEED.firmId]);
    expect(await saveFirmProfile({ profile: SEEDED, seen: null })).toEqual({ ok: true, profile: SEEDED });
  });
});
