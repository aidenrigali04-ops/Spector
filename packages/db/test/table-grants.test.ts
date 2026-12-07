import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser } from "./harness";

/**
 * The signed-in and anonymous roles hold only the privileges the app uses (select, insert, update, delete;
 * row-level security decides the rows). Every public table and sequence is read from the catalog, so one
 * added later is covered without editing this test. On Postgres 17 and later MAINTAIN is checked too.
 * Sequences keep USAGE and SELECT (inserts draw ids) but not UPDATE (setval).
 */
const UNUSED: string[] = ["TRUNCATE", "REFERENCES", "TRIGGER"];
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

async function publicSequences(): Promise<string[]> {
  const { rows } = await pg.query<{ name: string }>(`
    select format('%I.%I', n.nspname, c.relname) as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S'
    order by 1`);
  return rows.map((r) => r.name);
}

async function sequenceUpdaters(seq: string): Promise<string[]> {
  const out: string[] = [];
  for (const role of ROLES) {
    const { rows } = await pg.query<{ ok: boolean }>("select has_sequence_privilege($1, $2, 'UPDATE') as ok", [role, seq]);
    if (rows[0]!.ok) out.push(`${role} UPDATE ${seq}`);
  }
  return out;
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
  const { rows } = await pg.query<{ v: number }>("select current_setting('server_version_num')::int as v");
  if (rows[0]!.v >= 170000) UNUSED.push("MAINTAIN");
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

  it("checks MAINTAIN when the server has it", async () => {
    const { rows } = await pg.query<{ v: number }>("select current_setting('server_version_num')::int as v");
    expect(UNUSED.includes("MAINTAIN")).toBe(rows[0]!.v >= 170000);
  });
});

describe("sequence privileges", () => {
  it("no signed-in or anonymous role may set any public sequence", async () => {
    const seqs = await publicSequences();
    expect(seqs.length).toBeGreaterThan(0);
    const found: string[] = [];
    for (const s of seqs) found.push(...(await sequenceUpdaters(s)));
    expect(found).toEqual([]);
  });

  it("a signed-in person's setval is refused on every public sequence", async () => {
    for (const s of await publicSequences()) {
      const code = await asUser(pg, USER, (tx) =>
        tx.query("select setval($1::regclass, 1000000)", [s]).then(
          () => "ok",
          (err: { code?: string }) => err.code,
        ),
      );
      expect(code, s).toBe("42501");
    }
  });

  it("a sequence created later starts without UPDATE", async () => {
    await pg.exec("create sequence public.zz_later_seq");
    try {
      expect(await sequenceUpdaters("public.zz_later_seq")).toEqual([]);
    } finally {
      await pg.exec("drop sequence public.zz_later_seq");
    }
  });
});
