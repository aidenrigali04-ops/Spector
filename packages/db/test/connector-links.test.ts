import { beforeAll, describe, expect, it } from "vitest";
import { PostgresConnectorLinks, serverQueryable, type Queryable } from "../src";
import { asAnon, asUser, createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/** Connector links and their runs (migration 20261228000100): server-only. */

const USER = "0000c0ec-0000-4000-8000-000000000001";
const hash = (c: string) => c.repeat(64);

let pg: TestPg;
let q: Queryable;
let links: PostgresConnectorLinks;

beforeAll(async () => {
  pg = await createTestDb();
  await createUser(pg, USER, "connector@example.com");
  q = serverQueryable(testSpectorDb(pg));
  links = new PostgresConnectorLinks(q);
}, 180_000);

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code,
  );

describe("PostgresConnectorLinks", () => {
  it("issues a link and finds it by its token hash only", async () => {
    const expiresAt = new Date("2027-01-03T10:00:00Z");
    const made = await links.issue({ tokenHash: hash("a"), kind: "demo", ownerId: null, expiresAt });
    expect(made).toMatchObject({ kind: "demo", ownerId: null, revokedAt: null, lastUsedAt: null });
    expect(made.expiresAt?.toISOString()).toBe(expiresAt.toISOString());
    const found = await links.byTokenHash(hash("a"));
    expect(found?.id).toBe(made.id);
    expect(await links.byTokenHash(hash("f"))).toBeNull();
  });

  it("refuses a second link with the same hash", async () => {
    await expect(links.issue({ tokenHash: hash("a"), kind: "demo", ownerId: null, expiresAt: null })).rejects.toMatchObject({ code: "23505" });
  });

  it("refuses a hash that is not 64 hex characters, so a raw link is never stored", async () => {
    await expect(links.issue({ tokenHash: "plain-token", kind: "demo", ownerId: null, expiresAt: null })).rejects.toMatchObject({ code: "23514" });
  });

  it("records the last use and a revoke", async () => {
    const made = await links.issue({ tokenHash: hash("b"), kind: "member", ownerId: USER, expiresAt: null });
    await links.touch(made.id, new Date("2026-12-28T09:00:00Z"));
    await links.revoke(made.id, new Date("2026-12-28T10:00:00Z"));
    const found = await links.byTokenHash(hash("b"));
    expect(found?.ownerId).toBe(USER);
    expect(found?.lastUsedAt?.toISOString()).toBe("2026-12-28T09:00:00.000Z");
    expect(found?.revokedAt?.toISOString()).toBe("2026-12-28T10:00:00.000Z");
  });

  it("a run belongs to the link that started it, and old runs can be listed and removed", async () => {
    const one = await links.issue({ tokenHash: hash("c"), kind: "demo", ownerId: null, expiresAt: null });
    const two = await links.issue({ tokenHash: hash("d"), kind: "demo", ownerId: null, expiresAt: null });
    await links.addRun(one.id, "wrun_old", new Date("2026-11-01T00:00:00Z"));
    await links.addRun(one.id, "wrun_new", new Date("2026-12-27T00:00:00Z"));
    expect(await links.ownsRun(one.id, "wrun_old")).toBe(true);
    expect(await links.ownsRun(two.id, "wrun_old")).toBe(false);
    expect(await links.ownsRun(one.id, "wrun_missing")).toBe(false);
    expect(await links.runsStartedBefore(new Date("2026-12-01T00:00:00Z"), 10)).toEqual([{ linkId: one.id, runId: "wrun_old" }]);
    await links.removeRun("wrun_old");
    expect(await links.ownsRun(one.id, "wrun_old")).toBe(false);
    expect(await links.ownsRun(one.id, "wrun_new")).toBe(true);
  });

  it("is closed to signed-in and anonymous roles", async () => {
    for (const table of ["connector_links", "connector_runs"]) {
      expect(await asUser(pg, USER, (tx) => code(tx.query(`select * from public.${table}`)))).toBe("42501");
      expect(await asAnon(pg, (tx) => code(tx.query(`select * from public.${table}`)))).toBe("42501");
    }
  });
});
