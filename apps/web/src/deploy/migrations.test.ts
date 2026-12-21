import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { builtMigrations, findMigrationsDir, migrationVersions } from "./migrations";

const REPO = join(__dirname, "..", "..", "..", "..");

describe("the migrations a build expects", () => {
  it("are found from apps/web (dev and Vercel) and from the repo root (tests)", () => {
    const dir = join(REPO, "supabase", "migrations");
    expect(findMigrationsDir(join(REPO, "apps", "web"))).toBe(dir);
    expect(findMigrationsDir(REPO)).toBe(dir);
  });

  it("are every migration file's version, oldest first", () => {
    const dir = findMigrationsDir(REPO);
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const versions = migrationVersions(dir);
    expect(versions).toHaveLength(files.length);
    expect(versions.at(-1)).toBe(files.at(-1)!.split("_")[0]);
    expect(versions.every((v) => /^\d{14}$/.test(v))).toBe(true);
    expect([...versions].sort()).toEqual(versions);
  });

  it("are read back from the build, and are none when the build has none", () => {
    expect(builtMigrations("20261224003800,20261224003900")).toEqual(["20261224003800", "20261224003900"]);
    expect(builtMigrations("")).toBeNull();
    expect(builtMigrations(undefined)).toBeNull();
  });

  it("can't be found where there is no supabase/migrations", () => {
    expect(() => findMigrationsDir("/")).toThrow(/supabase\/migrations not found/);
  });
});
