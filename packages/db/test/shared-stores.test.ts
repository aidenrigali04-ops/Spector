import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  PostgresDailyRunCounter,
  PostgresSourceCache,
  PostgresSpendLedger,
  RESERVE_SQL,
  RESET_SQL,
  serverQueryable,
  SETTLE_SQL,
  SOURCE_CACHE_MAX_VALUE_BYTES,
  type Queryable,
  type SpendRefusalReason,
} from "../src";
import { asAnon, asUser, createTestDb, createUser, MIGRATIONS_DIR, testSpectorDb } from "./harness";

/**
 * The shared stores (migration 20261207300000): the spend ledger, the daily run count and the source cache in
 * Postgres. PGlite has one connection, so concurrency is shown by construction (every rule is one statement,
 * checked here by counting statements) and by interleaved calls; it is not a two-connection race.
 */

const MIGRATION = "20261207300000_shared_stores.sql";
const TABLES = ["spend_ledgers", "spend_entries", "daily_run_counts", "source_cache"] as const;
const USER = "0000ee11-0000-4000-8000-000000000001";
const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku|fable|mythos/i;
const RESET = { SPEND_RESET_CONFIRMED: "yes" };
const tokens = { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 };

let pg: PGlite;
let q: Queryable;

beforeAll(async () => {
  pg = await createTestDb();
  await createUser(pg, USER, "stores@example.com");
  q = serverQueryable(testSpectorDb(pg));
}, 180_000);

class Refused extends Error {
  constructor(
    readonly reason: SpendRefusalReason,
    detail: string,
  ) {
    super(detail);
  }
}
const refuse = (reason: SpendRefusalReason, detail: string) => new Refused(reason, detail);
let scopes = 0;
const newScope = () => `t${++scopes}`;

/** A ledger on its own scope, created by the confirmed reset with `storedCap`. */
async function ledger(envCap: number | null, storedCap = 1000, extra: { now?: () => number; staleAfterMs?: number; scope?: string } = {}) {
  const scope = extra.scope ?? newScope();
  const l = new PostgresSpendLedger(q, { envCapUsd: envCap, refuse, scope, ...extra });
  await new PostgresSpendLedger(q, { envCapUsd: null, refuse, scope }).reset(RESET, { capUsd: storedCap });
  return l;
}

const reason = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e instanceof Refused ? e.reason : `other: ${(e as Error).message}`),
  );
const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code,
  );
const counting = (inner: Queryable) => {
  const sql: string[] = [];
  return {
    sql,
    q: {
      query<T>(text: string, params?: unknown[]) {
        sql.push(text);
        return inner.query<T>(text, params);
      },
    } satisfies Queryable,
  };
};
const ROLLBACK = Symbol("rollback");
const broken: Queryable = {
  query: async () => {
    throw new Error("connection refused");
  },
};

const INSERTS: Record<(typeof TABLES)[number], string> = {
  spend_ledgers: "insert into public.spend_ledgers (scope, cap_usd) values ('mine', 1000000)",
  spend_entries: "insert into public.spend_entries (id, scope, key, worst_usd, usd, state, reserved_at_ms) values (gen_random_uuid(), 'rls', 'top', 0, 0, 'settled', 0)",
  daily_run_counts: "insert into public.daily_run_counts (scope, day, runs) values ('global', current_date, 0)",
  source_cache: `insert into public.source_cache (key_hash, value) values ('${"a".repeat(64)}', '1')`,
};

