import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CASE_TEXT_POOL, CASE_TEXT_SEARCH_SQL, CASE_TEXT_TERMS_SQL, PostgresCaseText, serverQueryable, type Queryable } from "../src";
import { BEGIN_CITES_SQL, CITES_STAGE, FINISH_CITES_SQL, finishTextSql, MERGE_SLICE_SQL, SHARED_CITES_RESET_SQL, sharedCitesSql, RESTART_TEXT_SQL, sliceDoneSql, STAGE, STAGE_SQL } from "../scripts/case-text-lib";
import { asAnon, asUser, createTestDb, createUser, type TestPg, testSpectorDb } from "./harness";

/** Opinion text beside the case index (migration 20261229000100): public case law, the server's alone. */

const TABLES = ["case_index_opinions", "case_index_cites", "case_index_text_slices", "case_index_text_snapshots"] as const;
const USER = "0000ee13-0000-4000-8000-000000000001";
const INSERTS: Record<(typeof TABLES)[number], string> = {
  case_index_opinions: "insert into public.case_index_opinions (opinion_id, cluster_id, body) values (999, 999, 'x')",
  case_index_cites: "insert into public.case_index_cites (cited_opinion_id, citing_opinion_id) values (998, 999)",
  case_index_text_slices: "insert into public.case_index_text_slices (n, of, snapshot_date) values (999, 1000, '2026-01-01')",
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
  await pg.query("insert into public.case_index_text_slices (n, of, snapshot_date) values (0, 2, '2026-09-30')");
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

  it("counts a word ending in y by a stem its text holds, and counts nothing for an either-or or a ruled-out word", async () => {
    const stems = async (query: string) =>
      (await pg.query<{ stems: string[] | null }>(`with ${CASE_TEXT_TERMS_SQL} select array_agg(st) as stems from stems`, [query])).rows[0]?.stems;
    // Postgres stems "duty" and "duties" to "duti", which neither word holds; "dut" is in both.
    expect((await stems("duty of care"))?.sort()).toEqual(["care", "dut"]);
    expect("the duties owed".includes("dut") && "a duty".includes("dut")).toBe(true);
    expect(await stems("negligence or battery")).toBeNull();
    expect(await stems("search -warrant")).toBeNull();
  });

  it("answers an empty list for a query with no searchable word", async () => {
    expect(await text.search({ query: "the of and" })).toEqual([]);
    expect(await text.search({ query: "" })).toEqual([]);
  });

  it("reads a case lead opinion first, and an empty text for a case it does not hold", async () => {
    expect(await text.read(1)).toBe(`${MITIGATE}\n\n[Dissenting opinion, not the opinion of the court]\n\nI dissent. The tenant should prevail.`);
    // CourtListener holds some cases as one combined text and as their opinions apart: the combined one is left out.
    await pg.query("insert into public.case_index_opinions (opinion_id, cluster_id, kind, cite_count, court_id, date_filed, body) values (13, 1, '010combined', 900, 'ny', '1995-12-20', 'COMBINED The court holds. I dissent.')");
    try {
      expect(await text.read(1)).not.toContain("COMBINED");
      // A combined text far longer than the opinions held apart is kept: they are stubs, and it is the only full text.
      await pg.query("update public.case_index_opinions set body = repeat('COMBINED at length. ', 400) where opinion_id = 13");
      expect(await text.read(1)).toContain("COMBINED at length.");
      await pg.query("update public.case_index_opinions set body = 'COMBINED The court holds. I dissent.' where opinion_id = 13");
      // Alone, a combined text is the case's text.
      await pg.query("update public.case_index_opinions set kind = '030concurrence' where opinion_id = 11");
      expect(await text.read(1)).toMatch(/^COMBINED The court holds\. I dissent\.\n\n\[Concurring opinion, not the opinion of the court\]/);
    } finally {
      await pg.query("update public.case_index_opinions set kind = '020lead' where opinion_id = 11");
      await pg.query("delete from public.case_index_opinions where opinion_id = 13");
    }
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
    // And asks the much-cited opinions first. Each tier has a small index of its own, with the search's own
    // condition (on a table this small the planner may still pick the main index; the real one is measured).
    expect(plan).toContain("cite_count >= 500");
    expect(plan).toContain("cite_count >= 50)");
    const tiers = await pg.query<{ indexdef: string }>("select indexdef from pg_indexes where indexname like 'case_index_opinions_words_%0_idx' order by indexname");
    expect(tiers.rows.map((r) => /WHERE \((.*)\)$/.exec(r.indexdef)?.[1])).toEqual(["cite_count >= 500", "cite_count >= 50"]);
  });

  it("takes its pool from the much-cited tier alone when that tier fills it, and the answer is the same", async () => {
    // A pool of one: the tier of 500 or more holds two matches (cases 1 and 4), so it fills, and no tier below is asked.
    const one = CASE_TEXT_SEARCH_SQL.replaceAll(`limit ${CASE_TEXT_POOL}`, "limit 1").replaceAll(`< ${CASE_TEXT_POOL}`, "< 1").replaceAll(`>= ${CASE_TEXT_POOL}`, ">= 1");
    const { rows } = await pg.query<{ cluster_id: string | null }>(one, ["duty mitigate", null, 6]);
    // The most cited match of all is case 4's opinion, which the case index holds no citation for; case 1 is next.
    expect(rows.map((r) => r.cluster_id).filter(Boolean).length).toBeLessThanOrEqual(1);
    const all = await text.search({ query: "duty mitigate", limit: 6 });
    expect(all?.map((h) => h.clusterId)).toEqual(expect.arrayContaining([1, 3, 2]));
  });
});

