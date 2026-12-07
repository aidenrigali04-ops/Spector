import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser } from "./harness";

/**
 * The signed-in and anonymous roles hold only the privileges the app uses (select, insert, update, delete;
 * row-level security decides the rows). Every public table is read from the catalog, so a table added later
 * is covered without editing this test.
 */
const UNUSED = ["TRUNCATE", "REFERENCES", "TRIGGER"] as const;
const ROLES = ["authenticated", "anon"] as const;
const USER = "0000aa11-0000-4000-8000-000000000001";

let pg: PGlite;

async function publicTables(): Promise<string[]> {
  const { rows } = await pg.query<{ name: string }>(`
    select format('%I.%I', n.nspname, c.relname) as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
    order by 1`);
  return rows.map((r) => r.name);
}

async function held(table: string): Promise<string[]> {
  const out: string[] = [];
  for (const role of ROLES) {
    for (const priv of UNUSED) {
      const { rows } = await pg.query<{ ok: boolean }>("select has_table_privilege($1, $2, $3) as ok", [role, table, priv]);
      if (rows[0]!.ok) out.push(`${role} ${priv} ${table}`);
    }
  }
  return out;
}

beforeAll(async () => {
  pg = await createTestDb();
  await createUser(pg, USER, "grants@example.com");
}, 60_000);

describe("table privileges", () => {
  it("no signed-in or anonymous role may truncate, reference or trigger on any public table", async () => {
    const tables = await publicTables();
    expect(tables.length).toBeGreaterThan(10);
    const found: string[] = [];
    for (const t of tables) found.push(...(await held(t)));
    expect(found).toEqual([]);
  });

  it("a signed-in person's truncate is refused on every public table", async () => {
    for (const t of await publicTables()) {
      const code = await asUser(pg, USER, (tx) =>
        tx.exec(`truncate ${t} cascade`).then(
          () => "ok",
          (err: { code?: string }) => err.code,
        ),
      );
      expect(code, t).toBe("42501");
    }
  });

  it("a table created later starts without those privileges", async () => {
    await pg.exec("create table public.zz_later_table (id int primary key)");
    try {
      expect(await held("public.zz_later_table")).toEqual([]);
    } finally {
      await pg.exec("drop table public.zz_later_table");
    }
  });
});
