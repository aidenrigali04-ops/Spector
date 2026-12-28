import { beforeAll, describe, expect, it } from "vitest";
import {
  citationRow,
  clusterRow,
  columns,
  copyLine,
  DocketCourts,
  loadCaseIndex,
  parseCsv,
  readCopyLine,
  STAGE_TABLE,
  type CaseIndexSink,
  type WorkFile,
} from "../scripts/case-index-lib";
import { PostgresCaseIndex, serverQueryable } from "../src";
import { createTestDb, testSpectorDb, type TestPg } from "./harness";

/** The loader for the case index: CourtListener's CSV exports in, `case_index_*` rows out. */

/** Text handed over in pieces of `size` characters, so values and escapes are cut across pieces. */
async function* pieces(text: string, size: number): AsyncIterable<string> {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
}

async function rowsOf(text: string, size: number, names: string[]) {
  const rows: (string | null)[][] = [];
  const n = await parseCsv(pieces(text, size), (h) => columns(h, names), (r) => rows.push(r));
  expect(n).toBe(rows.length);
  return rows;
}

describe("parseCsv (a PostgreSQL CSV export)", () => {
  const CSV =
    'id,name,note,extra\n' +
    '"1","Doe v. Roe",,"x"\n' +
    '"2","He said \\"no\\", then left","line one\nline two, still","back\\\\slash"\n' +
    '"3","",,""\n';

  it("reads quoted values, escapes, new lines inside a value, an empty string and a NULL, however the text is cut", async () => {
    const expected = [
      ["1", "Doe v. Roe", null],
      ["2", 'He said "no", then left', "line one\nline two, still"],
      ["3", "", null],
    ];
    for (const size of [1, 2, 3, 7, 1000]) {
      expect(await rowsOf(CSV, size, ["id", "name", "note"]), `pieces of ${size}`).toEqual(expected);
    }
  });

  it("reads lines that end \\r\\n the same way, wherever the text is cut", async () => {
    const crlf = 'id,name,note\r\n"1","a",\r\n"2","b","c"\r\n';
    for (const size of [1, 2, 3, 5, 1000]) {
      expect(await rowsOf(crlf, size, ["id", "name", "note"]), `pieces of ${size}`).toEqual([
        ["1", "a", null],
        ["2", "b", "c"],
      ]);
    }
  });

  it("returns only the picked columns, in the order asked", async () => {
    expect(await rowsOf(CSV, 5, ["extra", "id"])).toEqual([
      ["x", "1"],
      ["back\\slash", "2"],
      ["", "3"],
    ]);
  });

  it("reads a last row with no new line after it, and refuses a file cut inside a value or missing a column", async () => {
    expect(await rowsOf('id,name\n"1","a"', 4, ["name"])).toEqual([["a"]]);
    await expect(rowsOf('id,name\n"1","a', 4, ["name"])).rejects.toThrow(/ends inside/);
    await expect(rowsOf(CSV, 4, ["court_id"])).rejects.toThrow(/layout has changed/);
  });
});

describe("rows", () => {
  it("keys a citation by its reporter's letters and digits, and drops one that cannot be looked up", () => {
    expect(citationRow(["347", "U.S.", "483", "105221"])).toEqual(["us", "347", "483", "105221", "U.S."]);
    expect(citationRow([" 29 ", "F. Supp. 2d", "657", "9"])).toEqual(["fsupp2d", "29", "657", "9", "F. Supp. 2d"]);
    for (const bad of [[null, "U.S.", "1", "1"], ["1", "", "1", "1"], ["1", "U.S.", null, "1"], ["1", "U.S.", "1", "x"]]) {
      expect(citationRow(bad)).toBeNull();
    }
  });

  it("names a case by its name, else its short name, else its full name, and keeps only a whole date", () => {
    expect(clusterRow(["7", "A v. B", "A", "Alpha v. Beta", "1990-01-02", "55"])).toEqual({ id: "7", name: "A v. B", dateFiled: "1990-01-02", docketId: 55 });
    expect(clusterRow(["7", "", "", "Alpha  v.\nBeta", "1990", null])).toEqual({ id: "7", name: "Alpha v. Beta", dateFiled: null, docketId: null });
    expect(clusterRow([null, "A", "", "", null, null])).toBeNull();
  });

  it("copy lines survive tabs, new lines and backslashes, and a NULL", () => {
    const values = ["a\tb", "c\nd\\e\r", null, ""];
    expect(readCopyLine(copyLine(values).slice(0, -1))).toEqual(values);
  });

  it("remembers the court of each wanted docket and no other", () => {
    const courts = new DocketCourts();
    courts.want(5);
    courts.want(70_000_001);
    courts.set(5, "scotus");
    courts.set(6, "ca9");
    courts.set(70_000_001, "nyed");
    expect([courts.courtOf(5), courts.courtOf(6), courts.courtOf(70_000_001), courts.courtOf(null), courts.courtOf(99_999_999)]).toEqual(["scotus", "", "nyed", "", ""]);
  });
});

