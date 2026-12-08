import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { PostgresAttemptLimiter, serverQueryable, type Queryable } from "../src";
import { asAnon, asUser, createTestDb, createUser, MIGRATIONS_DIR, testSpectorDb, type TestPg } from "./harness";

/** Spector's sign-in attempt limits (migration 20261208100000): counted in Postgres, server-only. */

const MIGRATION = "20261208100000_auth_attempts.sql";
const USER = "0000ab11-0000-4000-8000-000000000001";
const hex = (c: string) => c.repeat(64);
const LIMIT = { max: 3, windowSeconds: 60 };

let pg: TestPg;
let q: Queryable;

beforeAll(async () => {
  pg = await createTestDb();
  await createUser(pg, USER, "limits@example.com");
  q = serverQueryable(testSpectorDb(pg));
}, 180_000);

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code,
  );
const ROLLBACK = Symbol("rollback");

describe("PostgresAttemptLimiter", () => {
  it("allows the limit in a window, refuses the next, and starts again in the next window", async () => {
    const limiter = new PostgresAttemptLimiter(q, { prune: () => false });
    const at = new Date("2026-12-08T10:00:05Z");
    const tries = [];
    for (let i = 0; i < 5; i++) tries.push(await limiter.tryAttempt(`password:ip:${hex("a")}`, LIMIT, at));
    expect(tries).toEqual([true, true, true, false, false]);
    expect(await limiter.tryAttempt(`password:ip:${hex("a")}`, LIMIT, new Date("2026-12-08T10:01:00Z"))).toBe(true);
    // Buckets are separate: another email, step or kind has its own count.
    expect(await limiter.tryAttempt(`password:email:${hex("a")}`, LIMIT, at)).toBe(true);
    expect(await limiter.tryAttempt(`code:ip:${hex("a")}`, LIMIT, at)).toBe(true);
    // A refused attempt is not counted: the row stops at the limit.
    const { rows } = await pg.query<{ attempts: number }>("select attempts from public.auth_attempt_counts where bucket = $1 order by window_start limit 1", [
      `password:ip:${hex("a")}`,
    ]);
    expect(rows[0]!.attempts).toBe(3);
  });

  it("interleaved attempts never pass the limit together", async () => {
    const limiter = new PostgresAttemptLimiter(q, { prune: () => false });
    const at = new Date("2026-12-08T11:00:00Z");
    const results = await Promise.all(Array.from({ length: 10 }, () => limiter.tryAttempt(`send:email:${hex("b")}`, LIMIT, at)));
    expect(results.filter(Boolean)).toHaveLength(3);
  });

  it("refuses a bucket that isn't a hashed step key, and a broken store throws (the caller refuses)", async () => {
    const limiter = new PostgresAttemptLimiter(q, { prune: () => false });
    await expect(limiter.tryAttempt("password:email:dana@example.com", LIMIT)).rejects.toThrow("bucket");
    await expect(limiter.tryAttempt(`password:phone:${hex("c")}`, LIMIT)).rejects.toThrow("bucket");
    await expect(limiter.tryAttempt(`Password:ip:${hex("c")}`, LIMIT)).rejects.toThrow("bucket");
    const broken = new PostgresAttemptLimiter({ query: async () => Promise.reject(new Error("connection refused")) });
    await expect(broken.tryAttempt(`code:ip:${hex("c")}`, LIMIT)).rejects.toThrow("connection refused");
  });

  it("gives back an attempt that turned out not to count, never below zero", async () => {
    const limiter = new PostgresAttemptLimiter(q, { prune: () => false });
    const at = new Date("2026-12-08T12:00:00Z");
    const bucket = `signin_code:email:${hex("1")}`;
    for (let i = 0; i < 3; i++) await limiter.tryAttempt(bucket, LIMIT, at);
    expect(await limiter.tryAttempt(bucket, LIMIT, at)).toBe(false);
    await limiter.refund(bucket, LIMIT, at);
    expect(await limiter.tryAttempt(bucket, LIMIT, at)).toBe(true);
    for (let i = 0; i < 5; i++) await limiter.refund(bucket, LIMIT, at);
    const { rows } = await pg.query<{ attempts: number }>("select attempts from public.auth_attempt_counts where bucket = $1", [bucket]);
    expect(rows[0]!.attempts).toBe(0);
  });

  it("clears a bucket in every window (wrong codes since the last code, when a new one is sent)", async () => {
    const limiter = new PostgresAttemptLimiter(q, { prune: () => false });
    const bucket = `reset_code:email:${hex("2")}`;
    const day = { max: 5, windowSeconds: 86_400 };
    for (let i = 0; i < 5; i++) await limiter.tryAttempt(bucket, day);
    expect(await limiter.tryAttempt(bucket, day)).toBe(false);
    await limiter.clear(bucket);
    expect(await limiter.tryAttempt(bucket, day)).toBe(true);
  });

  it("the table takes the newer kinds (20261208200000) and still only hashed buckets", async () => {
    const limiter = new PostgresAttemptLimiter(q, { prune: () => false });
    for (const kind of ["password:email_ip", "signin_send:email", "reset_send:email", "reset_code_day:email", "send:ip"]) {
      expect(await limiter.tryAttempt(`${kind}:${hex("3")}`, LIMIT), kind).toBe(true);
    }
    for (const bucket of ["password:email:dana@example.com", `password:phone:${hex("3")}`, `x:ip:${hex("3").slice(1)}`]) {
      expect(await code(pg.query("insert into public.auth_attempt_counts (bucket, window_start, attempts) values ($1, now(), 1)", [bucket])), bucket).toBe("23514");
    }
  });

  it("deletes windows that ended over a day ago when it prunes", async () => {
    const limiter = new PostgresAttemptLimiter(q, { prune: () => true });
    await new PostgresAttemptLimiter(q, { prune: () => false }).tryAttempt(`code:email:${hex("d")}`, LIMIT, new Date(Date.now() - 3 * 86_400_000));
    await limiter.tryAttempt(`code:email:${hex("e")}`, LIMIT);
    const { rows } = await pg.query("select 1 from public.auth_attempt_counts where bucket = $1", [`code:email:${hex("d")}`]);
    expect(rows).toEqual([]);
  });
});

