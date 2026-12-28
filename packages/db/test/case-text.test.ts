import { beforeAll, describe, expect, it } from "vitest";
import { CASE_TEXT_SEARCH_SQL, PostgresCaseText, serverQueryable, type Queryable } from "../src";
import { BEGIN_CITES_SQL, CITES_STAGE, FINISH_CITES_SQL, finishTextSql } from "../scripts/case-text-lib";
import { asAnon, asUser, createTestDb, createUser, type TestPg, testSpectorDb } from "./harness";

/** Opinion text beside the case index (migration 20261228000410): public case law, the server's alone. */

const TABLES = ["case_index_opinions", "case_index_cites", "case_index_text_snapshots"] as const;
const USER = "0000ee13-0000-4000-8000-000000000001";
const INSERTS: Record<(typeof TABLES)[number], string> = {
  case_index_opinions: "insert into public.case_index_opinions (opinion_id, cluster_id, body) values (999, 999, 'x')",
  case_index_cites: "insert into public.case_index_cites (cited_opinion_id, citing_opinion_id) values (998, 999)",
  case_index_text_snapshots: "insert into public.case_index_text_snapshots (snapshot_date, opinions) values ('2026-01-01', 0)",
};
const ROLLBACK = new Error("rollback");
const code = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string }) => e.code ?? "error",
  );

let pg: TestPg;
let q: Queryable;
let text: PostgresCaseText;

const MITIGATE =
  "The landlord was under no duty to mitigate damages after the tenant abandoned the premises. A lease is a present transfer of an estate in real property.";

async function load() {
  await pg.query(`insert into public.case_index_cases (cluster_id, case_name, date_filed, court_id) values
    (1, 'Holy Properties v. Kenneth Cole', '1995-12-20', 'ny'),
    (2, 'Lesser v. Minor', '2001-03-01', 'nyappdiv'),
    (3, 'Sommer v. Kridel', '1977-06-29', 'nj'),
    (4, 'Uncited v. Case', '2010-01-01', 'ny')`);
  await pg.query(`insert into public.case_index_citations (reporter_key, volume, page, cluster_id, reporter) values
    ('ny2d', '87', '130', 1, 'N.Y.2d'), ('ne2d', '661', '694', 1, 'N.E.2d'),
    ('ad2d', '281', '100', 2, 'A.D.2d'), ('nj', '74', '446', 3, 'N.J.')`);
  await pg.query(
    `insert into public.case_index_opinions (opinion_id, cluster_id, kind, cite_count, court_id, date_filed, body) values
    (11, 1, '020lead', 900, 'ny', '1995-12-20', $1),
    (12, 1, '040dissent', 900, 'ny', '1995-12-20', 'I dissent. The tenant should prevail.'),
    (21, 2, '010combined', 3, 'nyappdiv', '2001-03-01', 'Under settled law a landlord has no duty to mitigate; damages follow the lease. The tenant abandoned the store.'),
    (31, 3, '010combined', 400, 'nj', '1977-06-29', 'A landlord does have a duty to mitigate damages by making reasonable efforts to re-let an apartment wrongfully vacated by the tenant.'),
    (41, 4, '010combined', 5000, 'ny', '2010-01-01', 'The landlord had no duty to mitigate damages in this unreported matter.'),
    (51, 5, '010combined', 1, 'ny', null, 'An opinion about maritime salvage and nothing else.')`,
    [MITIGATE],
  );
}

beforeAll(async () => {
  pg = await createTestDb();
  await createUser(pg, USER, "case-text@example.com");
  q = serverQueryable(testSpectorDb(pg));
  text = new PostgresCaseText(q);
  await load();
}, 180_000);

describe("the text before its snapshot row is written", () => {
  it("answers null, never an empty list, so nothing searches a half-loaded store", async () => {
    expect(await text.search({ query: "duty to mitigate" })).toBeNull();
    expect(await text.read(1)).toBeNull();
    expect(await text.snapshot()).toBeNull();
  });
});

