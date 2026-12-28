import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type ConnectorLink, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { matterContext, matterText } from "./matter-context";

/** A member's link reading their firm, against a local Postgres on disk with the seeded firm. */
let db: SpectorDb | null = null;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ firmDbFromEnv: async () => db }));

const { matterContextDepsFromEnv, memberMatterSource } = await import("./matter-sources");

const MIGRATIONS = fileURLToPath(new URL("../../../../../supabase/migrations/", import.meta.url));
const { dana, priya } = SEED.people;
const as = (userId: string) => ({ userId, firmId: SEED.firmId });
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-matter-context-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("a member's matters through their link", () => {
  it("lists the member's matters and reads one in full, as words an assistant can use", async () => {
    const source = memberMatterSource({}, as(dana));
    const all = await source.list();
    const dispute = all.find((m) => m.id === SEED.matters.contractDispute)!;
    expect(dispute).toBeDefined();

    const link = { id: "l1", kind: "member", ownerId: dana, firmId: SEED.firmId } as ConnectorLink;
    const answer = await matterContext(matterContextDepsFromEnv({}), link, dispute.number ?? dispute.name, "What was agreed about payment?");
    expect(answer.kind).toBe("context");
    if (answer.kind !== "context") return;
    expect(answer.context.sample).toBe(false);
    expect(answer.context.matter).toMatchObject({ id: dispute.id, name: dispute.name, clientName: dispute.clientName });
    // Nothing failed to read: the only gaps are the ones this tool always names.
    expect(answer.context.gaps.filter((g) => g.includes("could not be"))).toEqual([]);
    expect(matterText(answer)).toContain(`Matter: ${dispute.name}`);
  });

  it("a matter walled against the member is not listed and reads as not there", async () => {
    const walled = SEED.matters.ridgewayAcquisition;
    expect((await memberMatterSource({}, as(dana)).list()).some((m) => m.id === walled)).toBe(true);
    const source = memberMatterSource({}, as(priya));
    expect((await source.list()).some((m) => m.id === walled)).toBe(false);
    expect(await source.read(walled, null)).toBeNull();
  });

  it("someone outside the firm gets no matters", async () => {
    expect(await memberMatterSource({}, { userId: dana, firmId: "5eed0000-0000-4000-8000-0000000f1272" }).list()).toEqual([]);
  });
});
