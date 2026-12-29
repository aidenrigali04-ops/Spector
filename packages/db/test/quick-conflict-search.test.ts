import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEED, type SpectorDb } from "../src/index";
import { createTestDb, createUser, MIGRATIONS_DIR, seedTestFirm, testSpectorDb, type TestPg } from "./harness";

/**
 * A conflict search compares the names before it asks who may open the records (20261228001572). It finds what the search
 * before it found: both are asked the same names of the same firm, by readers who can open different parts of it. And it
 * reads as much as what it finds, not as much as the firm has. Synthetic names.
 */
const { dana, sam, priya } = SEED.people;
const firm = SEED.firmId;
/** Another firm, and somebody of it. */
const [elsewhere, stranger] = ["7d1f0c52-0000-4000-8000-000000000001", "7d1f0c52-0000-4000-8000-000000000002"];

let pg: TestPg;
let db: SpectorDb;
type Hit = { kind: string; record_id: string; name: string; matter_number: string | null; deleted: boolean; removed: boolean; alias: string | null };
const one = async <T>(sql: string, params: unknown[] = []) => (await pg.query<{ v: T }>(sql, params)).rows[0]?.v as T;

/** The search as it was, from its own migration. */
const BEFORE = (() => {
  const sql = readFileSync(join(MIGRATIONS_DIR, "20261228001038_steady_access_checks.sql"), "utf8");
  const from = sql.indexOf("create or replace function public.conflict_search(");
  const to = sql.indexOf("\n$$;", from);
  if (from < 0 || to < from) throw new Error("The search before this one wasn't found in its migration");
  return `${sql.slice(from, to).replace("public.conflict_search(", "public.conflict_search_before(")}\n$$;\ngrant execute on function public.conflict_search_before(text, uuid) to authenticated;`;
})();

/** The same picks every run. */
let seed = 7;
const upTo = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
const pick = <T>(of: readonly T[]) => of[upTo(of.length)]!;
const WORDS = ["Harbor", "Quill", "Marsh", "Ortega", "Vance", "Lindqvist", "Ámbar", "O'Neil", "100%", "Blue_Fin", "Harborview", "Back\\Bay"];
const FILLER = ["LLC", "Group", "The", "Holdings", ""];
const ROLES = ["adverse_party", "witness", "opposing_counsel", "related_party"];

