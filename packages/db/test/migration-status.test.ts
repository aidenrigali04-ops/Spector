import { readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { pendingMigrations, SEED, type SpectorDb } from "../src";
import { createTestDb, MIGRATIONS_DIR, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * /api/health compares the migrations a build was made with against the database's history (2026-12-21: two merged
 * migrations never reached the hosted database, and chat and firm settings broke with nothing saying why).
 */
const VERSIONS = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .map((f) => f.slice(0, f.indexOf("_")));

let pg: TestPg;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
}, 60_000);

describe("pendingMigrations", () => {
  it("finds nothing pending on a database with every migration applied", async () => {
    expect(await db.asServer((q) => pendingMigrations(q, VERSIONS))).toEqual([]);
  });

  it("names each version the database lacks, oldest first, once", async () => {
    const later = ["29991231000002", "29991231000001", "29991231000001"];
    expect(await db.asServer((q) => pendingMigrations(q, [...later, ...VERSIONS]))).toEqual(["29991231000001", "29991231000002"]);
  });

  it("is null on a database that keeps no migration history", async () => {
    const bare = await PGlite.create();
    try {
      expect(await pendingMigrations({ query: (sql, params) => bare.query(sql, params) }, VERSIONS)).toBeNull();
    } finally {
      await bare.close();
    }
  }, 60_000);

  it("can't be read by a member", async () => {
    await expect(db.asMember(SEED.people.dana, (q) => pendingMigrations(q, VERSIONS))).rejects.toThrow(/permission denied/);
  });
});