describe("who can touch auth_attempt_counts", () => {
  const insert = `insert into public.auth_attempt_counts (bucket, window_start, attempts) values ('code:ip:${hex("f")}', now(), 0)`;

  it("row-level security is on and no policy names it", async () => {
    const { rows } = await pg.query<{ on: boolean }>("select relrowsecurity as on from pg_class where relname = 'auth_attempt_counts' and relkind = 'r'");
    expect(rows).toEqual([{ on: true }]);
    expect((await pg.query("select 1 from pg_policies where tablename = 'auth_attempt_counts'")).rows).toEqual([]);
  });

  it("a signed-in or anonymous person can neither read nor write it", async () => {
    expect((await pg.query("select * from public.auth_attempt_counts")).rows.length).toBeGreaterThan(0);
    expect(await asUser(pg, USER, (tx) => code(tx.query("select * from public.auth_attempt_counts")))).toBe("42501");
    expect(await asAnon(pg, (tx) => code(tx.query("select * from public.auth_attempt_counts")))).toBe("42501");
    expect(await asUser(pg, USER, (tx) => code(tx.query(insert)))).toBe("42501");
    expect(await asAnon(pg, (tx) => code(tx.query(insert)))).toBe("42501");
  });

  it("even if a grant came back, row-level security alone shows zero rows and refuses the insert", async () => {
    let result: unknown;
    await pg
      .transaction(async (tx) => {
        await tx.exec("grant select, insert on public.auth_attempt_counts to authenticated; set local role authenticated");
        const read = (await tx.query("select * from public.auth_attempt_counts")).rows.length;
        result = { read, insert: await code(tx.query(insert)) };
        throw ROLLBACK;
      })
      .catch((e: unknown) => {
        if (e !== ROLLBACK) throw e;
      });
    expect(result).toEqual({ read: 0, insert: "42501" });
  });

  it("the table holds no email or address, only hashed buckets", () => {
    for (const file of [MIGRATION, "20261208200000_auth_attempt_buckets.sql"]) {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
      expect(sql, file).toContain("[0-9a-f]{64}");
      expect(sql, file).not.toMatch(/\bemail\s+text\b|\bip\s+(text|inet)\b/i);
    }
  });
});
