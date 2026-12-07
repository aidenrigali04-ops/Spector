import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { Constants } from "../src";
import { createTestDb } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
}, 60_000);

describe("generated types", () => {
  it("match every enum in the migrations (run pnpm db:types after a migration)", async () => {
    const { rows } = await db.query<{ name: string; value: string }>(`
      select t.typname as name, e.enumlabel as value
      from pg_type t
      join pg_enum e on e.enumtypid = t.oid
      join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public'
      order by t.typname, e.enumsortorder`);
    const live: Record<string, string[]> = {};
    for (const r of rows) (live[r.name] ??= []).push(r.value);
    expect(Constants.public.Enums).toEqual(live);
  });
});
