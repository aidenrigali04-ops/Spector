import type { Queryable } from "@spector/db";
import { describe, expect, it } from "vitest";
import { diskReport } from "./disk-state";

const GB = 1_000_000_000;

/** A database that answers the size query with `used`, or fails it. */
function sized(used: string | null | Error): Queryable & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async query<T>(sql: string) {
      asked.push(sql);
      if (used instanceof Error) throw used;
      return { rows: [{ used }] as T[] };
    },
  };
}

describe("diskReport", () => {
  it("asks for the database's size plus its write-ahead log", async () => {
    const q = sized(String(GB));
    await diskReport(q);
    expect(q.asked).toHaveLength(1);
    expect(q.asked[0]).toContain("pg_database_size(current_database())");
    expect(q.asked[0]).toContain("(select sum(size) from pg_ls_waldir())");
  });

  it("is ok under 80% of the disk and high from 80% on, 8 GB unless told otherwise", async () => {
    expect(await diskReport(sized(String(3.6 * GB)))).toEqual({ state: "ok", usedBytes: 3.6 * GB, limitBytes: 8 * GB });
    expect((await diskReport(sized(String(6.4 * GB - 1)))).state).toBe("ok");
    expect((await diskReport(sized(String(6.4 * GB)))).state).toBe("high");
    expect((await diskReport(sized(String(7 * GB)))).state).toBe("high");
    expect((await diskReport(sized(String(7 * GB)), 16)).state).toBe("ok");
    expect((await diskReport(sized(String(13 * GB)), 16)).state).toBe("high");
  });

  it("is unknown with no database, a failed query, an unreadable answer or a slow one", async () => {
    const unknown = { state: "unknown", usedBytes: null, limitBytes: 8 * GB };
    expect(await diskReport(null)).toEqual(unknown);
    expect(await diskReport(sized(new Error("permission denied for function pg_ls_waldir")))).toEqual(unknown);
    expect(await diskReport(sized(null))).toEqual(unknown);
    const never: Queryable = { query: () => new Promise(() => undefined) };
    expect(await diskReport(never, 8, 10)).toEqual(unknown);
  });
});
