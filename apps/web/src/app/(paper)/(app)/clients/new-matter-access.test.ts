import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Create matter follows the firm's choice of who sees a new matter (Settings → Firm, Phase 1 Slice 1): open to
 * the firm, or to its team only. Against a local Postgres on disk with the seeded firm, signed in as Dana.
 */

let db: SpectorDb | null = null;

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: SEED.people.dana, role: "owner", firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const { createMatter } = await import("./connect-actions");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;
const q = <T,>(sql: string, params: unknown[] = []) => db!.asServer((x) => x.query<T>(sql, params)).then((r) => r.rows);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-new-matter-access-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

async function created(number: string): Promise<string> {
  const r = await createMatter({ clientId: SEED.clients.bellhaven, name: `Matter ${number}`, number, practiceArea: null, leadId: SEED.people.dana });
  if (!r.ok) throw new Error(r.message);
  return (await q<{ access: string }>("select access::text as access from public.matters where id = $1", [r.id]))[0]!.access;
}

describe("Create matter and the firm's new-matter access", () => {
  it("opens a new matter to the firm when the firm says so", async () => {
    await q("update public.workspaces set new_matter_access = 'open' where id = $1", [SEED.firmId]);
    expect(await created("2026-9001")).toBe("open");
  });

  it("keeps a new matter to its team when the firm says so", async () => {
    await q("update public.workspaces set new_matter_access = 'team' where id = $1", [SEED.firmId]);
    expect(await created("2026-9002")).toBe("team");
  });
});

describe("the profile's practice areas in Create client and Create matter", () => {
  it("offers the profile's areas beside those already in use", async () => {
    await q("update public.workspaces set practice_areas = '{family,tax}' where id = $1", [SEED.firmId]);
    const { createClientOptions } = await import("@/server/crm/clients");
    const { createMatterOptions } = await import("@/server/crm/matters");
    const [client, matter] = await Promise.all([createClientOptions(), createMatterOptions()]);
    expect(client.practices).toEqual(expect.arrayContaining(["Family law", "Tax"]));
    expect(matter.practices).toEqual(expect.arrayContaining(["Family law", "Tax"]));
    expect(client.practices).toEqual([...client.practices].sort((a, b) => a.localeCompare(b)));
  });
});
