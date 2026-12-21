import type { Queryable, SpectorDb } from "@spector/db";
import { describe, expect, it } from "vitest";
import { schemaReport } from "./schema-state";

/** A firm database whose migration history (the Supabase CLI's) holds `applied`, or none at all when null. */
function dbWith(applied: string[] | null): SpectorDb {
  const q: Queryable = {
    async query<T>(sql: string) {
      if (sql.includes("to_regclass")) return { rows: [{ cli: applied !== null, local: false }] as T[] };
      return { rows: (applied ?? []).map((version) => ({ version })) as T[] };
    },
  };
  return {
    asServer: (fn) => fn(q),
    asMember: () => Promise.reject(new Error("not as a member")),
    close: async () => undefined,
  };
}

const BUILD = ["20261224003800", "20261224003900", "20261224003910"];

describe("schemaReport", () => {
  it("is current when the database has every migration the build expects", async () => {
    expect(await schemaReport(Promise.resolve(dbWith([...BUILD, "20261204000000"])), BUILD)).toEqual({ state: "current", pending: [] });
  });

  it("is behind, naming what's missing, when a merged migration was never pushed", async () => {
    expect(await schemaReport(Promise.resolve(dbWith(["20261224003800"])), BUILD)).toEqual({
      state: "behind",
      pending: ["20261224003900", "20261224003910"],
    });
  });

  it("is not_configured on a server with no firm database", async () => {
    expect(await schemaReport(Promise.resolve(null), BUILD)).toEqual({ state: "not_configured", pending: [] });
  });

  it("is unknown when it can't tell: no history, a build without the list, a failed or slow database", async () => {
    expect((await schemaReport(Promise.resolve(dbWith(null)), BUILD)).state).toBe("unknown");
    expect((await schemaReport(Promise.resolve(dbWith(BUILD)), null)).state).toBe("unknown");
    expect((await schemaReport(Promise.reject(new Error("bad URL")), BUILD)).state).toBe("unknown");
    const failing: SpectorDb = { ...dbWith(BUILD), asServer: () => Promise.reject(new Error("connection refused")) };
    expect((await schemaReport(Promise.resolve(failing), BUILD)).state).toBe("unknown");
    const hanging: SpectorDb = { ...dbWith(BUILD), asServer: () => new Promise(() => undefined) };
    expect((await schemaReport(Promise.resolve(hanging), BUILD, 20)).state).toBe("unknown");
  });
});
