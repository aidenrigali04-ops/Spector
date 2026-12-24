import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A merge is live a few minutes before its migrations are, so for those minutes the site's code (S1 to S23) reads the
 * old database. The workspace has to keep working: its frame on every page, and a client's record.
 */

let db: SpectorDb | null = null;
const DANA = { userId: SEED.people.dana, firmId: SEED.firmId, firmName: SEED.firmName, role: "owner", name: "Dana Whitfield", email: "dana@example.com" };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/lib/member", () => ({ currentMember: async () => DANA, requireMember: async () => DANA }));

const { getViewerOrNull } = await import("./viewer");
const { inquiryForClient } = await import("./intake");

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const INQUIRY = "00000000-0000-4000-8000-0000000be401";
let dir: string;
const server = (sql: string, params: unknown[] = []) => db!.asServer((q) => q.query(sql, params));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-before-migrations-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
  await server("update public.workspaces set trial_started_at = now() where id = $1", [SEED.firmId]);
  await server(
    `insert into public.intake_inquiries (id, workspace_id, client_id, kind, name, summary, possible_conflict, matches_client, source)
     select $1, workspace_id, id, kind, name, 'A lease that ends in June.', false, false, 'profile' from public.clients where id = $2`,
    [INQUIRY, SEED.clients.bellhaven],
  );
}, 120_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("the workspace on either side of the site's migrations", () => {
  it("after them: the trial's days and where an inquiry came from", async () => {
    expect(await getViewerOrNull()).toMatchObject({ id: SEED.people.dana, firm: { id: SEED.firmId }, trialDaysLeft: 7 });
    expect(await inquiryForClient(SEED.clients.bellhaven)).toMatchObject({ id: INQUIRY, source: "profile" });
  });

  it("before them: the same screens, with no trial and every inquiry from the form", async () => {
    await server("alter table public.workspaces drop column trial_started_at cascade");
    await server("alter table public.intake_inquiries drop column source cascade");
    expect(await getViewerOrNull()).toMatchObject({ id: SEED.people.dana, firm: { id: SEED.firmId }, trialDaysLeft: null });
    expect(await inquiryForClient(SEED.clients.bellhaven)).toMatchObject({ id: INQUIRY, source: "form", summary: "A lease that ends in June." });
  });
});
