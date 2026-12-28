import { beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_LIMIT_BYTES,
  GB,
  GUARD_SQL,
  guardDecision,
  IdSet,
  insertBatches,
  newPushState,
  prepareCaseIndex,
  PUSH_TABLES,
  pushCaseIndex,
  PushStopped,
  readCount,
  readGuard,
  resumeState,
  sqlLiteral,
  valuesRow,
  type Batch,
  type PushOptions,
  type PushState,
  type RunResult,
} from "../scripts/case-index-hosted";
import { copyLine, type WorkFile } from "../scripts/case-index-lib";
import { PostgresCaseIndex, serverQueryable } from "../src";
import { createTestDb, testSpectorDb, type TestPg } from "./harness";

/** The hosted load of the case index: prepared files, insert batches, the disk guard and resuming. No test starts a program. */

const [CASES, CITATIONS] = PUSH_TABLES as [(typeof PUSH_TABLES)[number], (typeof PUSH_TABLES)[number]];

async function* linesOf(text: string): AsyncIterable<string> {
  for (const line of text.split("\n")) yield line;
}
async function all(batches: AsyncIterable<Batch>): Promise<Batch[]> {
  const out: Batch[] = [];
  for await (const b of batches) out.push(b);
  return out;
}

/** A file in memory. */
function memFile(): WorkFile & { text: () => string } {
  let text = "";
  return {
    write: (line) => {
      text += line;
    },
    flush: async () => undefined,
    close: async () => undefined,
    lines: () => linesOf(text),
    text: () => text,
  };
}

const ok = (out = ""): RunResult => ({ code: 0, out });
const guardOk = (used = 4 * GB, ro = "off") => ok(`[\n  {\n    "used": "${used}",\n    "ro": "${ro}"\n  }\n]`);

describe("prepareCaseIndex", () => {
  it("writes the cases with their courts and only the citations of cases it holds", async () => {
    async function* whole(text: string) {
      yield text;
    }
    const cases = memFile();
    const citations = memFile();
    const result = await prepareCaseIndex(
      {
        clusters: () => whole('id,date_filed,case_name,case_name_short,case_name_full,docket_id\n"7","2014-03-04","Doe v. Roe","","","900"\n"8",,"","","In re X",\n'),
        dockets: () => whole('id,court_id\n"900","ny"\n"901","ca9"\n'),
        citations: () =>
          whole('id,volume,reporter,page,cluster_id\n"1","123","N.Y.2d","45","7"\n"2","9","F.3d","9","4040404"\n"3","123","N.Y.2d","45","7"\n'),
      },
      memFile(),
      { cases, citations },
    );
    expect(cases.text()).toBe("7\tDoe v. Roe\t2014-03-04\tny\n8\tIn re X\t\\N\t\n");
    expect(citations.text()).toBe("ny2d\t123\t45\t7\tN.Y.2d\nny2d\t123\t45\t7\tN.Y.2d\n");
    expect(result).toMatchObject({ cases: 2, citations: 2, orphans: 1 });
  });

  it("IdSet holds what was added, however large", () => {
    const set = new IdSet();
    for (const id of [0, 7, 8, 9_000_001, 5_000_000_000]) set.add(id);
    for (const id of [0, 7, 8, 9_000_001, 5_000_000_000]) expect(set.has(id), String(id)).toBe(true);
    for (const id of [1, 9, 9_000_000, 5_000_000_001, 9_000_000_000]) expect(set.has(id), String(id)).toBe(false);
  });
});

