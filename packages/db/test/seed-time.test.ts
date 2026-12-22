import { beforeAll, describe, expect, it } from "vitest";
import { SEED, SEED_TIME, seedLocalTime, type SpectorDb } from "../src";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/*
 * The local firm's rates and unbilled work (seed-time.ts), made through the real functions: each person's default
 * rate, Sam's Ridgeway rate, and a week or two of time and expenses waiting to be billed.
 */
const { dana, sam, priya } = SEED.people;
const firmId = SEED.firmId;

let pg: TestPg;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
});

describe("the local firm's time", () => {
  it("has a default rate for each timekeeper and Sam's rate on Ridgeway", async () => {
    const r = await pg.query<{ tk: string; scope: string; cents: number }>(
      "select timekeeper_id::text as tk, case when matter_id is null then 'default' else 'matter' end as scope, rate_cents::int as cents from public.billing_rates where workspace_id = $1 order by 1, 2",
      [firmId],
    );
    expect(r.rows).toHaveLength(4);
    expect(r.rows.find((x) => x.tk === sam && x.scope === "matter")?.cents).toBe(52500);
  });

  it("has unbilled work on each matter, priced at the rate in force", async () => {
    const r = await pg.query<{ matter: string; kind: string; n: number }>(
      "select matter_id::text as matter, kind, count(*)::int as n from public.work_items where workspace_id = $1 and state = 'unbilled' group by 1, 2",
      [firmId],
    );
    const count = (matter: string, kind: string) => r.rows.find((x) => x.matter === matter && x.kind === kind)?.n ?? 0;
    const time = SEED_TIME.entries;
    expect(count(SEED.matters.contractDispute, "time")).toBe(time.filter((e) => e.matter === SEED.matters.contractDispute).length);
    expect(count(SEED.matters.leaseRenewal, "time")).toBeGreaterThan(0);
    expect(count(SEED.matters.ridgewayAcquisition, "time")).toBeGreaterThan(0);
    expect(count(SEED.matters.contractDispute, "expense")).toBeGreaterThan(0);
    const ridgeway = await pg.query<{ rate: number }>(
      "select distinct rate_cents::int as rate from public.time_entries where matter_id = $1 and timekeeper_id = $2",
      [SEED.matters.ridgewayAcquisition, sam],
    );
    expect(ridgeway.rows).toEqual([{ rate: 52500 }]);
  });

  it("each person sees their own; Priya sees no one else's", async () => {
    const seen = (who: string) => db.asMember(who, (q) => q.query<{ tk: string }>("select distinct timekeeper_id::text as tk from public.time_entries"));
    expect((await seen(priya)).rows).toEqual([{ tk: priya }]);
    expect((await seen(dana)).rows.length).toBe(3);
  });

  it("seeding again changes nothing", async () => {
    const before = await pg.query<{ n: number }>("select (select count(*) from public.time_entries) + (select count(*) from public.expenses) + (select count(*) from public.billing_rates) as n");
    await seedLocalTime(db);
    const after = await pg.query<{ n: number }>("select (select count(*) from public.time_entries) + (select count(*) from public.expenses) + (select count(*) from public.billing_rates) as n");
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
  });
});
