import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The firm's guided setup as /setup and Home read it, and its two actions, against a local Postgres on disk with
 * the seeded firm (Marrow & Lisle LLP), signed in as Dana, its owner, unless a test signs in as someone else.
 */

let db: SpectorDb | null = null;
let viewer: { id: string; role: string; firm?: { id: string; name: string } } = { id: SEED.people.dana, role: "owner" };

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/server", async (importActual) => ({ ...(await importActual<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({
    id: viewer.id,
    role: viewer.role,
    roleLabel: viewer.role,
    firm: { ...(viewer.firm ?? { id: SEED.firmId, name: "Marrow & Lisle LLP" }), timezone: "America/New_York" },
  }),
}));
vi.mock("@/lib/member", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/member")>()),
  currentMember: async () => (viewer.id ? { userId: viewer.id, firmId: SEED.firmId, role: viewer.role } : null),
}));

const NEW_OWNER = "00000000-0000-4000-8000-0000000005f1";
const NEW_FIRM = "00000000-0000-4000-8000-0000000005f2";

const { firmSetup, firmSetupOrNull } = await import("@/server/firm-setup");
const { setChecklistHidden, startSetup } = await import("./actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;

const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);
const startedAt = async (ws: string) =>
  (await q<{ at: string | null }>("select setup_started_at::text as at from public.workspaces where id = $1", [ws]))[0]!.at;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-firm-setup-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await q("insert into auth.users (id, email) values ($1, 'nadia.voss@vossandco.example')", [NEW_OWNER]);
  await q("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Voss & Co', $2)", [NEW_FIRM, NEW_OWNER]);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("reading the firm's setup", () => {
  it("gives Dana the seeded firm's progress: everything but the brand", async () => {
    viewer = { id: SEED.people.dana, role: "owner" };
    const setup = await firmSetup();
    expect(setup).toMatchObject({ isFirm: true, canSetUp: true, isOwner: true, firmName: "Marrow & Lisle LLP", started: true, hidden: false });
    expect(setup.progress.steps.map((s) => [s.id, s.done])).toEqual([
      ["profile", true],
      ["brand", false],
      ["data", true],
      ["team", true],
    ]);
    expect(setup.progress.next).toBe("brand");
  });

  it("tells Sam, an attorney, that they can't set it up", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    expect(await firmSetup()).toMatchObject({ isFirm: true, canSetUp: false, isOwner: false });
  });

  it("gives a new firm's owner nothing done and setup not yet opened", async () => {
    viewer = { id: NEW_OWNER, role: "owner", firm: { id: NEW_FIRM, name: "Voss & Co" } };
    const setup = await firmSetup();
    expect(setup).toMatchObject({ isFirm: true, canSetUp: true, started: false });
    expect(setup.progress.doneCount).toBe(0);
  });

  it("gives null, not an error, when setup can't be read (a deploy before its migration)", async () => {
    viewer = { id: SEED.people.dana, role: "owner" };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await q("alter function public.firm_setup(uuid) rename to firm_setup_away");
    try {
      expect(await firmSetupOrNull("Settings → Firm")).toBeNull();
      expect(error).toHaveBeenCalled();
    } finally {
      await q("alter function public.firm_setup_away(uuid) rename to firm_setup");
      error.mockRestore();
    }
    expect(await firmSetupOrNull("Settings → Firm")).toMatchObject({ canSetUp: true });
  });
});

describe("startSetup", () => {
  it("records the first opening, once", async () => {
    viewer = { id: NEW_OWNER, role: "owner", firm: { id: NEW_FIRM, name: "Voss & Co" } };
    expect(await startSetup()).toEqual({ ok: true });
    const first = await startedAt(NEW_FIRM);
    expect(first).not.toBeNull();
    expect(await startSetup()).toEqual({ ok: true });
    expect(await startedAt(NEW_FIRM)).toBe(first);
  });

  it("refuses an attorney", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    expect(await startSetup()).toEqual({ ok: false, message: "Only owners and admins set up the firm." });
  });
});

describe("setChecklistHidden", () => {
  it("hides the checklist for the firm, and shows it again", async () => {
    viewer = { id: SEED.people.dana, role: "owner" };
    expect(await setChecklistHidden(true)).toEqual({ ok: true });
    expect((await firmSetup()).hidden).toBe(true);
    expect(await setChecklistHidden(false)).toEqual({ ok: true });
    expect((await firmSetup()).hidden).toBe(false);
  });

  it("refuses an attorney and changes nothing", async () => {
    viewer = { id: SEED.people.sam, role: "attorney" };
    expect(await setChecklistHidden(true)).toEqual({ ok: false, message: "Only owners and admins set up the firm." });
    viewer = { id: SEED.people.dana, role: "owner" };
    expect((await firmSetup()).hidden).toBe(false);
  });
});