beforeAll(async () => {
  pg = await createTestDb();
  await seedTestFirm(pg);
  db = testSpectorDb(pg);
  await pg.exec(BEFORE);
  await createUser(pg, stranger, "stranger@example.com");
  await pg.query("insert into public.workspaces (id, kind, name, created_by) values ($1, 'org', 'Another firm', $2)", [elsewhere, stranger]);
  await pg.query("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Harbor Elsewhere', 'client', $2)", [elsewhere, stranger]);

  const clients: string[] = [];
  const people: string[] = [];
  const matters: string[] = [];
  for (let i = 0; i < 60; i++) {
    const name = [pick(FILLER), pick(WORDS), pick(WORDS), `${100 + i}`, pick(FILLER)].filter(Boolean).join(" ");
    clients.push(await one("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', $2, $3, $4) returning id as v", [firm, name, pick(["lead", "client", "former"]), dana]));
    people.push(
      await one("insert into public.people (workspace_id, first_name, last_name, client_id, created_by) values ($1, $2, $3, $4, $5) returning id as v", [firm, pick(WORDS), pick([...WORDS, null]), upTo(3) ? null : pick(clients), dana]),
    );
  }
  for (let i = 0; i < 40; i++) {
    const m = await one<string>("insert into public.matters (workspace_id, client_id, name, access, created_by) values ($1, $2, $3, $4, $5) returning id as v", [firm, pick(clients), `Matter ${i}`, pick(["open", "team", "walled"]), dana]);
    matters.push(m);
    for (const who of [sam, priya]) if (!upTo(3)) await pg.query("insert into public.matter_team (matter_id, workspace_id, user_id, role, added_by) values ($1, $2, $3, 'member', $4) on conflict do nothing", [m, firm, who, dana]);
  }
  // Somebody can be on a matter twice, in two roles, and a client can be a party to somebody else's.
  for (let i = 0; i < 120; i++) {
    const kind = upTo(3);
    await pg.query("insert into public.matter_parties (workspace_id, matter_id, role, person_id, client_id, organization) values ($1, $2, $3::public.party_role, $4, $5, $6) on conflict do nothing", [
      firm, pick(matters), pick(ROLES), kind === 0 ? pick(people) : null, kind === 1 ? pick(clients) : null, kind === 2 ? `${pick(WORDS)} ${pick(WORDS)} ${pick(FILLER)}`.trim() : null,
    ]);
  }
  const organizations = (await pg.query<{ id: string }>("select id from public.matter_parties where workspace_id = $1 and organization is not null order by organization, id", [firm])).rows;
  for (let i = 0; i < 90; i++) {
    const kind = upTo(3);
    await pg.query("insert into public.name_aliases (workspace_id, person_id, client_id, party_id, alias, created_by) values ($1, $2, $3, $4, $5, $6) on conflict do nothing", [
      firm, kind === 0 ? pick(people) : null, kind === 1 ? pick(clients) : null, kind === 2 ? pick(organizations).id : null, `${pick(WORDS)} ${pick(WORDS)}`, dana,
    ]);
  }
  await pg.query("update public.matter_parties set removed_at = now() where workspace_id = $1 and right(id::text, 1) in ('0', '1', '2')", [firm]);
  // Somebody on a matter, and a client with one, can't be deleted: those stay.
  const remove = async (table: string, id: string) => {
    try {
      await pg.query(`update public.${table} set deleted_at = now() where id = $1`, [id]);
    } catch (err) {
      if (!/is_party|has_matters/.test((err as Error).message)) throw err;
    }
  };
  for (const id of matters) if (!upTo(4)) await remove("matters", id);
  for (const id of people) if (!upTo(2)) await remove("people", id);
  for (const id of clients) if (!upTo(2)) await remove("clients", id);
  for (const table of ["clients", "people", "matters"]) expect(await one<number>(`select count(*)::int as v from public.${table} where workspace_id = $1 and deleted_at is not null`, [firm]), table).toBeGreaterThan(2);
}, 180_000);

afterAll(async () => {
  await pg?.exec("drop function if exists public.conflict_search_before(text, uuid)");
});

const READERS: [who: string, ask: (sql: string, params: unknown[]) => Promise<Hit[]>][] = [
  ["the owner", (sql, params) => db.asMember(dana, async (q) => (await q.query<Hit>(sql, params)).rows as Hit[])],
  ["an attorney", (sql, params) => db.asMember(sam, async (q) => (await q.query<Hit>(sql, params)).rows as Hit[])],
  ["a paralegal", (sql, params) => db.asMember(priya, async (q) => (await q.query<Hit>(sql, params)).rows as Hit[])],
  ["somebody of another firm", (sql, params) => db.asMember(stranger, async (q) => (await q.query<Hit>(sql, params)).rows as Hit[])],
  // As an inquiry's search runs.
  ["a search past the walls", async (sql, params) => (await pg.query<Hit>(sql, params)).rows],
];
const LIMIT = 50;
const place = (h: Hit) => [h.deleted, h.removed, h.kind, h.name, h.matter_number];
const whole = (hits: Hit[]) => hits.map((h) => JSON.stringify(h)).sort();

