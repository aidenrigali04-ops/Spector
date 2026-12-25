import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { afterEach, describe, expect, it } from "vitest";
import { applyMigrations, openLocalDb, SEED, seedLocalFirm, type SpectorDb } from "../src";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const ALL_MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();

const dirs: string[] = [];
const open: SpectorDb[] = [];

function tempDataDir(): string {
  const root = mkdtempSync(join(tmpdir(), "spector-db-"));
  dirs.push(root);
  return join(root, "db");
}

afterEach(async () => {
  for (const db of open.splice(0)) await db.close().catch(() => undefined);
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("openLocalDb", () => {
  it("applies every migration, seeds the firm and keeps rows across a reopen", async () => {
    const dataDir = tempDataDir();
    const first = await openLocalDb(dataDir, MIGRATIONS_DIR);
    open.push(first);
    expect(first.applied).toEqual(ALL_MIGRATIONS);
    await seedLocalFirm(first);

    const people = await first.asServer((q) =>
      q.query<{ email: string }>(
        "select u.email from public.workspace_members m join auth.users u on u.id = m.user_id where m.workspace_id = $1 order by u.email",
        [SEED.firmId],
      ),
    );
    expect(people.rows.map((r) => r.email)).toEqual(["dana@example.com", "priya@example.com", "sam@example.com"]);

    await first.asMember(SEED.people.priya, (q) =>
      q.query("insert into public.audit_events (workspace_id, actor_id, action) values ($1, $2, 'signed_in')", [
        SEED.firmId,
        SEED.people.priya,
      ]),
    );
    await first.close();
    open.pop();
    expect(existsSync(`${dataDir}.lock`)).toBe(false);

    const second = await openLocalDb(dataDir, MIGRATIONS_DIR);
    open.push(second);
    expect(second.applied).toEqual([]);
    await seedLocalFirm(second);
    const kept = await second.asServer((q) =>
      q.query<{ n: number }>("select count(*)::int as n from public.audit_events where action = 'signed_in'"),
    );
    expect(kept.rows[0]!.n).toBe(1);
    const firms = await second.asServer((q) =>
      q.query<{ n: number }>("select count(*)::int as n from public.workspaces where kind = 'org'"),
    );
    // The firm, and the directory's seven people with a workspace each (seed-directory.ts).
    expect(firms.rows[0]!.n).toBe(11);
  }, 60_000);

  it("refuses a data folder another live process holds", async () => {
    const dataDir = tempDataDir();
    writeFileSync(`${dataDir}.lock`, String(process.ppid));
    await expect(openLocalDb(dataDir, MIGRATIONS_DIR)).rejects.toThrow(
      `Another Spector server is using the local database (pid ${process.ppid}). Stop it first.`,
    );
  });

  it("replaces a stale lock left by a process that has gone", async () => {
    const dataDir = tempDataDir();
    writeFileSync(`${dataDir}.lock`, "2147483646");
    const db = await openLocalDb(dataDir, MIGRATIONS_DIR);
    open.push(db);
    expect(db.applied.length).toBe(ALL_MIGRATIONS.length);
  }, 60_000);

  it("two openers racing for the same data folder: exactly one gets in", async () => {
    const dataDir = tempDataDir();
    const results = await Promise.allSettled([openLocalDb(dataDir, MIGRATIONS_DIR), openLocalDb(dataDir, MIGRATIONS_DIR)]);
    for (const r of results) if (r.status === "fulfilled") open.push(r.value);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((refused.reason as Error).message).toBe(
      `Another Spector server is using the local database (pid ${process.pid}). Stop it first.`,
    );
  }, 60_000);

  it("asMember runs with row-level security and commits", async () => {
    const dataDir = tempDataDir();
    const db = await openLocalDb(dataDir, MIGRATIONS_DIR);
    open.push(db);
    await seedLocalFirm(db);
    const who = await db.asMember(SEED.people.sam, (q) =>
      q.query<{ uid: string; role: string }>("select auth.uid()::text as uid, current_user as role"),
    );
    expect(who.rows[0]).toEqual({ uid: SEED.people.sam, role: "authenticated" });
    const after = await db.asServer((q) => q.query<{ role: string }>("select current_user as role"));
    expect(after.rows[0]!.role).not.toBe("authenticated");
  }, 60_000);
});

describe("applyMigrations", () => {
  it("runs the Supabase shim once and records each migration", async () => {
    const pg = await PGlite.create({ extensions: { vector } });
    try {
      expect(await applyMigrations(pg, MIGRATIONS_DIR)).toEqual(ALL_MIGRATIONS);
      // A second pass would fail on `create role anon` if the shim ran again.
      expect(await applyMigrations(pg, MIGRATIONS_DIR)).toEqual([]);
      const recorded = await pg.query<{ name: string }>("select name from spector_local.migrations order by name");
      expect(recorded.rows.map((r) => r.name)).toEqual(ALL_MIGRATIONS);
    } finally {
      await pg.close();
    }
  }, 60_000);

  it("takes a migration renamed after it merged as applied when the database has its old name", async () => {
    const pg = await PGlite.create({ extensions: { vector } });
    try {
      await applyMigrations(pg, MIGRATIONS_DIR);
      // A database made before the rename recorded the old names; re-running these files would fail on `create table`.
      await pg.query(
        `update spector_local.migrations set name = case name
           when '20261224001100_merge_records.sql' then '20261223002400_merge_records.sql'
           when '20261224001200_data_quality.sql' then '20261223002500_data_quality.sql' end
         where name in ('20261224001100_merge_records.sql', '20261224001200_data_quality.sql')`,
      );
      expect(await applyMigrations(pg, MIGRATIONS_DIR)).toEqual([]);
      const recorded = await pg.query<{ name: string }>("select name from spector_local.migrations order by name");
      expect(recorded.rows.map((r) => r.name)).toEqual(
        [...ALL_MIGRATIONS, "20261223002400_merge_records.sql", "20261223002500_data_quality.sql"].sort(),
      );
    } finally {
      await pg.close();
    }
  }, 60_000);
});
