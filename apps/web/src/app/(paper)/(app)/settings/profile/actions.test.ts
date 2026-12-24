import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { EMPTY_MEMBER_PROFILE, type MemberProfile } from "@spector/core";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

/**
 * Publishing a page with what the states' advertising rules say about it (S7), against a local Postgres on disk with
 * the seeded firm. The action reads the saved page itself, so a browser that skips the screen gets the same answer.
 */

let db: SpectorDb | null = null;
let viewer: string = SEED.people.sam;

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  ROLE_LABELS: {},
  administers: (role: string) => role === "owner" || role === "admin",
  getViewer: async () => ({ id: viewer, name: "Sam Reyes", title: "Attorney", email: "sam@example.com", role: "attorney", firm: { id: SEED.firmId, name: "Marrow & Lisle LLP" } }),
}));

const { publishOwnProfile, saveOwnProfile } = await import("./actions");
const { ownCopies, ownCopy, ownProfile } = await import("@/server/member-profiles");

const MIGRATIONS = fileURLToPath(new URL("../../../../../../../../supabase/migrations/", import.meta.url));
let dir: string;

const copies = async () =>
  (await db!.asServer((q) => q.query<{ status: string; kept: unknown[] }>("select status, kept from public.member_profile_versions where user_id = $1 order by submitted_at", [viewer]))).rows;
const save = async (p: Partial<MemberProfile>) => {
  const saved = await saveOwnProfile({ ...EMPTY_MEMBER_PROFILE, practicingLawyer: true, visibility: "public", ...p });
  expect(saved).toMatchObject({ ok: true });
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-ad-rules-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 60_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

it("won't publish “certified” until the page names who did it, whatever the browser says it has read", async () => {
  await save({ headline: "Board certified in civil trials" });
  expect(await publishOwnProfile({ looked: true })).toEqual({ ok: false, message: "Your page says you're certified. Add who certified you to your profile first." });
  expect(await copies()).toEqual([]);
  await save({ headline: "Board certified in civil trials", certifications: [{ field: "Civil trial law", by: "National Board of Trial Advocacy", year: 2019, approved: "aba" }] });
  expect(await publishOwnProfile()).toEqual({ ok: true, status: "published" });
});

it("asks for the rest to be read first, and keeps what was read with the copy", async () => {
  await save({ headline: "The best trial lawyer in New York" });
  expect(await ownProfile()).toMatchObject({ upToDate: false });
  for (const said of [undefined, {}, { looked: false }, { looked: "yes" as never }]) expect((await publishOwnProfile(said)).ok, JSON.stringify(said)).toBe(false);
  expect(await copies()).toHaveLength(1);

  expect(await publishOwnProfile({ looked: true })).toEqual({ ok: true, status: "published" });
  const kept = [{ id: "comparison", field: "headline", words: "best trial lawyer" }];
  expect((await copies()).map((c) => [c.status, c.kept])).toEqual([["replaced", []], ["published", kept]]);
  // Nothing is left to publish, and the note was answered.
  expect(await ownProfile()).toMatchObject({ upToDate: true, copies: 2, live: { kept } });
});

it("keeps every version that was up, for its own lawyer only", async () => {
  const { copies: past } = await ownCopies();
  expect(past.map((c) => c.until === null)).toEqual([true, false]);
  expect((await ownCopy(past[1]!.id))?.copy.content).toMatchObject({ headline: "Board certified in civil trials" });
  viewer = SEED.people.dana;
  expect((await ownCopies()).copies).toEqual([]);
  expect(await ownCopy(past[0]!.id)).toBeNull();
});