describe("a conflict search", () => {
  it.each(READERS)("finds for %s what it found before", async (who, ask) => {
    const asked = [
      ...WORDS, ...WORDS.map((w, i) => `${w} ${WORDS[(i + 3) % WORDS.length]}`), "Harbor Quill Marsh Ortega", "harbor", "HARBÓR", "bor", "Ma", "The LLC", "LLC", "%", "_", "\\", "10",
      "Harbor (web inquiry 2)", "Nobody Here", "a", "", "Harbor's Quill-Marsh, Inc.", "Elsewhere",
    ];
    let found = 0;
    let full = 0;
    for (const q of asked) {
      const [was, is] = [await ask("select * from public.conflict_search_before($1, $2)", [q, firm]), await ask("select * from public.conflict_search($1, $2)", [q, firm])];
      expect(is.map(place), q).toEqual(was.map(place));
      // Which of several equal hits were the last of the fifty was up to Postgres.
      if (was.length < LIMIT) expect(whole(is), q).toEqual(whole(was));
      else full += 1;
      found += is.length;
    }
    if (who === "somebody of another firm") expect(found).toBe(0);
    else {
      expect(found).toBeGreaterThan(300);
      expect(full).toBeGreaterThan(0);
      expect(full).toBeLessThan(asked.length / 2);
    }
  }, 120_000);

  it("gives each reader only what they can open", async () => {
    /** The clients found by the number in their name, each asked for alone so that no search is full. */
    const found = async (ask: (typeof READERS)[number][1]) => {
      const ids = new Set<string>();
      for (let i = 100; i < 160; i++) for (const h of await ask("select * from public.conflict_search($1, $2)", [`${i}`, firm])) if (h.kind === "client") ids.add(h.record_id);
      return ids;
    };
    const by = Object.fromEntries(await Promise.all(READERS.map(async ([who, ask]) => [who, await found(ask)] as const)));
    const past = by["a search past the walls"]!;
    expect(past.size).toBe(60);
    expect(by["a paralegal"]!.size).toBeGreaterThan(10);
    expect(by["a paralegal"]!.size).toBeLessThan(past.size);
    expect(by["somebody of another firm"]!.size).toBe(0);
  });

  it("keeps what reads past the walls from everybody who's signed in", async () => {
    const ask = async (who: string, fn: string, ws: string) => {
      const ids = new Set<string>();
      for (let i = 100; i < 160; i++)
        for (const id of await db.asMember(who, async (q) => (await q.query<{ v: string[] }>(`select coalesce(array_agg(l.record_id::text), '{}') as v from private.${fn}(array[$1], $2) l where l.kind = 'client'`, [`%${i}%`, ws])).rows[0]!.v)) ids.add(id);
      return [...ids].sort();
    };
    await expect(ask(dana, "conflict_lines", firm)).rejects.toThrow(/searches with conflict_search/);
    expect(await ask(dana, "own_conflict_lines", elsewhere)).toEqual([]);
    expect(await ask(stranger, "own_conflict_lines", firm)).toEqual([]);
    // A member's own way to it gives nothing they can't open.
    const numbered = "select coalesce(array_agg(id::text order by id::text), '{}') as v from public.clients where workspace_id = $1 and name ~ '1[0-5][0-9]'";
    const open = await db.asMember(priya, async (q) => (await q.query<{ v: string[] }>(numbered, [firm])).rows[0]!.v);
    expect(await ask(priya, "own_conflict_lines", firm)).toEqual(open);
    expect(open.length).toBeLessThan((await one<string[]>(numbered, [firm])).length);
  });
});