describe("who can touch the shared tables", () => {
  it("row-level security is on for every one", async () => {
    const { rows } = await pg.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relname = any($1) and relkind = 'r'",
      [[...TABLES]],
    );
    expect(rows.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it("no policy names them", async () => {
    const { rows } = await pg.query("select policyname from pg_policies where tablename = any($1)", [[...TABLES]]);
    expect(rows).toEqual([]);
  });

  it("a signed-in or anonymous person can neither read nor insert a row, in any of them", async () => {
    await new PostgresSpendLedger(q, { envCapUsd: 5, refuse, scope: "rls" }).reset(RESET, { capUsd: 5 });
    await new PostgresSpendLedger(q, { envCapUsd: 5, refuse, scope: "rls" }).reserve("top", 1);
    await new PostgresDailyRunCounter(q, { cap: 5, scope: "rls" }).tryStart(new Date());
    await new PostgresSourceCache(q, { schema: "test" }).set("rls", { a: 1 });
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

  it("the migration names no vendor or model", () => {
    expect(readFileSync(join(MIGRATIONS_DIR, MIGRATION), "utf8")).not.toMatch(PROVIDER_TERMS);
  });
});

describe("PostgresSpendLedger: the hard stop", () => {
  it("refuses every call when the env cap is unset, without reading the store", async () => {
    const l = new PostgresSpendLedger(broken, { envCapUsd: null, refuse, scope: "global" });
    expect(await reason(l.reserve("top", 0.01))).toBe("no_cap");
  });

  it("refuses every call until the confirmed reset creates the ledger, and never creates it itself", async () => {
    const scope = newScope();
    const l = new PostgresSpendLedger(q, { envCapUsd: 10, refuse, scope });
    const err = await l.reserve("top", 0.01).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Refused);
    expect((err as Refused).reason).toBe("ledger_unavailable");
    expect((err as Error).message).toMatch(/SPEND_RESET_CONFIRMED=yes/);
    const s = await l.status();
    expect(s.initialized).toBe(false);
    expect(s.capUsd).toBeNull();
    expect((await pg.query("select 1 from public.spend_ledgers where scope = $1", [scope])).rows).toEqual([]);
  });

  it("only the confirmed reset creates it, and it needs a cap to do so", async () => {
    const scope = newScope();
    const l = new PostgresSpendLedger(q, { envCapUsd: 10, refuse, scope });
    await expect(l.reset({}, { capUsd: 5 })).rejects.toThrow(/SPEND_RESET_CONFIRMED=yes/);
    await expect(l.reset(RESET)).rejects.toThrow(/needs a cap/);
    await expect(l.reset(RESET, { capUsd: 0 })).rejects.toThrow(/positive/);
    await l.reset(RESET, { capUsd: 5 });
    const s = await l.status();
    expect(s.initialized).toBe(true);
    expect(s.storedCapUsd).toBe(5);
    expect(s.history.map((h) => h.event)).toEqual(["created"]);
  });

  it("refuses the reservation that would pass the cap and keeps the earlier ones", async () => {
    const l = await ledger(1);
    await l.reserve("top", 0.6);
    expect(await reason(l.reserve("top", 0.5))).toBe("cap_reached");
    await l.reserve("mid", 0.4); // exactly at the cap is allowed, as in the file ledger
    expect(await reason(l.reserve("small", 0.000001))).toBe("cap_reached");
    const s = await l.status();
    expect(s.reservedUsd).toBeCloseTo(1, 9);
    expect(s.remainingUsd).toBe(0);
  });

  it("the env cap can only lower the stored cap", async () => {
    const low = await ledger(100, 5);
    expect((await low.status()).capUsd).toBe(5);
    expect(await reason(low.reserve("top", 6))).toBe("cap_reached");
    const lower = await ledger(1, 100);
    expect((await lower.status()).capUsd).toBe(1);
    expect(await reason(lower.reserve("top", 2))).toBe("cap_reached");
  });

  it("a reservation is one statement, and interleaved callers never overshoot the cap together", async () => {
    const scope = newScope();
    await ledger(1, 1000, { scope });
    const c = counting(q);
    const l = new PostgresSpendLedger(c.q, { envCapUsd: 1, refuse, scope });
    await l.reserve("top", 0.1);
    expect(c.sql).toHaveLength(1);
    const results = await Promise.all(Array.from({ length: 20 }, () => reason(l.reserve("top", 0.1))));
    expect(results.filter((r) => r === "ok")).toHaveLength(9);
    expect(results.filter((r) => r === "cap_reached")).toHaveLength(11);
    expect((await l.status()).reservedUsd).toBeCloseTo(1, 9);
  });

  it("two ledgers on one scope share one total (every instance sees the same money)", async () => {
    const scope = newScope();
    const a = await ledger(1, 1000, { scope });
    const b = new PostgresSpendLedger(q, { envCapUsd: 1, refuse, scope });
    await a.reserve("top", 0.7);
    expect(await reason(b.reserve("top", 0.7))).toBe("cap_reached");
  });
});

describe("PostgresSpendLedger: settle and release", () => {
  it("settling replaces the reservation with the actual cost, and settling again changes nothing", async () => {
    const l = await ledger(5);
    const r = await l.reserve("top", 2);
    await l.settle(r, { ...tokens, key: "top", usd: 0.25 });
    await l.settle(r, { ...tokens, key: "top", usd: 0.25 });
    const s = await l.status();
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBeCloseTo(0.25, 12);
    expect(s.calls).toBe(1);
    expect(s.remainingUsd).toBeCloseTo(4.75, 12);
  });

  it("releasing drops the reservation, once; a released call settled later is still charged", async () => {
    const l = await ledger(5);
    const r = await l.reserve("top", 2);
    await l.release(r);
    await l.release(r);
    let s = await l.status();
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBe(0);
    await l.settle(r, { ...tokens, key: "top", usd: 0.1 });
    s = await l.status();
    expect(s.spentUsd).toBeCloseTo(0.1, 12);
  });

  it("releasing a settled call does not take its charge away", async () => {
    const l = await ledger(5);
    const r = await l.reserve("top", 2);
    await l.settle(r, { ...tokens, key: "top", usd: 0.3 });
    await l.release(r);
    expect((await l.status()).spentUsd).toBeCloseTo(0.3, 12);
  });

  it("stores the product's tier name, and refuses anything else (a model id never reaches the database)", async () => {
    const l = await ledger(5);
    expect(await reason(l.reserve("claude-opus-9" as never, 0.1))).toBe("ledger_unavailable");
    const r = await l.reserve("auditor", 0.1);
    await l.settle(r, { ...tokens, key: "auditor", usd: 0.05 });
    const { rows } = await pg.query("select * from public.spend_entries");
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toMatch(PROVIDER_TERMS);
    const ledgers = await pg.query("select * from public.spend_ledgers");
    expect(JSON.stringify(ledgers.rows)).not.toMatch(PROVIDER_TERMS);
  });
});

describe("PostgresSpendLedger: stale reservations", () => {
  it("keeps a crashed call's reservation counted, then charges it at its worst case once stale", async () => {
    let now = 1_000_000;
    const l = await ledger(1, 1000, { now: () => now, staleAfterMs: 60_000 });
    await l.reserve("top", 0.4);
    let s = await l.status();
    expect(s.reservedUsd).toBeCloseTo(0.4, 12);
    expect(s.spentUsd).toBe(0);
    now += 60_001;
    s = await l.status();
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBeCloseTo(0.4, 12);
    expect(s.calls).toBe(1);
    expect(await reason(l.reserve("top", 0.7))).toBe("cap_reached");
  });

  it("releasing a stale reservation keeps its worst-case charge", async () => {
    let now = 1_000_000;
    const l = await ledger(1, 1000, { now: () => now, staleAfterMs: 60_000 });
    const r = await l.reserve("top", 0.4);
    now += 60_001;
    await l.release(r);
    const s = await l.status();
    expect(s.spentUsd).toBeCloseTo(0.4, 12);
    expect(s.reservedUsd).toBe(0);
  });

  it("a call that settles after its reservation went stale replaces the stale charge", async () => {
    let now = 1_000_000;
    const l = await ledger(1, 1000, { now: () => now, staleAfterMs: 60_000 });
    const r = await l.reserve("top", 0.4);
    now += 60_001;
    await l.release(r); // made it a stale charge
    await l.settle(r, { ...tokens, key: "top", usd: 0.05 });
    const s = await l.status();
    expect(s.spentUsd).toBeCloseTo(0.05, 12);
    expect(s.calls).toBe(1);
  });
  it("a call that settles after its reservation went stale (never released) replaces the stale charge", async () => {
    let now = 1_000_000;
    const l = await ledger(1, 1000, { now: () => now, staleAfterMs: 60_000 });
    const r = await l.reserve("top", 0.4);
    now += 60_001;
    expect((await l.status()).spentUsd).toBeCloseTo(0.4, 12);
    await l.settle(r, { ...tokens, key: "top", usd: 0.05 });
    const s = await l.status();
    expect(s.spentUsd).toBeCloseTo(0.05, 12);
    expect(s.reservedUsd).toBe(0);
    expect(s.calls).toBe(1);
  });
});

describe("PostgresSpendLedger: fails closed", () => {
  it("a store that cannot be read or written refuses the call", async () => {
    const l = new PostgresSpendLedger(broken, { envCapUsd: 10, refuse, scope: "global" });
    const err = await l.reserve("top", 0.1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Refused);
    expect((err as Refused).reason).toBe("ledger_unavailable");
    await expect(l.settle({ id: "00000000-0000-4000-8000-000000000000", key: "top", atMs: 0, usd: 1, pid: 1 }, { ...tokens, key: "top", usd: 1 })).rejects.toBeInstanceOf(Refused);
    const s = await l.status();
    expect(s.damaged).toMatch(/connection refused/);
    expect(s.remainingUsd).toBe(0);
  });

  it("settling into a ledger that no longer exists refuses (the caller keeps the worst case counted)", async () => {
    const scope = newScope();
    const l = await ledger(5, 1000, { scope });
    const r = await l.reserve("top", 1);
    await pg.query("delete from public.spend_ledgers where scope = $1", [scope]);
    expect(await reason(l.settle(r, { ...tokens, key: "top", usd: 0.1 }))).toBe("ledger_unavailable");
  });
});

describe("PostgresSpendLedger: confirmed owner commands", () => {
  it("changing the stored cap needs SPEND_CAP_CONFIRMED=yes and leaves a dated history line", async () => {
    const l = await ledger(1000, 5);
    await expect(l.setCap(50, {})).rejects.toThrow(/SPEND_CAP_CONFIRMED=yes/);
    await expect(l.setCap(-1, { SPEND_CAP_CONFIRMED: "yes" })).rejects.toThrow(/positive/);
    await l.setCap(50, { SPEND_CAP_CONFIRMED: "yes" });
    await l.setCap(20, { SPEND_CAP_CONFIRMED: "yes" });
    const s = await l.status();
    expect(s.storedCapUsd).toBe(20);
    expect(s.history.map((h) => h.event)).toEqual(["created", "cap_raised", "cap_lowered"]);
    expect(s.history.every((h) => !Number.isNaN(Date.parse(h.at)))).toBe(true);
  });

  it("setting the cap of a ledger that does not exist refuses", async () => {
    const l = new PostgresSpendLedger(q, { envCapUsd: 5, refuse, scope: newScope() });
    expect(await reason(l.setCap(5, { SPEND_CAP_CONFIRMED: "yes" }))).toBe("ledger_unavailable");
  });

  it("a reset empties the totals, keeps the history and records what was spent before it", async () => {
    const l = await ledger(10);
    const r = await l.reserve("top", 1);
    await l.settle(r, { ...tokens, key: "top", usd: 0.5 });
    await l.reserve("top", 2);
    await expect(l.reset({})).rejects.toThrow(/SPEND_RESET_CONFIRMED=yes/);
    await l.reset(RESET);
    const s = await l.status();
    expect(s.spentUsd).toBe(0);
    expect(s.reservedUsd).toBe(0);
    expect(s.calls).toBe(0);
    expect(s.storedCapUsd).toBe(1000);
    expect(s.history.map((h) => [h.event, h.spentUsd])).toEqual([
      ["created", 0],
      ["reset", 0.5],
    ]);
  });
});

describe("PostgresSpendLedger: a reset during a call", () => {
  const RACE_SCRIPT = join(MIGRATIONS_DIR, "..", "tests", "spend-reset-race.sh");

  it("a call reserved before the reset still settles and is charged; one reserved after it too", async () => {
    const l = await ledger(10);
    const before = await l.reserve("top", 2);
    await l.reset(RESET);
    const after = await l.reserve("top", 3);
    let s = await l.status();
    expect(s.reservedUsd).toBeCloseTo(3, 12);
    await l.settle(before, { ...tokens, key: "top", usd: 0.5 });
    await l.settle(after, { ...tokens, key: "top", usd: 0.25 });
    s = await l.status();
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBeCloseTo(0.75, 12);
  });

  it("the reset takes off the reserved total only what it deleted, as the row stands when its lock is taken", () => {
    // The two-connection race (supabase/tests/spend-reset-race.sh, CI) needs this form: a reservation that
    // commits while the reset waits is not in the reset's snapshot, so it must stay in the total.
    expect(RESET_SQL).toMatch(/reserved_usd = l\.reserved_usd - coalesce\(\(select sum\(worst_usd\) from cleared where state = 'reserved'\), 0\)/);
    expect(RESET_SQL).not.toMatch(/reserved_usd = 0/);
  });

  it("the CI race script runs the store's own statements, and they prepare and run here in that order", async () => {
    const script = readFileSync(RACE_SCRIPT, "utf8");
    for (const [name, sql] of [["RESERVE_SQL", RESERVE_SQL], ["RESET_SQL", RESET_SQL], ["SETTLE_SQL", SETTLE_SQL]] as const) {
      expect(script, name).toContain(`read -r -d '' ${name} <<'SQL' || true\n${sql}\nSQL\n`);
    }
    const scope = newScope();
    const entry = "00000000-0000-4000-8000-0000000000ee";
    await pg.query("insert into public.spend_ledgers (scope, cap_usd) values ($1, 100)", [scope]);
    await pg.exec(`
      prepare race_reserve(text, text, numeric, numeric, uuid, bigint, int) as ${RESERVE_SQL};
      execute race_reserve('${scope}', 'top', 1, 100, '${entry}', 1000, 1);
      prepare race_reset(text, numeric, text, bigint) as ${RESET_SQL};
      execute race_reset('${scope}', null, '2026-12-07T00:00:00Z', 0);
      prepare race_settle(uuid, text, text, numeric, text, bigint, bigint, bigint, bigint, bigint, int) as ${SETTLE_SQL};
      execute race_settle('${entry}', '${scope}', 'top', 0.25, '2026-12-07T00:00:01Z', 1, 1, 0, 0, 1000, 1);
      deallocate race_reserve; deallocate race_reset; deallocate race_settle;`);
    const { rows } = await pg.query<{ ok: boolean }>(
      "select reserved_usd = 0 and spent_usd = 0.25 as ok from public.spend_ledgers where scope = $1",
      [scope],
    );
    expect(rows).toEqual([{ ok: true }]);
  });
});

describe("PostgresDailyRunCounter", () => {
  const day = new Date("2026-12-06T23:59:59Z");

  it("counts runs up to the cap, then answers false, on the memory counter's UTC day", async () => {
    const counter = new PostgresDailyRunCounter(q, { cap: 2, scope: "day-test" });
    expect(await counter.tryStart(day)).toBe(true);
    expect(await counter.tryStart(day)).toBe(true);
    expect(await counter.tryStart(day)).toBe(false);
    expect(await counter.tryStart(new Date("2026-12-07T00:00:01Z"))).toBe(true);
  });

  it("a cap of zero allows nothing", async () => {
    expect(await new PostgresDailyRunCounter(q, { cap: 0, scope: "zero" }).tryStart(day)).toBe(false);
    expect((await pg.query("select 1 from public.daily_run_counts where scope = 'zero'")).rows).toEqual([]);
  });

  it("is one statement per run, shared by every instance, and interleaved starts never pass the cap", async () => {
    const c = counting(q);
    const a = new PostgresDailyRunCounter(c.q, { cap: 5, scope: "shared" });
    const b = new PostgresDailyRunCounter(q, { cap: 5, scope: "shared" });
    expect(await a.tryStart(day)).toBe(true);
    expect(c.sql).toHaveLength(1);
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).tryStart(day)));
    expect(results.filter(Boolean)).toHaveLength(4);
  });

  it("scopes count apart (a later per-firm cap is a new scope), and the default scope is global", async () => {
    await new PostgresDailyRunCounter(q, { cap: 1, scope: "firm:a" }).tryStart(day);
    expect(await new PostgresDailyRunCounter(q, { cap: 1, scope: "firm:b" }).tryStart(day)).toBe(true);
    expect(new PostgresDailyRunCounter(q, { cap: 1 }).scope).toBe("global");
  });

  it("a store that cannot be reached refuses the run by throwing, never by counting it as free", async () => {
    await expect(new PostgresDailyRunCounter(broken, { cap: 5 }).tryStart(day)).rejects.toThrow(/connection refused/);
  });
});