describe("loadCaseIndex", () => {
  let pg: TestPg;

  /** A sink over the test database: COPY lines become inserts. */
  const sink = (): CaseIndexSink => ({
    exec: async (sql) => {
      await pg.exec(sql);
    },
    copy: async (table, cols) => {
      let text = "";
      return {
        write: (lines) => {
          text += lines;
        },
        flush: async () => undefined,
        close: async () => {
          for (const line of text.split("\n")) {
            if (!line) continue;
            await pg.query(`insert into ${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, readCopyLine(line));
          }
        },
      };
    },
    count: async (table) => Number((await pg.query<{ n: string }>(`select count(*)::text as n from ${table}`)).rows[0]!.n),
  });

  /** The work file in memory, read back as lines like the real one. */
  const lineWork = (): WorkFile => {
    let text = "";
    return {
      write: (line) => {
        text += line;
      },
      flush: async () => undefined,
      close: async () => undefined,
      lines: async function* () {
        for (const line of text.split("\n")) yield line;
      },
    };
  };

  const CLUSTERS =
    "id,date_filed,case_name_short,case_name,case_name_full,docket_id,headnotes\n" +
    '"105221","1954-05-17","Brown","Brown v. Board of Education","Brown et al. v. Board of Education of Topeka","84657","<p>Long\ntext, with \\"quotes\\"</p>"\n' +
    '"77","2014-03-04","","Doe v. Roe","","900",""\n' +
    '"78",,"","","Nameless, In re",,""\n';
  const DOCKETS = 'id,court_id,case_name\n"84657","scotus","Brown"\n"900","ny","Doe"\n"901","ca9","Unrelated"\n';
  const CITATIONS =
    "id,volume,reporter,page,type,cluster_id\n" +
    '"1","347","U.S.","483","1","105221"\n' +
    '"2","74","S. Ct.","686","1","105221"\n' +
    '"3","347","U. S.","483","1","105221"\n' +
    '"4","123","N.Y.2d","45","2","77"\n' +
    '"5","9","F.3d","9","1","4040404"\n' +
    '"6",,"F.3d","9","1","77"\n';
  const files = (size: number) => ({
    clusters: () => pieces(CLUSTERS, size),
    dockets: () => pieces(DOCKETS, size),
    citations: () => pieces(CITATIONS, size),
  });

  beforeAll(async () => {
    pg = await createTestDb();
  }, 180_000);

  it("loads cases with their courts and citations once each, drops citations of cases it does not hold, and answers look-ups", async () => {
    const log: string[] = [];
    const result = await loadCaseIndex(files(11), sink(), lineWork(), "2026-09-30", (l) => log.push(l));
    expect(result).toEqual({ cases: 3, citations: 3, read: { clusters: 3, dockets: 3, citations: 6 } });
    expect(log.at(-1)).toMatch(/3 cases, 3 citations, snapshot 2026-09-30/);

    const index = new PostgresCaseIndex(serverQueryable(testSpectorDb(pg)));
    expect(await index.snapshot()).toMatchObject({ snapshotDate: "2026-09-30", cases: 3, citations: 3 });
    const [brown, doe, orphan] = (await index.lookup([
      { reporter: "U.S.", volume: "347", page: "483" },
      { reporter: "N.Y.2d", volume: "123", page: "45" },
      { reporter: "F.3d", volume: "9", page: "9" },
    ]))!;
    expect(brown).toEqual([
      { clusterId: 105221, caseName: "Brown v. Board of Education", dateFiled: "1954-05-17", courtId: "scotus", citations: ["74 S. Ct. 686", "347 U.S. 483"] },
    ]);
    expect(doe).toMatchObject([{ clusterId: 77, courtId: "ny", dateFiled: "2014-03-04" }]);
    expect(orphan).toEqual([]);
    const nameless = await pg.query<{ case_name: string; court_id: string }>("select case_name, court_id from public.case_index_cases where cluster_id = 78");
    expect(nameless.rows).toEqual([{ case_name: "Nameless, In re", court_id: "" }]);
  });

  it("a second load replaces the first, and leaves no staging table behind", async () => {
    const smaller = { ...files(1000), citations: () => pieces('id,volume,reporter,page,type,cluster_id\n"4","123","N.Y.2d","45","2","77"\n', 9) };
    const result = await loadCaseIndex(smaller, sink(), lineWork(), "2026-12-31");
    expect(result).toMatchObject({ cases: 3, citations: 1 });
    const index = new PostgresCaseIndex(serverQueryable(testSpectorDb(pg)));
    expect(await index.snapshot()).toMatchObject({ snapshotDate: "2026-12-31", citations: 1 });
    expect((await index.lookup([{ reporter: "U.S.", volume: "347", page: "483" }]))![0]).toEqual([]);
    expect((await pg.query("select 1 from pg_class where relname = $1", [STAGE_TABLE])).rows).toEqual([]);
  });

  it("a load that fails part-way leaves the index answering nothing, never half of it", async () => {
    const broken = { ...files(1000), citations: () => pieces("id,volume,page\n", 5) };
    await expect(loadCaseIndex(broken, sink(), lineWork(), "2027-03-31")).rejects.toThrow(/layout has changed/);
    const index = new PostgresCaseIndex(serverQueryable(testSpectorDb(pg)));
    expect(await index.lookup([{ reporter: "N.Y.2d", volume: "123", page: "45" }])).toBeNull();
    await expect(loadCaseIndex(files(1000), sink(), lineWork(), "not-a-date")).rejects.toThrow(/YYYY-MM-DD/);
  });
});