describe("PostgresCaseText", () => {
  beforeAll(async () => {
    await pg.query("insert into public.case_index_text_snapshots (snapshot_date, opinions) values ('2026-09-30', 6)");
  });

  it("finds the cases whose opinions hold the words, with name, court, date, citations and the words around them", async () => {
    const hits = (await text.search({ query: "landlord duty mitigate damages" }))!;
    expect(hits.map((h) => h.clusterId).sort()).toEqual([1, 2, 3]);
    const holy = hits.find((h) => h.clusterId === 1)!;
    expect(holy).toMatchObject({
      caseName: "Holy Properties v. Kenneth Cole",
      courtId: "ny",
      dateFiled: "1995-12-20",
      citations: ["661 N.E.2d 694", "87 N.Y.2d 130"],
      citeCount: 900,
    });
    expect(holy.snippet).toContain("duty to mitigate");
  });

  it("puts a much-cited case above a little-cited one that says the same", async () => {
    const hits = (await text.search({ query: "landlord no duty to mitigate tenant abandoned", courts: ["ny", "nyappdiv"] }))!;
    expect(hits.map((h) => h.clusterId)).toEqual([1, 2]);
  });

  it("leaves out a case the case index holds no citation for, however often it is cited", async () => {
    const hits = (await text.search({ query: "duty to mitigate" }))!;
    expect(hits.map((h) => h.clusterId)).not.toContain(4);
  });

  it("keeps to the courts asked for", async () => {
    expect((await text.search({ query: "duty mitigate", courts: ["nj"] }))!.map((h) => h.clusterId)).toEqual([3]);
    expect(await text.search({ query: "duty mitigate", courts: ["ca9"] })).toEqual([]);
  });

  it("holds a quoted phrase to its exact words, and reads or and a leading minus as a web search does", async () => {
    // Both New York opinions hold both words; a phrase must hold them side by side, in order. (Small words such as
    // "no" and "to" are not searchable, so "no duty to mitigate" and "a duty to mitigate" match alike: the reader
    // tells them apart.)
    expect((await text.search({ query: "abandoned tenant" }))!.map((h) => h.clusterId).sort()).toEqual([1, 2]);
    expect(await text.search({ query: '"abandoned tenant"' })).toEqual([]);
    expect((await text.search({ query: '"tenant abandoned the store"' }))!.map((h) => h.clusterId)).toEqual([2]);
    expect((await text.search({ query: "mitigate -apartment", courts: ["nj"] }))!).toEqual([]);
    // Leaving a phrase out keeps an opinion that holds its words apart (New Jersey's: "mitigate damages by ...").
    expect((await text.search({ query: 'landlord -"duty to mitigate"' }))!).toEqual([]);
    expect((await text.search({ query: 'landlord -"mitigate reasonable"' }))!.map((h) => h.clusterId)).toContain(3);
    expect((await text.search({ query: "salvage or re-let" }))!.map((h) => h.clusterId)).toEqual([3]);
  });

  it("returns one row for a case with two matching opinions, and at most the limit", async () => {
    expect((await text.search({ query: "tenant" }))!.filter((h) => h.clusterId === 1)).toHaveLength(1);
    expect(await text.search({ query: "landlord", limit: 1 })).toHaveLength(1);
  });

  it("answers an empty list for a query with no searchable word", async () => {
    expect(await text.search({ query: "the of and" })).toEqual([]);
    expect(await text.search({ query: "" })).toEqual([]);
  });

  it("reads a case lead opinion first, and an empty text for a case it does not hold", async () => {
    expect(await text.read(1)).toBe(`${MITIGATE}\n\nI dissent. The tenant should prevail.`);
    expect(await text.read(777)).toBe("");
    expect(await text.snapshot()).toMatchObject({ snapshotDate: "2026-09-30", opinions: 6 });
  });

  it("answers null when the database fails", async () => {
    const broken = new PostgresCaseText({ query: () => Promise.reject(new Error("down")) });
    expect(await broken.search({ query: "duty" })).toBeNull();
    expect(await broken.read(1)).toBeNull();
    expect(await broken.snapshot()).toBeNull();
  });

  it("the search uses the words index", async () => {
    const { rows } = await pg.query<{ indexdef: string }>(
      "select indexdef from pg_indexes where indexname = 'case_index_opinions_words_idx'",
    );
    expect(rows[0]?.indexdef).toContain("to_tsvector('english'::regconfig, \"left\"(body, 500000))");
    // The search's own statement, planned with table scans off: it must reach the opinions through that index.
    let plan = "";
    await pg
      .transaction(async (tx) => {
        await tx.exec("set local enable_seqscan = off");
        const res = await tx.query<Record<string, string>>(`explain ${CASE_TEXT_SEARCH_SQL}`, ["duty mitigate", null, 6]);
        plan = res.rows.map((r) => Object.values(r)[0]).join("\n");
        throw ROLLBACK;
      })
      .catch((e: unknown) => {
        if (e !== ROLLBACK) throw e;
      });
    expect(plan).toContain("case_index_opinions_words_idx");
  });
});

