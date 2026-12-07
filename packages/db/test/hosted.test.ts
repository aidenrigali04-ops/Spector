import { beforeAll, describe, expect, it } from "vitest";
import { hostedSql } from "../src/hosted";
import type { SpectorDb } from "../src/types";
import { assertDisposableTestDatabase, createTestDb, createUser, ON_REAL_POSTGRES, testSpectorDb, type TestPg } from "./harness";

/**
 * The `SpectorDb` contract, on whichever database the suite runs on: the local one over PGlite, or (with
 * SPECTOR_TEST_DATABASE_URL) the hosted one (`openHostedDb`) over real Postgres. Every other file in this folder
 * also goes through `testSpectorDb`, so the whole suite is the hosted database's proof on real Postgres.
 */

const USER = "0b5e0000-0000-4000-8000-0000000000a1";

let pg: TestPg;
let db: SpectorDb;

beforeAll(async () => {
  pg = await createTestDb();
  db = testSpectorDb(pg);
  await createUser(pg, USER, "contract@example.com");
}, 60_000);

describe("asMember", () => {
  it("runs as authenticated with auth.uid() the member, for its own transaction only", async () => {
    const inside = await db.asMember(USER, (q) =>
      q.query<{ uid: string; role: string }>("select auth.uid()::text as uid, current_user::text as role"),
    );
    expect(inside.rows[0]).toEqual({ uid: USER, role: "authenticated" });

    const after = await db.asServer((q) =>
      q.query<{ uid: string | null; role: string }>("select auth.uid()::text as uid, current_user::text as role"),
    );
    expect(after.rows[0]?.uid).toBeNull();
    expect(after.rows[0]?.role).not.toBe("authenticated");
  });

  it.runIf(ON_REAL_POSTGRES)("sets the claims as Supabase does: request.jwt.claims with sub and role", async () => {
    const r = await db.asMember(USER, (q) =>
      q.query<{ claims: { sub: string; role: string }; role: string }>(
        "select current_setting('request.jwt.claims', true)::jsonb as claims, current_setting('request.jwt.claim.role', true) as role",
      ),
    );
    expect(r.rows[0]).toEqual({ claims: { sub: USER, role: "authenticated" }, role: "authenticated" });
  });

  it("rolls back everything when the callback throws, and passes the error on", async () => {
    await expect(
      db.asMember(USER, async (q) => {
        await q.query("update public.profiles set display_name = 'Changed' where id = $1", [USER]);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const r = await db.asServer((q) => q.query<{ name: string }>("select display_name as name from public.profiles where id = $1", [USER]));
    expect(r.rows[0]?.name).toBe("contract");
  });

  it("refuses a row the policy hides with the server's own SQLSTATE", async () => {
    const err = await db
      .asMember(USER, (q) => q.query("insert into public.workspace_members (workspace_id, user_id, role) values (gen_random_uuid(), $1, 'owner')", [USER]))
      .catch((e: unknown) => e as { code?: string });
    expect(err).toMatchObject({ code: "42501" });
  });
});

describe("values read and written as the local database does", () => {
  it("int8 as a number, numeric as a string, jsonb from an object or a JSON string, uuid[] from an array", async () => {
    const r = await db.asServer((q) =>
      q.query<{ n: number; d: string; a: unknown; b: unknown; ids: string[]; written: number }>(
        "select count(*) as n, 1.50::numeric as d, $1::jsonb as a, $2::jsonb as b, $3::uuid[] as ids, 0 as written from public.profiles",
        [{ x: 1 }, JSON.stringify({ y: [2] }), [USER]],
      ),
    );
    expect(r.rows[0]).toEqual({ n: 1, d: "1.50", a: { x: 1 }, b: { y: [2] }, ids: [USER], written: 0 });
    expect(r.affectedRows ?? 0).toBe(0);
  });

  it("counts the rows a write changed", async () => {
    const r = await db.asServer((q) => q.query("update public.profiles set display_name = display_name where id = $1", [USER]));
    expect(r.affectedRows).toBe(1);
  });
});

describe("the hosted pool's settings", () => {
  const options = (url: string) => (hostedSql(url) as unknown as { options: { ssl: unknown; prepare: boolean; max: number } }).options;

  it("uses TLS for a hosted address and not for this computer, never prepared statements, a small pool", () => {
    expect(options("postgresql://u:p@db.example.com:6543/postgres")).toMatchObject({ ssl: "require", prepare: false, max: 3 });
    expect(options("postgresql://u:p@127.0.0.1:54322/postgres").ssl).toBe(false);
  });

  it("keeps the URL's own TLS settings: verify-full checks the server, disable turns TLS off", () => {
    expect(options("postgresql://u:p@db.example.com:6543/postgres?sslmode=verify-full").ssl).toBe("verify-full");
    expect(options("postgresql://u:p@db.example.com:6543/postgres?sslrootcert=system").ssl).toBe("verify-full");
    expect(options("postgresql://u:p@db.example.com:6543/postgres?sslmode=disable").ssl).toBe(false);
    expect(options("postgresql://u:p@127.0.0.1:54322/postgres?sslmode=require").ssl).toBe("require");
  });

  it("refuses an unreadable URL without echoing it", () => {
    expect(() => hostedSql("not a url secret-ish")).toThrow(/^The database URL could not be read/);
    expect(() => hostedSql("not a url secret-ish")).not.toThrow(/secret/);
  });
});

describe("the test database guard", () => {
  const local = "postgresql://postgres@127.0.0.1:54322/postgres";
  const remote = "postgresql://u:p@db.example.com:6543/postgres";

  it("allows a database on this machine", () => {
    expect(() => assertDisposableTestDatabase(local, {})).not.toThrow();
    expect(() => assertDisposableTestDatabase("postgresql://postgres@localhost/postgres", {})).not.toThrow();
  });

  it("refuses any other host unless it is marked throwaway, and never the app's own database", () => {
    expect(() => assertDisposableTestDatabase(remote, {})).toThrow(/SPECTOR_TEST_DATABASE_DESTRUCTIVE=yes/);
    expect(() => assertDisposableTestDatabase(remote, { SPECTOR_TEST_DATABASE_DESTRUCTIVE: "true" })).toThrow();
    expect(() => assertDisposableTestDatabase(remote, { SPECTOR_TEST_DATABASE_DESTRUCTIVE: "yes" })).not.toThrow();
    expect(() => assertDisposableTestDatabase(local, { SPECTOR_DATABASE_URL: local })).toThrow(/the app's database/);
    expect(() => assertDisposableTestDatabase(remote, { SPECTOR_DATABASE_URL: remote, SPECTOR_TEST_DATABASE_DESTRUCTIVE: "yes" })).toThrow(
      /the app's database/,
    );
  });

  it("never echoes the URL", () => {
    expect(() => assertDisposableTestDatabase("postgresql://u:hunter2@db.example.com/postgres", {})).not.toThrow(/hunter2/);
  });
});