describe("a taken name", () => {
  const add = (who: string, name: string) =>
    db.asMember(who, async (q) => {
      await q.query("select public.create_client(gen_random_uuid(), $1, 'organization', $2)", [firm, name]);
      throw new Error("added");
    }).catch((err: Error) => err.message);

  it("is the same name in any case, on file or deleted, and not one that only folds the same", async () => {
    await pg.query("insert into public.clients (workspace_id, kind, name, status, created_by) values ($1, 'organization', 'Ñandú Ferries', 'client', $2), ($1, 'organization', 'Petrel Ferries', 'client', $2)", [firm, dana]);
    await pg.query("update public.clients set deleted_at = now() where workspace_id = $1 and name = 'Petrel Ferries'", [firm]);
    expect(await add(dana, "ñANDÚ fERRIES")).toMatch(/already exists/);
    expect(await add(dana, "PETREL FERRIES")).toMatch(/already exists/);
    expect(await add(dana, "Nandu Ferries")).toBe("added");
  });

  it("folds every letter the same in either case, which is what finds it", async () => {
    // Two don't: the sign for an ångström, and İ, where Postgres gives its small letter a dot of its own (as real Postgres
    // does, and PGlite doesn't). A name with either is compared as it always was.
    const odd = await pg.query<{ letter: string }>(
      `select chr(c) as letter from generate_series(1, 200000) c
       where c not between 55296 and 57343 and lower(chr(c)) <> chr(c) and private.fold(chr(c)) <> private.fold(lower(chr(c)))`);
    const letters = odd.rows.map((r) => r.letter);
    expect(letters).toContain("\u212b");
    expect(letters.filter((l) => l !== "\u212b" && l !== "\u0130")).toEqual([]);
    // Whichever way it's on file, the other way is the same name.
    for (const name of ["\u212bngstr\u00f6m Labs", "\u0130stanbul Foods"]) {
      const small = (await pg.query<{ small: string }>("select lower($1::text) as small", [name])).rows[0]!.small;
      for (const [onFile, typed] of [[name, small], [small, name]]) {
        const id = randomUUID();
        await pg.query("insert into public.clients (id, workspace_id, kind, name, status, created_by) values ($1, $2, 'organization', $3, 'client', $4)", [id, firm, onFile, dana]);
        expect(await add(dana, typed!), `${typed} beside ${onFile}`).toMatch(/already exists/);
        await pg.query("update public.clients set name = $2 where id = $1", [id, `Gone ${id}`]);
      }
    }
  });
});

describe("in a firm with many names", () => {
  const MANY = 600;
  /** The blocks a member's query reads, with what the functions and triggers in it read. Asked twice: the first also reads the catalog. */
  const blocks = (sql: string, params: unknown[]) =>
    db.asMember(dana, async (q) => {
      let read = 0;
      for (let i = 0; i < 2; i++) {
        const { rows } = await q.query<{ "QUERY PLAN": { Plan: Record<string, number> }[] | string }>(`explain (analyze, buffers, format json) ${sql}`, params);
        const plan = rows[0]!["QUERY PLAN"];
        const top = (typeof plan === "string" ? (JSON.parse(plan) as { Plan: Record<string, number> }[]) : plan)[0]!.Plan;
        read = top["Shared Hit Blocks"]! + top["Shared Read Blocks"]!;
      }
      return read;
    });
  beforeAll(async () => {
    await pg.query("insert into public.clients (workspace_id, kind, name, status, created_by) select $1, 'organization', 'Kittiwake' || i, 'client', $2 from generate_series(1, $3::int) i", [firm, dana, MANY]);
    await pg.query("insert into public.people (workspace_id, first_name, last_name, created_by) select $1, 'Lana', 'Wallace' || i, $2 from generate_series(1, $3::int) i", [firm, dana, MANY]);
  }, 60_000);

  it("a search reads the names, many to a block, and doesn't ask who may open each", async () => {
    const [was, is] = [await blocks("select * from public.conflict_search_before('Sandpiper', $1)", [firm]), await blocks("select * from public.conflict_search('Sandpiper', $1)", [firm])];
    expect(is, `${is} blocks, ${was} before`).toBeLessThan(MANY / 2);
    expect(was).toBeGreaterThan(MANY * 4);
  }, 60_000);

  it("a new client doesn't either", async () => {
    const add = "insert into public.clients (id, workspace_id, kind, name, status, created_by) values (gen_random_uuid(), $1, 'organization', 'Sandpiper ' || gen_random_uuid(), 'lead', $2)";
    expect(await blocks(add, [firm, dana])).toBeLessThan(MANY);
  }, 60_000);
});