describe("PostgresCaseText.citing", () => {
  // Case 1 (opinions 11, 12) is cited by 21 (caution words), 31 (an appeal's words too), 41 (both, most cited) and 51 (none).
  beforeAll(async () => {
    await pg.query("update public.case_index_opinions set signals = 1 where opinion_id = 21");
    await pg.query("update public.case_index_opinions set signals = 3 where opinion_id in (31, 41)");
    await pg.query("insert into public.case_index_cites (cited_opinion_id, citing_opinion_id) values (11, 21), (12, 21), (11, 31), (12, 41), (11, 51), (21, 31)");
  });

  it("answers null while the snapshot counts no citation map, so an empty map is never read as nothing cites it", async () => {
    expect((await text.snapshot())?.cites).toBe(0);
    expect(await text.citing(1, { history: true })).toBeNull();
  });

  it("lists the later cases holding treatment words, most recent and most cited, with the case's opinion ids", async () => {
    await pg.query("update public.case_index_text_snapshots set cites = 6");
    const got = (await text.citing(1, { history: false }))!;
    expect(got.through).toBe("2026-09-30");
    expect(got.opinionIds).toEqual([11, 12]);
    // By date: 4 (2010), 2 (2001), 3 (1977). By citations: 4 (5000), 3 (400), 2 (3). Case 5 holds no such word.
    expect(got.recent.map((c) => c.clusterId)).toEqual([4, 2, 3]);
    expect(got.cited.map((c) => c.clusterId)).toEqual([4, 3, 2]);
    expect(got.history).toEqual([]);
    expect(got.found).toBe(3);
    expect(got.recent[1]).toEqual({ clusterId: 2, caseName: "Lesser v. Minor", dateFiled: "2001-03-01", courtId: "nyappdiv", citations: ["281 A.D.2d 100"] });
  });

  it("adds the cases with an appeal's words, oldest first, when asked", async () => {
    const got = (await text.citing(1, { history: true }))!;
    expect(got.history.map((c) => c.clusterId)).toEqual([3, 4]);
    expect(got.found).toBe(5);
  });

  it("answers empty lists for a case nothing cites, and null when the database fails", async () => {
    expect(await text.citing(5, { history: true })).toMatchObject({ opinionIds: [51], recent: [], cited: [], history: [], found: 0 });
    expect(await text.citing(777, { history: false })).toMatchObject({ opinionIds: [], found: 0 });
    expect(await new PostgresCaseText({ query: () => Promise.reject(new Error("down")) }).citing(1, { history: false })).toBeNull();
  });
});

describe("who can touch the opinion text", () => {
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

describe("the loader's closing statements", () => {
  it("writes each pair of the map once, counts the opinions citing each case, and records the map in the snapshot", async () => {
    await pg.exec(BEGIN_CITES_SQL);
    // While the map is replaced the store does not answer for citing opinions.
    expect(await text.citing(1, { history: false })).toBeNull();
    await pg.query(`insert into ${CITES_STAGE} (cited_opinion_id, citing_opinion_id) values (11, 21), (11, 21), (12, 21), (11, 31), (21, 31)`);
    await pg.exec(FINISH_CITES_SQL);
    const counts = await pg.query<{ opinion_id: number; cite_count: number }>(
      "select opinion_id, cite_count from public.case_index_opinions where opinion_id in (11, 12, 21, 51) order by opinion_id",
    );
    // Case 1 (opinions 11 and 12) is cited by opinions 21 and 31; case 2 (opinion 21) by 31; case 5 by none.
    expect(counts.rows.map((r) => Number(r.cite_count))).toEqual([2, 2, 1, 1]);
    await pg.exec(finishTextSql("2026-09-30"));
    expect(await text.snapshot()).toMatchObject({ snapshotDate: "2026-09-30", opinions: 6, cites: 4 });
    expect((await text.citing(1, { history: false }))?.found).toBe(2);
    expect(() => finishTextSql("soon")).toThrow();
  });
});

