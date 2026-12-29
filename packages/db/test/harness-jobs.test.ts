import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, ON_REAL_POSTGRES, type TestPg } from "./harness";

/*
 * The migrations schedule jobs with pg_cron, which PGlite and a bare Postgres don't have. On the Supabase image they run
 * beside the tests, on a connection of their own, unless the harness switches them off.
 */
describe.skipIf(!ON_REAL_POSTGRES)("scheduled jobs on the Supabase image", () => {
  let db: TestPg;
  beforeAll(async () => {
    db = await createTestDb();
  });

  it("are all switched off while the tests run", async (ctx) => {
    const has = (await db.query<{ ok: boolean }>("select to_regclass('cron.job') is not null as ok")).rows[0]!.ok;
    if (!has) return ctx.skip();
    const jobs = (await db.query<{ jobname: string; active: boolean }>("select jobname, active from cron.job")).rows;
    expect(jobs.map((j) => j.jobname)).toContain("spector-messages-scheduled");
    expect(jobs.filter((j) => j.active)).toEqual([]);
  });
});