describe("PostgresSourceCache", () => {
  it("stores and reads a value, with its expiry", async () => {
    let now = 5_000;
    const cache = new PostgresSourceCache(q, { schema: "s1", now: () => now });
    await cache.set("cl:1", { name: "Brown v. Board" }, 60);
    expect(await cache.get("cl:1")).toEqual({ name: "Brown v. Board" });
    expect(await cache.getEntry("cl:1")).toEqual({ value: { name: "Brown v. Board" }, expiresAt: 65_000 });
    await cache.set("cl:forever", [1, 2]);
    expect(await cache.getEntry("cl:forever")).toEqual({ value: [1, 2], expiresAt: null });
    now = 65_000;
    expect(await cache.get("cl:1")).toBeUndefined();
    expect(await cache.get("cl:forever")).toEqual([1, 2]);
  });

  it("an upsert replaces the value and its expiry", async () => {
    const cache = new PostgresSourceCache(q, { schema: "s1" });
    await cache.set("cl:2", "old", 1);
    await cache.set("cl:2", "new");
    expect(await cache.getEntry("cl:2")).toEqual({ value: "new", expiresAt: null });
  });

  it("keys are hashed with the cache schema: a new schema never reads old values, and no key is stored in clear", async () => {
    await new PostgresSourceCache(q, { schema: "s1" }).set("cl:secret-looking-key", 1);
    expect(await new PostgresSourceCache(q, { schema: "s2" }).get("cl:secret-looking-key")).toBeUndefined();
    const { rows } = await pg.query("select key_hash from public.source_cache");
    expect(JSON.stringify(rows)).not.toMatch(/secret-looking-key/);
  });

  it("a value over the size cap is not stored, and the older value under its key is dropped", async () => {
    const cache = new PostgresSourceCache(q, { schema: "s1", maxValueBytes: 100 });
    await cache.set("cl:big", "small");
    await cache.set("cl:big", "x".repeat(200));
    expect(await cache.get("cl:big")).toBeUndefined();
    expect(SOURCE_CACHE_MAX_VALUE_BYTES).toBe(8 * 1024 * 1024);
  });

  it("prune deletes expired rows only and says how many", async () => {
    let now = 1_000;
    const cache = new PostgresSourceCache(q, { schema: "prune", now: () => now });
    await pg.query("delete from public.source_cache where expires_at_ms is not null");
    await cache.set("a", 1, 1);
    await cache.set("b", 2, 1);
    await cache.set("c", 3, 100);
    await cache.set("d", 4);
    now = 5_000;
    expect(await cache.prune()).toBe(2);
    expect(await cache.get("c")).toBe(3);
    expect(await cache.get("d")).toBe(4);
  });

  it("never fails a look-up: a broken store is a miss, a write is a no-op", async () => {
    const cache = new PostgresSourceCache(broken, { schema: "s1" });
    expect(await cache.get("x")).toBeUndefined();
    await expect(cache.set("x", 1)).resolves.toBeUndefined();
    expect(await cache.prune()).toBe(0);
  });

  it("a value that cannot be stored as JSON is skipped", async () => {
    const cache = new PostgresSourceCache(q, { schema: "s1" });
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    await expect(cache.set("circ", circular)).resolves.toBeUndefined();
    expect(await cache.get("circ")).toBeUndefined();
  });
});

describe("serverQueryable", () => {
  it("runs each statement as the server on a database found when first used; none found is an error", async () => {
    const find = vi.fn(async () => testSpectorDb(pg));
    const lazy = serverQueryable(find);
    expect(find).not.toHaveBeenCalled();
    expect((await lazy.query<{ n: number }>("select 1 as n")).rows).toEqual([{ n: 1 }]);
    await expect(serverQueryable(async () => null).query("select 1")).rejects.toThrow(/firm database is off/);
  });
});