describe("a long search", () => {
  // Eight much-cited opinions, all saying "court". Case 906 leads on qualified immunity and never says "leading".
  beforeAll(async () => {
    await pg.query(`insert into public.case_index_cases (cluster_id, case_name, date_filed, court_id) values
      (906, 'Leader v. Official', '1982-06-24', 'scotus'), (907, 'Follower v. Official', '2012-01-01', 'ca9'),
      (908, 'Officials v. Leading', '2001-01-01', 'ca2'), (909, 'Apart v. Together', '2003-01-01', 'ca2')`);
    await pg.query(`insert into public.case_index_citations (reporter_key, volume, page, cluster_id, reporter) values
      ('us', '457', '800', 906, 'U.S.'), ('f3d', '693', '896', 907, 'F.3d'), ('f3d', '250', '1', 908, 'F.3d'), ('f3d', '330', '1', 909, 'F.3d')`);
    await pg.query(`insert into public.case_index_opinions (opinion_id, cluster_id, kind, cite_count, court_id, date_filed, body) values
      (9061, 906, '010combined', 20000, 'scotus', '1982-06-24', 'The court holds that officials have qualified immunity. Qualified immunity shields officials from suit.'),
      (9071, 907, '010combined', 600, 'ca9', '2012-01-01', 'The court applies the leading rule: officials have qualified immunity.'),
      (9081, 908, '010combined', 700, 'ca2', '2001-01-01', 'The court heard the leading officials on a tax.'),
      (9082, 909, '010combined', 800, 'ca2', '2003-01-01', 'The court said the immunity of leading officials was qualified by statute.'),
      (9083, 983, '010combined', 500, 'ca2', null, 'The court affirms.'), (9084, 984, '010combined', 500, 'ca2', null, 'The court reverses.'),
      (9085, 985, '010combined', 500, 'ca2', null, 'The court remands.'), (9086, 986, '010combined', 500, 'ca2', null, 'The court dismisses.')`);
  });

  afterAll(async () => {
    await pg.query("delete from public.case_index_opinions where opinion_id >= 9000");
    await pg.query("delete from public.case_index_citations where cluster_id >= 900");
    await pg.query("delete from public.case_index_cases where cluster_id >= 900");
  });

  it("stops asking for the words most opinions hold, and weighs an opinion that misses one of the rest", async () => {
    // "court" is in every much-cited opinion and is not asked for. Case 906 misses "leading" alone and is still found.
    const hits = (await text.search({ query: "qualified immunity officials court leading" }))!;
    expect(hits.map((h) => h.clusterId)).toEqual(expect.arrayContaining([906, 907, 909]));
    // Case 908 holds two of the words but not the weightiest, which no opinion may miss.
    expect(hits.map((h) => h.clusterId)).not.toContain(908);
  });

  it("holds every opinion to a quoted phrase, however many other words it has", async () => {
    // Case 906 holds the phrase and misses "leading"; case 908 holds the other words and not the phrase.
    expect((await text.search({ query: '"qualified immunity" officials court leading' }))!.map((h) => h.clusterId).sort()).toEqual([906, 907]);
    // Case 909 holds all four words, the phrase's two apart.
    expect((await text.search({ query: '"qualified immunity" officials court leading statute' }))!.map((h) => h.clusterId)).not.toContain(909);
    expect((await text.search({ query: "qualified immunity officials court leading statute" }))!.map((h) => h.clusterId)).toContain(909);
  });

  it("asks a search of two words for both", async () => {
    expect((await text.search({ query: "immunity leading" }))!.map((h) => h.clusterId).sort()).toEqual([907, 909]);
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
    // Case 1 is New York's: only case 4 comes from that court or the Supreme Court.
    expect(got.binding.map((c) => c.clusterId)).toEqual([4]);
    expect(got.history).toEqual([]);
    expect(got.found).toBe(3);
    expect(got.recent[1]).toEqual({ clusterId: 2, caseName: "Lesser v. Minor", dateFiled: "2001-03-01", courtId: "nyappdiv", citations: ["281 A.D.2d 100"] });
  });

  it("lists apart the later opinions of such a court that say overrule beside the case's name", async () => {
    expect((await text.citing(1, { history: false }))!.overruling).toEqual([]);
    // Case 2 says it too, but its court can't overrule New York's highest; case 4's can.
    await pg.query("update public.case_index_opinions set body = body || ' Holy Properties is overruled today.' where opinion_id in (21, 41)");
    expect((await text.citing(1, { history: false }))!.overruling.map((c) => c.clusterId)).toEqual([4]);
  });

  it("counts the courts above the case's own as courts that can overrule it, when told which they are", async () => {
    // Case 2 is the Appellate Division's. Case 3 (New Jersey) cites it; here case 4 (New York's highest) does too.
    await pg.query("insert into public.case_index_cites (cited_opinion_id, citing_opinion_id) values (21, 41)");
    try {
      expect((await text.citing(2, { history: false }))!.binding).toEqual([]);
      const above = { nyappdiv: ["ny", "scotus"] };
      expect((await text.citing(2, { history: false, above }))!.binding.map((c) => c.clusterId)).toEqual([4]);
      // A court the list does not name still answers to itself and the Supreme Court.
      expect((await text.citing(1, { history: false, above }))!.binding.map((c) => c.clusterId)).toEqual([4]);
      // A court above is listed before the case's own court, whichever is later (a made-up order, to show it).
      expect((await text.citing(1, { history: false, above: { ny: ["nyappdiv"] } }))!.binding.map((c) => c.clusterId)).toEqual([2, 4]);
    } finally {
      await pg.query("delete from public.case_index_cites where cited_opinion_id = 21 and citing_opinion_id = 41");
    }
  });

  it("lists a case once when CourtListener holds it under two ids", async () => {
    await pg.query("insert into public.case_index_cases (cluster_id, case_name, date_filed, court_id) select 6, case_name, date_filed, court_id from public.case_index_cases where cluster_id = 4");
    await pg.query("insert into public.case_index_opinions (opinion_id, cluster_id, kind, cite_count, court_id, date_filed, body) select 61, 6, kind, 2, court_id, date_filed, body from public.case_index_opinions where opinion_id = 41");
    await pg.query("insert into public.case_index_cites (cited_opinion_id, citing_opinion_id) values (11, 61)");
    try {
      const got = (await text.citing(1, { history: false }))!;
      expect(got.recent.map((c) => c.clusterId)).toEqual([4, 2, 3]);
      expect(got.binding.map((c) => c.clusterId)).toEqual([4]);
    } finally {
      await pg.query("delete from public.case_index_cites where citing_opinion_id = 61");
      await pg.query("delete from public.case_index_opinions where opinion_id = 61");
      await pg.query("delete from public.case_index_cases where cluster_id = 6");
    }
  });

  it("adds the cases with an appeal's words, oldest first, when asked", async () => {
    const got = (await text.citing(1, { history: true }))!;
    expect(got.history.map((c) => c.clusterId)).toEqual([3, 4]);
    expect(got.found).toBe(5);
  });

  it("answers empty lists for a case nothing cites, and null when the database fails", async () => {
    expect(await text.citing(5, { history: true })).toMatchObject({ opinionIds: [51], recent: [], cited: [], binding: [], overruling: [], history: [], found: 0 });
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

describe("the loader's statements", () => {
  it("merges a slice once per opinion, keeps an opinion with no text, and takes the court and date from the case index", async () => {
    await pg.exec(STAGE_SQL);
    await pg.query(`insert into ${STAGE} (opinion_id, cluster_id, kind, signals, body) values
      (61, 3, '030concurrence', 1, 'I concur, though the rule is questioned.'), (61, 3, '030concurrence', 1, 'I concur, though the rule is questioned.'),
      (62, 3, '040dissent', 0, ''), (11, 1, '020lead', 0, 'a second copy of an opinion already loaded')`);
    await pg.exec(MERGE_SLICE_SQL);
    const got = await pg.query<{ opinion_id: number; court_id: string; date_filed: string; signals: number; len: number }>(
      "select opinion_id, court_id, date_filed::text as date_filed, signals, length(body) as len from public.case_index_opinions where opinion_id in (11, 61, 62) order by opinion_id",
    );
    expect(got.rows.map((r) => [Number(r.opinion_id), r.court_id, r.date_filed, Number(r.signals), Number(r.len) > 0])).toEqual([
      [11, "ny", "1995-12-20", 0, true],
      [61, "nj", "1977-06-29", 1, true],
      [62, "nj", "1977-06-29", 0, false],
    ]);
    // The opinion loaded before keeps its text, and the stage is empty for the next slice.
    expect(await text.read(1)).toContain("under no duty to mitigate");
    expect((await pg.query(`select 1 from ${STAGE}`)).rows).toEqual([]);
    // The case's opinion ids are complete, text or none; a read leaves the empty one out.
    expect((await text.citing(3, { history: false }))?.opinionIds).toEqual([31, 61, 62]);
    expect(await text.read(3)).not.toMatch(/\n\n$/);
  });

  it("writes each pair of the map once, counts the opinions citing each case, and stops the store answering meanwhile", async () => {
    await pg.exec(BEGIN_CITES_SQL);
    expect(await text.snapshot()).toBeNull();
    expect(await text.search({ query: "duty mitigate" })).toBeNull();
    await pg.query(`insert into ${CITES_STAGE} (cited_opinion_id, citing_opinion_id) values (11, 21), (11, 21), (12, 21), (11, 31), (21, 31)`);
    await pg.exec(FINISH_CITES_SQL);
    const counts = await pg.query<{ opinion_id: number; cite_count: number }>(
      "select opinion_id, cite_count from public.case_index_opinions where opinion_id in (11, 12, 21, 51) order by opinion_id",
    );
    // Case 1 (opinions 11 and 12) is cited by opinions 21 and 31; case 2 (opinion 21) by 31; case 5 by none.
    expect(counts.rows.map((r) => Number(r.cite_count))).toEqual([2, 2, 1, 1]);
  });

  it("raises the count of a Supreme Court case whose reports page a second record shares", async () => {
    // Two records at 533 U.S. 194 (the long one is the opinion), one case alone at 555 U.S. 223, and a state case
    // sharing 1 U.S. 1 with a short Supreme Court order.
    await pg.query(`insert into public.case_index_cases (cluster_id, case_name, date_filed, court_id) values
      (9201, 'Saucier v. Katz', '2001-06-18', 'scotus'), (9202, 'Donald Saucier v. Elliot Katz', '2001-06-11', 'scotus'),
      (9203, 'Pearson v. Callahan', '2009-01-21', 'scotus'), (9204, 'Order', '1790-01-01', 'scotus'), (9205, 'State v. Doe', '1790-01-01', 'pa'),
      (9206, 'Ashcroft v. al-Kidd', '2011-05-31', 'scotus'), (9207, 'Ashcroft v. al-Kidd', '2011-05-31', 'scotus'),
      (9208, 'Once v. Cited', '1990-01-01', 'scotus'), (9209, 'Once v. Cited', '1990-01-01', 'scotus'),
      (9211, 'A v. B', '2010-01-01', 'ca9'), (9212, 'C v. D', '2011-01-01', 'ca9'), (9213, 'E v. F', '2012-01-01', 'ca9')`);
    await pg.query(`insert into public.case_index_citations (reporter_key, reporter, volume, page, cluster_id) values
      ('us', 'U.S.', '533', '194', 9201), ('us', 'U.S.', '533', '194', 9202), ('us', 'U.S.', '555', '223', 9203),
      ('us', 'U.S.', '1', '1', 9204), ('us', 'U.S.', '1', '1', 9205), ('us', 'U.S.', '563', '731', 9206), ('us', 'U.S.', '563', '731', 9207),
      ('us', 'U.S.', '2', '2', 9208), ('us', 'U.S.', '2', '2', 9209), ('us', 'U.S.', '3', '3', 9201), ('us', 'U.S.', '3', '3', 9202)`);
    await pg.query(`insert into public.case_index_opinions (opinion_id, cluster_id, kind, cite_count, court_id, date_filed, signals, body) values
      (92011, 9201, '020lead', 6, 'scotus', '2001-06-18', 0, 'SAUCIER v. KATZ, 533 U.S. 194. The opinion of the Court, at length, on the order of the two questions.'),
      (92012, 9201, '030concurrence', 1, 'scotus', '2001-06-18', 0, 'I concur.'),
      (92021, 9202, '010combined', 0, 'scotus', '2001-06-11', 0, 'A second record of the case, long enough to count as an opinion.'),
      (92081, 9208, '010combined', 0, 'scotus', '1990-01-01', 0, 'An opinion of some length that only one much-cited opinion cites.'),
      (92091, 9209, '010combined', 0, 'scotus', '1990-01-01', 0, 'Its second record.'),
      (92031, 9203, '010combined', 0, 'scotus', '2009-01-21', 0, 'One case alone at its page.'),
      (92041, 9204, '010combined', 0, 'scotus', '1790-01-01', 0, 'Denied.'),
      (92051, 9205, '010combined', 0, 'pa', '1790-01-01', 0, 'A state case in the same volume, with far more text than the order.'),
      (92061, 9206, '010combined', 7, 'scotus', '2011-05-31', 0, 'The record the map already counts.'),
      (92071, 9207, '010combined', 0, 'scotus', '2011-05-31', 0, 'A second record of the same case, with more text than the one the map counts.'),
      (92111, 9211, '010combined', 9, 'ca9', '2010-01-01', 0, 'See Saucier v. Katz, 533 U.S. 194, 201 (2001); Pearson v. Callahan, 555 U.S. 223 (2009); 1 U.S. 1; 563 U.S. 731; 2 U.S. 2; 3 U.S. 3.'),
      (92121, 9212, '010combined', 9, 'ca9', '2011-01-01', 0, 'Saucier, 533 U. S. 194, and again 533 U.S. 194; 1 U.S. 1; 563 U.S. 731.'),
      (92131, 9213, '010combined', 2, 'ca9', '2012-01-01', 0, 'Too little cited to be read: 533 U.S. 194.')`);
    try {
      await pg.exec(sharedCitesSql({ citers: 5, min: 2, text: 40 }));
      const counts = await pg.query<{ opinion_id: number; cite_count: number }>(
        "select opinion_id, cite_count from public.case_index_opinions where cluster_id between 9201 and 9209 order by opinion_id",
      );
      // Before any reset the long record's lead opinion is set to 6 here, more than the page's two citers, so the
      // page reads as one the map already counts and nothing is raised. Nor does anything else change: the case
      // alone at its page, the page whose Supreme Court record is an order too short to be what its citers mean,
      // the page the map counts for one of its two records, and the page cited once only.
      const want = [[92011, 6], [92012, 1], [92021, 0], [92031, 0], [92041, 0], [92051, 0], [92061, 7], [92071, 0], [92081, 0], [92091, 0]];
      expect(counts.rows.map((r) => [Number(r.opinion_id), Number(r.cite_count)])).toEqual(want);
      // As the command runs it, from the map's own counts: the map holds seven citing opinions for the al-Kidd
      // record and none for the rest. The record with the most text then takes its page's count: the two citing
      // cases, each once (its own header is not read: it is no longer much cited, and would not count if it
      // were). It is also printed at 3 U.S. 3, cited once: the larger count stands. A second run is the same.
      await pg.query("insert into public.case_index_cites (cited_opinion_id, citing_opinion_id) select 92061, g from generate_series(990001, 990007) g");
      const rerun = async () => {
        await pg.exec(SHARED_CITES_RESET_SQL);
        await pg.exec(sharedCitesSql({ citers: 5, min: 2, text: 40 }));
        const got = await pg.query<{ opinion_id: number; cite_count: number }>(
          "select opinion_id, cite_count from public.case_index_opinions where cluster_id between 9201 and 9209 order by opinion_id",
        );
        return got.rows.map((r) => [Number(r.opinion_id), Number(r.cite_count)]);
      };
      const fromMap = [[92011, 2], [92012, 2], ...want.slice(2)];
      expect(await rerun()).toEqual(fromMap);
      expect(await rerun()).toEqual(fromMap);
      expect(() => sharedCitesSql({ citers: 1.5, min: 2, text: 40 })).toThrow();
    } finally {
      await pg.query("delete from public.case_index_cites where cited_opinion_id = 92061");
      await pg.query("delete from public.case_index_opinions where cluster_id between 9201 and 9213");
      await pg.query("delete from public.case_index_citations where cluster_id between 9201 and 9213");
      await pg.query("delete from public.case_index_cases where cluster_id between 9201 and 9213");
    }
  });

  it("lets the store answer which opinions cite a case only when every slice of the file is loaded", async () => {
    // One of two slices is recorded: searches and reads answer, citing opinions do not.
    await pg.exec(finishTextSql("2026-09-30"));
    expect(await text.snapshot()).toMatchObject({ snapshotDate: "2026-09-30", opinions: 8, cites: 0 });
    expect(await text.search({ query: "duty mitigate" })).not.toBeNull();
    expect(await text.citing(1, { history: false })).toBeNull();
    // The second slice arrives: now the map counts.
    await pg.exec(sliceDoneSql(1, 2, "2026-09-30"));
    await pg.exec(finishTextSql("2026-09-30"));
    expect(await text.snapshot()).toMatchObject({ cites: 4 });
    expect((await text.citing(1, { history: false }))?.found).toBe(2);
    // Slices of another file's date do not count for this one.
    await pg.exec(finishTextSql("2026-12-31"));
    expect(await text.citing(1, { history: false })).toBeNull();
    expect(() => finishTextSql("soon")).toThrow();
    expect(() => sliceDoneSql(1.5, 2, "2026-09-30")).toThrow();
  });

  it("a restart empties the text and the record of slices", async () => {
    await pg.exec(RESTART_TEXT_SQL);
    const left = await pg.query<{ o: number; s: number }>("select (select count(*) from public.case_index_opinions)::int as o, (select count(*) from public.case_index_text_slices)::int as s");
    expect(left.rows[0]).toEqual({ o: 0, s: 0 });
  });
});