describe("insert batches", () => {
  it("quotes text, doubles a quote, leaves a backslash alone, and never lets text through as a number", () => {
    expect(sqlLiteral(null)).toBe("null");
    expect(sqlLiteral("O'Brien v. \\State")).toBe("'O''Brien v. \\State'");
    expect(sqlLiteral("'); drop table x; --")).toBe("'''); drop table x; --'");
    expect(sqlLiteral("105221", true)).toBe("105221");
    expect(() => sqlLiteral("1; drop table x", true)).toThrow(/whole number/);
    expect(() => sqlLiteral("", true)).toThrow(/whole number/);
    expect(() => sqlLiteral("a\0b")).toThrow(/NUL/);
  });

  it("turns a COPY line into a row, with its escapes undone and a NULL as null", () => {
    expect(valuesRow(copyLine(["7", "a\tb\nc\\d", null, ""]).slice(0, -1), CASES)).toBe("(7,'a\tb\nc\\d',null,'')");
    expect(() => valuesRow("7\tname", CASES)).toThrow(/2 values, not 4/);
  });

  it("cuts statements no larger than the limit, the same way every time, and loses no row", async () => {
    const text = Array.from({ length: 50 }, (_, i) => copyLine([String(i), `Case ${i}`, null, "ca9"])).join("");
    const batches = await all(insertBatches(linesOf(text), CASES, 400));
    expect(batches.length).toBeGreaterThan(3);
    expect(batches.map((b) => b.index)).toEqual(batches.map((_, i) => i));
    expect(batches.reduce((n, b) => n + b.rows, 0)).toBe(50);
    for (const b of batches) {
      expect(Buffer.byteLength(b.sql)).toBeLessThanOrEqual(400);
      expect(b.sql.startsWith("insert into public.case_index_cases (cluster_id,case_name,date_filed,court_id) values\n(")).toBe(true);
      expect(b.sql.endsWith("on conflict do nothing")).toBe(true);
    }
    expect(await all(insertBatches(linesOf(text), CASES, 400))).toEqual(batches);
    // A row larger than the limit goes alone.
    expect((await all(insertBatches(linesOf(text), CASES, 10))).length).toBe(50);
    expect(await all(insertBatches(linesOf(""), CASES))).toEqual([]);
  });
});

describe("the guard", () => {
  it("reads the size and the read-only setting from what the CLI prints, a number bare or in quotes", () => {
    expect(readGuard(guardOk(5 * GB))).toEqual({ usedBytes: 5 * GB, readOnly: false });
    expect(readGuard(ok('[{"used": 123, "ro": "on"}]'))).toEqual({ usedBytes: 123, readOnly: true });
    expect(readGuard({ code: 1, out: '[{"used": "123", "ro": "off"}]' })).toBeNull();
    expect(readGuard(ok("unexpected status 544"))).toBeNull();
    expect(readGuard(ok('[{"used": null, "ro": "off"}]'))).toBeNull();
    expect(readCount(ok('[{"n": "10174551"}]'))).toBe(10174551);
    expect(readCount(ok("[]"))).toBeNull();
  });

  it("stops for a read-only database, a size over the limit, or two failed readings in a row", () => {
    expect(guardDecision({ usedBytes: 4 * GB, readOnly: false }, 0, DEFAULT_LIMIT_BYTES)).toEqual({ stop: null, failures: 0 });
    expect(guardDecision({ usedBytes: 6 * GB, readOnly: false }, 0, DEFAULT_LIMIT_BYTES).stop).toBeNull();
    expect(guardDecision({ usedBytes: 6 * GB + 1, readOnly: false }, 0, DEFAULT_LIMIT_BYTES).stop).toMatch(/6\.00 GB, over the limit of 6\.00 GB/);
    expect(guardDecision({ usedBytes: 1, readOnly: true }, 0, DEFAULT_LIMIT_BYTES).stop).toMatch(/read-only/);
    expect(guardDecision(null, 0, DEFAULT_LIMIT_BYTES)).toEqual({ stop: null, failures: 1 });
    expect(guardDecision(null, 1, DEFAULT_LIMIT_BYTES).stop).toMatch(/twice in a row/);
    // A good reading clears an earlier failure.
    expect(guardDecision({ usedBytes: 1, readOnly: false }, 1, DEFAULT_LIMIT_BYTES)).toEqual({ stop: null, failures: 0 });
  });
});

