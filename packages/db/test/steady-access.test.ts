import { beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src/index";
import { createTestDb, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * After an import Postgres still takes the firm's tables for nearly empty ones, until it counts them again. What it reads
 * for a client's access check and a conflict search doesn't depend on that (20261228001029). Counted in blocks and not in
 * seconds, so a slow machine changes nothing. Synthetic names.
 */
const { dana } = SEED.people;
const firm = SEED.firmId;
const MANY = 40;

let pg: TestPg;
let db: SpectorDb;
let client: string;
let matter: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;
type Ask = [sql: string, params: () => unknown[]];
/** The blocks a member's query reads, with what the functions in it read. Asked twice: the first also reads the catalog. */
const blocks = ([sql, params]: Ask) =>
  db.asMember(dana, async (q) => {
    let read = 0;
    for (let i = 0; i < 2; i++) {
      const { rows } = await q.query<{ "QUERY PLAN": { Plan: Record<string, number> }[] | string }>(`explain (analyze, buffers, format json) ${sql}`, params());
      const plan = rows[0]!["QUERY PLAN"];
      const top = (typeof plan === "string" ? (JSON.parse(plan) as { Plan: Record<string, number> }[]) : plan)[0]!.Plan;
      read = top["Shared Hit Blocks"]! + top["Shared Read Blocks"]!;
    }
    return read;
  });
const openOne: Ask = ["select private.can_read_client($1)", () => [client]];
const ASKED: Record<string, Ask> = {
  "whether a member can open one client": openOne,
  "a search for a name": ["select count(*) from public.conflict_search($1, $2)", () => ["Wallace Kittiwake", firm]],
  "what a matter's search found": ["select public.matter_conflict_review($1)", () => [matter]],
};

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  // Counted while there's next to nothing in them, and then the import.
  await pg.query("analyze");
  await pg.query("insert into public.clients (workspace_id, kind, name, status, created_by) select $1, 'organization', 'Kittiwake' || i, 'client', $2 from generate_series(1, $3::int) i", [firm, dana, MANY]);
  await pg.query("insert into public.matters (workspace_id, client_id, name, access, created_by) select $1, c.id, 'Matter ' || c.name, 'open', $2 from public.clients c where c.name like 'Kittiwake%'", [firm, dana]);
  await pg.query("insert into public.people (workspace_id, first_name, last_name, created_by) select $1, 'Lana', 'Wallace' || i, $2 from generate_series(1, $3::int) i", [firm, dana, MANY]);
  await pg.query(
    `insert into public.matter_parties (workspace_id, matter_id, role, person_id)
     select $1, m.id, 'adverse_party', p.id
     from (select id, row_number() over (order by id) as n from public.matters where name like 'Matter Kittiwake%') m
     join (select id, row_number() over (order by id) as n from public.people where last_name like 'Wallace%') p using (n)`, [firm]);
  client = await one("select id as v from public.clients where name = 'Kittiwake7'");
  matter = await one("select id as v from public.matters where client_id = $1", [client]);
  expect(await db.asMember(dana, async (q) => (await q.query<{ v: { checked: boolean } }>("select public.check_matter_conflicts($1) as v", [matter])).rows[0]?.v)).toMatchObject({ checked: true });
}, 180_000);

describe("on tables Postgres still takes for empty", () => {
  it("reads as much as once they're counted", async () => {
    const before: Record<string, number> = {};
    for (const [what, ask] of Object.entries(ASKED)) before[what] = await blocks(ask);
    await pg.query("analyze");
    for (const [what, ask] of Object.entries(ASKED)) {
      const counted = await blocks(ask);
      expect(before[what], `${what}: ${before[what]} blocks, ${counted} once counted`).toBeLessThan(counted * 3 + 50);
    }
  });

  it("asks about one client without reading the others' matters", async () => {
    expect(await blocks(openOne)).toBeLessThan(MANY / 2);
  });
});
