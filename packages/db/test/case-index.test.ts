import { beforeAll, describe, expect, it } from "vitest";
import { CASE_INDEX_LOOKUP_BATCH, PostgresCaseIndex, serverQueryable, type Queryable } from "../src";
import { asAnon, asUser, createTestDb, createUser, testSpectorDb, type TestPg } from "./harness";

/** The case index (migration 20261227000100): public case law, read and written by the server alone. */

const TABLES = ["case_index_cases", "case_index_citations", "case_index_snapshots"] as const;
const USER = "0000ee12-0000-4000-8000-000000000001";
const INSERTS: Record<(typeof TABLES)[number], string> = {
  case_index_cases: "insert into public.case_index_cases (cluster_id, case_name) values (999, 'X v. Y')",
  case_index_citations: "insert into public.case_index_citations (reporter_key, volume, page, cluster_id, reporter) values ('us', '1', '1', 999, 'U.S.')",
  case_index_snapshots: "insert into public.case_index_snapshots (snapshot_date, cases, citations) values ('2026-01-01', 0, 0)",
};
const ROLLBACK = new Error("rollback");
const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string }) => e.code ?? "error",
  );

let pg: TestPg;
let q: Queryable;
let index: PostgresCaseIndex;

async function load() {
  await pg.query(`insert into public.case_index_cases (cluster_id, case_name, date_filed, court_id) values
    (105221, 'Brown v. Board of Education', '1954-05-17', 'scotus'),
    (200, 'Doe v. Roe', null, ''),
    (201, 'Doe v. Roe', '1990-01-02', 'ca2')`);
  await pg.query(`insert into public.case_index_citations (reporter_key, volume, page, cluster_id, reporter) values
    ('us', '347', '483', 105221, 'U.S.'),
    ('sct', '74', '686', 105221, 'S. Ct.'),
    ('f2d', '900', '10', 200, 'F.2d'),
    ('f2d', '900', '10', 201, 'F.2d')`);
}
const markLoaded = () =>
  pg.query("insert into public.case_index_snapshots (snapshot_date, cases, citations) values ('2026-09-30', 3, 4)");

beforeAll(async () => {
  pg = await createTestDb();
  await createUser(pg, USER, "case-index@example.com");
  q = serverQueryable(testSpectorDb(pg));
  index = new PostgresCaseIndex(q);
  await load();
}, 180_000);

describe("the index before its snapshot row is written", () => {
  it("answers null, never an empty list, so nothing reads a half-loaded index", async () => {
    expect(await index.lookup([{ reporter: "U.S.", volume: "347", page: "483" }])).toBeNull();
    expect(await index.snapshot()).toBeNull();
  });
});

describe("PostgresCaseIndex", () => {
  beforeAll(async () => {
    await markLoaded();
  });

  it("finds a case by its citation however the reporter is spaced, with its court, date and every citation", async () => {
    const [a, b] = (await index.lookup([
      { reporter: "U. S.", volume: " 347 ", page: "483" },
      { reporter: "S.Ct.", volume: "74", page: "686" },
    ]))!;
    const brown = {
      clusterId: 105221,
      caseName: "Brown v. Board of Education",
      dateFiled: "1954-05-17",
      courtId: "scotus",
      citations: ["74 S. Ct. 686", "347 U.S. 483"],
    };
    expect(a).toEqual([brown]);
    expect(b).toEqual([brown]);
  });

  it("returns every case at a citation two cases share, and an empty list where it holds none", async () => {
    const [two, none, blank] = (await index.lookup([
      { reporter: "F.2d", volume: "900", page: "10" },
      { reporter: "F.2d", volume: "900", page: "11" },
      { reporter: "", volume: "1", page: "1" },
    ]))!;
    expect(two!.map((c) => c.clusterId)).toEqual([200, 201]);
    expect(two![0]).toMatchObject({ dateFiled: "", courtId: "" });
    expect(none).toEqual([]);
    expect(blank).toEqual([]);
  });

  it("keeps each answer at its own position across more citations than one statement takes", async () => {
    const cites = Array.from({ length: CASE_INDEX_LOOKUP_BATCH + 3 }, (_, i) => ({ reporter: "F.2d", volume: "900", page: String(1000 + i) }));
    cites[CASE_INDEX_LOOKUP_BATCH + 1] = { reporter: "U.S.", volume: "347", page: "483" };
    const out = (await index.lookup(cites))!;
    expect(out).toHaveLength(cites.length);
    expect(out.flatMap((cases, i) => (cases.length ? [i] : []))).toEqual([CASE_INDEX_LOOKUP_BATCH + 1]);
  });

  it("answers an empty question with an empty list, and reports what is loaded", async () => {
    expect(await index.lookup([])).toEqual([]);
    expect(await index.snapshot()).toMatchObject({ snapshotDate: "2026-09-30", cases: 3, citations: 4 });
  });

  it("answers null when the database fails", async () => {
    const broken = new PostgresCaseIndex({ query: () => Promise.reject(new Error("down")) });
    expect(await broken.lookup([{ reporter: "U.S.", volume: "347", page: "483" }])).toBeNull();
    expect(await broken.snapshot()).toBeNull();
  });
});

describe("who can touch the case index", () => {
  it("row-level security is on for every table, and no policy names them", async () => {
    const { rows } = await pg.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relname = any($1) and relkind = 'r'",
      [[...TABLES]],
    );
    expect(rows.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
    expect((await pg.query("select policyname from pg_policies where tablename = any($1)", [[...TABLES]])).rows).toEqual([]);
  });

  it("a signed-in or anonymous person can neither read nor insert a row", async () => {
    for (const t of TABLES) {
      expect((await pg.query(`select * from public.${t}`)).rows.length, t).toBeGreaterThan(0);
      expect(await asUser(pg, USER, (tx) => code(tx.query(`select * from public.${t}`))), t).toBe("42501");
      expect(await asAnon(pg, (tx) => code(tx.query(`select * from public.${t}`))), t).toBe("42501");
      expect(await asUser(pg, USER, (tx) => code(tx.query(INSERTS[t]))), t).toBe("42501");
      expect(await asAnon(pg, (tx) => code(tx.query(INSERTS[t]))), t).toBe("42501");
    }
  });

  it("even if a grant came back, row-level security alone shows a signed-in person zero rows and refuses the insert", async () => {
    for (const t of TABLES) {
      let result: unknown;
      await pg
        .transaction(async (tx) => {
          await tx.exec(`grant select, insert on public.${t} to authenticated; set local role authenticated`);
          const read = (await tx.query(`select * from public.${t}`)).rows.length;
          const insert = await code(tx.query(INSERTS[t]));
          result = { read, insert };
          throw ROLLBACK;
        })
        .catch((e: unknown) => {
          if (e !== ROLLBACK) throw e;
        });
      expect(result, t).toEqual({ read: 0, insert: "42501" });
    }
  });
});
