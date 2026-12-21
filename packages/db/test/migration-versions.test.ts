import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MIGRATIONS_DIR } from "./harness";

/*
 * The hosted database keys its migration table by version, the digits before the first underscore, so two files with
 * the same version can't both apply there. Two branches each took 20261224003600 and both merged (2026-12-20); the
 * second was renamed. This keeps it from happening again unseen.
 */
describe("migration files", () => {
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql"));

  it("are named version_name.sql, with a 14-digit version", () => {
    expect(files.filter((f) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(f))).toEqual([]);
  });

  it("each have a version no other file has", () => {
    const seen = new Map<string, string[]>();
    for (const f of files) {
      const v = f.slice(0, f.indexOf("_"));
      seen.set(v, [...(seen.get(v) ?? []), f]);
    }
    expect([...seen.values()].filter((names) => names.length > 1)).toEqual([]);
  });
});
