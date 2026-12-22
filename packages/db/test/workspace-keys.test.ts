import { beforeAll, describe, expect, it } from "vitest";
import { SEED } from "../src";
import { createTestDb, seedTestFirm, type TestPg } from "./harness";

/**
 * Every public table's `workspace_id` is a foreign key to `workspaces`, read from the catalog so a table
 * added later is covered. Tables whose firm comes from a parent row (a matter) delete with the firm, like
 * their siblings.
 */
const MISSING_FIRM = "77a11ed0-0000-4000-8000-0000000f1a55";
let pg: TestPg;

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
}, 60_000);

describe("workspace foreign keys", () => {
  it("every workspace_id column in public references workspaces", async () => {
    const { rows } = await pg.query<{ table: string }>(`
      select c.relname as table
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attname = 'workspace_id' and not a.attisdropped
        and not exists (
          select 1 from pg_constraint k
          where k.conrelid = c.oid and k.contype = 'f' and k.conkey = array[a.attnum]
            and k.confrelid = 'public.workspaces'::regclass
        )
      order by 1`);
    expect(rows).toEqual([]);
  });

  it.each(["matter_facts", "matter_team"])("%s.workspace_id deletes with the firm", async (table) => {
    const { rows } = await pg.query<{ action: string }>(
      `select k.confdeltype as action from pg_constraint k
       join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
       where k.conrelid = $1::regclass and k.contype = 'f' and a.attname = 'workspace_id'`,
      [`public.${table}`],
    );
    expect(rows).toEqual([{ action: "c" }]);
  });

  it.each([
    [
      "matter_facts",
      // With its triggers off a fact gets no first version, so it names one here; that key is checked at commit, after the firm's.
      "insert into public.matter_facts (matter_id, workspace_id, kind, label, value, approved_by, current_version_id) values ($1, $2, 'other', 'Orphan', 'x', $3, gen_random_uuid())",
    ],
    ["matter_team", "insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $3)"],
  ])("an orphan %s row is refused", async (table, sql) => {
    // The table's own triggers copy the firm from the matter; turn them off so only the key can refuse.
    const code = await pg
      .transaction(async (tx) => {
        await tx.exec(`alter table public.${table} disable trigger user`);
        await tx.query(sql, [SEED.matters.ridgewayAcquisition, MISSING_FIRM, SEED.people.priya]);
        return "ok";
      })
      .catch((err: { code?: string }) => err.code);
    expect(code).toBe("23503");
  });
});