describe("the state file", () => {
  it("starts new with none saved, goes on from a saved one, and refuses one for another load", () => {
    expect(resumeState(null, "2026-09-30", 100)).toEqual(newPushState("2026-09-30", 100));
    const saved: PushState = { date: "2026-09-30", batchBytes: 100, emptied: true, sent: { cases: 4, citations: 0 }, finished: false };
    expect(resumeState(JSON.stringify(saved), "2026-09-30", 100)).toEqual(saved);
    expect(() => resumeState(JSON.stringify(saved), "2026-12-31", 100)).toThrow(/snapshot 2026-09-30, not 2026-12-31/);
    expect(() => resumeState(JSON.stringify(saved), "2026-09-30", 200)).toThrow(/same size/);
    expect(() => resumeState("{", "2026-09-30", 100)).toThrow(/cannot be read/);
    expect(() => resumeState('{"date":"2026-09-30"}', "2026-09-30", 100)).toThrow(/not a push's/);
  });
});

describe("pushCaseIndex", () => {
  const CASE_LINES = Array.from({ length: 9 }, (_, i) => copyLine([String(i + 1), `Case ${i + 1}`, "2001-02-03", "ca9"])).join("");
  const CITE_LINES = Array.from({ length: 9 }, (_, i) => copyLine(["f3d", String(i + 1), "10", String(i + 1), "F.3d"])).join("");
  const BATCH = 200;

  /** A push over a fake database: `answer` may fail a statement; everything sent is kept, and every save and sleep. */
  function harness(answer: (sql: string, nth: number) => RunResult | undefined = () => undefined, state = newPushState("2026-09-30", BATCH)) {
    const sent: string[] = [];
    const saves: PushState[] = [];
    const sleeps: number[] = [];
    const options: PushOptions = {
      date: "2026-09-30",
      state,
      lines: (key) => linesOf(key === "cases" ? CASE_LINES : CITE_LINES),
      run: async (sql) => {
        sent.push(sql);
        const forced = answer(sql, sent.length);
        if (forced) return forced;
        if (sql === GUARD_SQL) return guardOk();
        if (sql.startsWith("select count(*)")) return ok(`[{"n": "9"}]`);
        return ok();
      },
      save: (s) => {
        saves.push(structuredClone(s));
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      pauseMs: 25_000,
      retryMs: 10,
    };
    const statements = () => sent.filter((s) => s !== GUARD_SQL);
    return { options, sent, saves, sleeps, statements };
  }

  it("deletes the snapshot row first, sends one batch at a time with the guard before each and a pause after, and writes the row last", async () => {
    const h = harness();
    expect(await pushCaseIndex(h.options)).toEqual({ cases: 9, citations: 9 });
    const statements = h.statements();
    expect(statements[0]).toBe("delete from public.case_index_snapshots");
    expect(statements[1]).toBe("truncate public.case_index_cases, public.case_index_citations");
    const inserts = statements.filter((s) => s.startsWith("insert into public.case_index_c"));
    expect(inserts.length).toBeGreaterThan(4);
    // The two counts are separate statements, and the snapshot row follows them with their numbers.
    expect(statements.slice(-3)).toEqual([
      "select count(*)::text as n from public.case_index_cases",
      "select count(*)::text as n from public.case_index_citations",
      "insert into public.case_index_snapshots (snapshot_date, cases, citations) values ('2026-09-30', 9, 9)",
    ]);
    // The guard is read before every statement.
    h.sent.forEach((sql, i) => {
      if (sql !== GUARD_SQL) expect(h.sent[i - 1], `before statement ${i}`).toBe(GUARD_SQL);
    });
    expect(h.sleeps).toEqual(inserts.map(() => 25_000));
    expect(h.saves.at(-1)).toMatchObject({ finished: true, emptied: true });
    expect(h.saves.at(-1)!.sent.cases + h.saves.at(-1)!.sent.citations).toBe(inserts.length);
  });

  it("stops before sending anything more when the database is read-only or over the limit, and resumes where it was", async () => {
    // The guard passes six times (two to empty, four batches), then reports a full disk.
    let guards = 0;
    const h = harness((sql) => (sql === GUARD_SQL && ++guards > 6 ? guardOk(7 * GB) : undefined));
    await expect(pushCaseIndex(h.options)).rejects.toThrow(PushStopped);
    await expect(pushCaseIndex(harness((sql) => (sql === GUARD_SQL ? guardOk(1, "on") : undefined)).options)).rejects.toThrow(/read-only/);
    const firstInserts = h.statements().filter((s) => s.startsWith("insert into"));
    expect(firstInserts.length).toBe(4);
    expect(h.sent.at(-1)).toBe(GUARD_SQL);
    const saved = h.saves.at(-1)!;
    expect(saved.finished).toBe(false);
    expect(saved.sent.cases + saved.sent.citations).toBe(4);

    const again = harness(undefined, resumeState(JSON.stringify(saved), "2026-09-30", BATCH));
    await pushCaseIndex(again.options);
    const rest = again.statements();
    // Not emptied again: the rows already sent stay.
    expect(rest.some((s) => s.startsWith("truncate"))).toBe(false);
    expect(rest[0]).toBe("delete from public.case_index_snapshots");
    const whole = harness();
    await pushCaseIndex(whole.options);
    const allInserts = whole.statements().filter((s) => s.startsWith("insert into public.case_index_c"));
    expect([...firstInserts, ...rest.filter((s) => s.startsWith("insert into public.case_index_c"))]).toEqual(allInserts);
  });

  it("reads the guard again after one failed reading, and stops after two in a row", async () => {
    const once = harness((sql, nth) => (sql === GUARD_SQL && nth === 1 ? { code: 1, out: "timeout" } : undefined));
    await pushCaseIndex(once.options);
    expect(once.sent.slice(0, 3)).toEqual([GUARD_SQL, GUARD_SQL, "delete from public.case_index_snapshots"]);

    const twice = harness((sql) => (sql === GUARD_SQL ? { code: 1, out: "timeout" } : undefined));
    await expect(pushCaseIndex(twice.options)).rejects.toThrow(/twice in a row/);
    expect(twice.sent).toEqual([GUARD_SQL, GUARD_SQL]);
  });

  it("tries a failed batch again, and stops when it keeps failing without marking it sent", async () => {
    let failed = false;
    const flaky = harness((sql) => {
      if (sql.startsWith("insert into public.case_index_cases") && !failed) {
        failed = true;
        return { code: 1, out: "connection reset" };
      }
      return undefined;
    });
    await pushCaseIndex(flaky.options);
    const inserts = flaky.statements().filter((s) => s.startsWith("insert into public.case_index_cases"));
    expect(inserts[0]).toBe(inserts[1]);

    const dead = harness((sql) => (sql.startsWith("insert into public.case_index_cases") ? { code: 1, out: "statement too\nlarge" } : undefined));
    await expect(pushCaseIndex({ ...dead.options, attempts: 3 })).rejects.toThrow(/batch 0 of cases failed 3 times: statement too large/);
    expect(dead.saves.at(-1)!.sent).toEqual({ cases: 0, citations: 0 });
  });

  it("writes no snapshot row when a count cannot be read or the index is empty, and refuses a finished push", async () => {
    const unread = harness((sql) => (sql.startsWith("select count(*)") ? ok("[]") : undefined));
    await expect(pushCaseIndex(unread.options)).rejects.toThrow(/could not be read/);
    const empty = harness((sql) => (sql.startsWith("select count(*)") ? ok('[{"n": "0"}]') : undefined));
    await expect(pushCaseIndex(empty.options)).rejects.toThrow(/empty after the push/);
    for (const h of [unread, empty]) expect(h.sent.some((s) => s.startsWith("insert into public.case_index_snapshots"))).toBe(false);
    await expect(pushCaseIndex(harness(undefined, { ...newPushState("2026-09-30", BATCH), finished: true }).options)).rejects.toThrow(/finished/);
  });

  it("writes no snapshot row when the tables hold fewer rows than the files (a state file over emptied tables)", async () => {
    const partial = harness((sql) => (sql.startsWith("select count(*)") ? ok('[{"n": "5"}]') : undefined));
    await expect(pushCaseIndex(partial.options)).rejects.toThrow(/holds 5 rows, but the prepared file has/);
    expect(partial.sent.some((s) => s.startsWith("insert into public.case_index_snapshots"))).toBe(false);
  });

  describe("against a database", () => {
    let pg: TestPg;
    beforeAll(async () => {
      pg = await createTestDb();
    }, 180_000);

    it("the statements load names with quotes, backslashes, tabs and new lines as they are, and the index answers", async () => {
      const name = "O'Brien v. \\State\t(\"the\nBoard\"); drop table x; --";
      const state = newPushState("2026-09-30", 300);
      await pushCaseIndex({
        date: "2026-09-30",
        state,
        lines: (key) =>
          linesOf(
            key === "cases"
              ? copyLine(["7", name, "2014-03-04", "ny"]) + copyLine(["8", "In re X", null, ""])
              : copyLine(["ny2d", "123", "45", "7", "N.Y.2d"]) + copyLine(["ny2d", "123", "45", "7", "N.Y.2d"]),
          ),
        run: async (sql) => {
          if (sql === GUARD_SQL) return guardOk();
          try {
            const rows = sql.startsWith("select") ? (await pg.query(sql)).rows : (await pg.exec(sql), []);
            return ok(JSON.stringify(rows));
          } catch (err) {
            return { code: 1, out: String(err) };
          }
        },
        save: () => undefined,
        sleep: async () => undefined,
        attempts: 1,
      });
      expect((await pg.query<{ case_name: string }>("select case_name from public.case_index_cases where cluster_id = 7")).rows[0]!.case_name).toBe(name);
      expect((await pg.query("select cases::int as cases, citations::int as citations, snapshot_date::text as d from public.case_index_snapshots")).rows).toEqual([
        { cases: 2, citations: 1, d: "2026-09-30" },
      ]);
      const index = new PostgresCaseIndex(serverQueryable(testSpectorDb(pg)));
      expect(await index.lookup([{ reporter: "N.Y.2d", volume: "123", page: "45" }])).toMatchObject([[{ clusterId: 7, courtId: "ny" }]]);
    });
  });
});
