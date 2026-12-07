import { randomUUID } from "node:crypto";
import type { Queryable } from "../types";

/**
 * The spend ledger in Postgres (`spend_ledgers`, `spend_entries`; migration 20261207300000), shared by every
 * server instance. The same rules as `@spector/brain`'s file ledger, and the same shapes (this package does not
 * depend on brain; the app passes one for the other, with brain's `SpendCapReached` as `refuse`):
 * - a reservation is refused when spent + reserved + this call would pass the cap;
 * - SPECTOR_SPEND_CAP_USD (`envCapUsd`) is required and can only lower the stored cap;
 * - a reservation older than the stale interval is charged at its worst case;
 * - a store that cannot be read or written refuses the call (fail closed);
 * - only the confirmed commands create, empty or change the cap of the ledger.
 *
 * Every rule is one statement. A reservation is one conditional update of the scope's row (the totals) joined to
 * the insert of its entry, so it wins only if the totals, as they stand when the row is locked, have room:
 * concurrent callers cannot overshoot together and no lock is held across round trips. Settle and release
 * change an entry only from the state they leave, so a repeat changes nothing.
 */

type Env = Record<string, string | undefined>;

export type SpendLedgerKey = "top" | "mid" | "small" | "auditor";
export type SpendRefusalReason = "no_cap" | "cap_reached" | "ledger_unavailable";

export interface SpendTokenCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface SpendReservationRecord {
  id: string;
  key: SpendLedgerKey;
  atMs: number;
  usd: number;
  pid: number;
}

export interface SpendHistoryRecord {
  at: string;
  event: "created" | "reset" | "cap_raised" | "cap_lowered";
  capUsd: number;
  spentUsd: number;
}

/** brain's `SpendStatus`. `file` names the store: `database:<scope>`. */
export interface SpendLedgerStatus {
  initialized: boolean;
  damaged: string | null;
  storedCapUsd: number | null;
  envCapUsd: number | null;
  capUsd: number | null;
  spentUsd: number;
  reservedUsd: number;
  remainingUsd: number;
  calls: number;
  file: string;
  history: SpendHistoryRecord[];
}

export interface PostgresSpendLedgerOptions {
  /** SPECTOR_SPEND_CAP_USD for this process: required, and it can only lower the stored cap. */
  envCapUsd: number | null;
  /** The refusal to throw (the app passes brain's `SpendCapReached`), so a refusal stops a run as it always has. */
  refuse: (reason: SpendRefusalReason, detail: string) => Error;
  /** One ledger per scope; today one, "global". */
  scope?: string;
  now?: () => number;
  /** brain's STALE_RESERVATION_MS by default. */
  staleAfterMs?: number;
}

/** brain's STALE_RESERVATION_MS: a reservation older than this belongs to a call that died. */
export const SPEND_STALE_RESERVATION_MS = 60 * 60 * 1000;
const LEDGER_KEYS: ReadonlySet<string> = new Set(["top", "mid", "small", "auditor"]);
const INIT_HINT = "Create it with the owner's confirmed reset (SPEND_RESET_CONFIRMED=yes, with a cap).";

/** One reservation: the totals row wins the room, and the entry is written, in one statement. */
export const RESERVE_SQL = `with won as (
  update public.spend_ledgers
     set reserved_usd = reserved_usd + $3::numeric, updated_at = now()
   where scope = $1 and spent_usd + reserved_usd + $3::numeric <= least(cap_usd, $4::numeric)
  returning scope
)
insert into public.spend_entries (id, scope, key, worst_usd, usd, state, reserved_at_ms, pid)
select $5::uuid, won.scope, $2, $3::numeric, $3::numeric, 'reserved', $6::bigint, $7::int from won
returning id`;

/**
 * The actual cost replaces the reservation (or the stale charge it became); an entry no longer there (a reset,
 * a release) is charged anew; an entry already settled is left alone. Nothing is written without the ledger row.
 */
export const SETTLE_SQL = `with from_reserved as (
  update public.spend_entries
     set state = 'settled', key = $3, usd = $4::numeric, settled_at = $5::timestamptz,
         input_tokens = $6, output_tokens = $7, cache_read_tokens = $8, cache_write_tokens = $9
   where id = $1::uuid and scope = $2 and state = 'reserved'
     and exists (select 1 from public.spend_ledgers where scope = $2)
  returning worst_usd
), from_stale as (
  update public.spend_entries
     set state = 'settled', key = $3, usd = $4::numeric, settled_at = $5::timestamptz,
         input_tokens = $6, output_tokens = $7, cache_read_tokens = $8, cache_write_tokens = $9
   where id = $1::uuid and scope = $2 and state = 'stale'
     and exists (select 1 from public.spend_ledgers where scope = $2)
  returning worst_usd
), added as (
  insert into public.spend_entries (id, scope, key, worst_usd, usd, state, reserved_at_ms, pid, settled_at,
                                    input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
  select $1::uuid, $2, $3, $4::numeric, $4::numeric, 'settled', $10::bigint, $11::int, $5::timestamptz, $6, $7, $8, $9
   where exists (select 1 from public.spend_ledgers where scope = $2)
     and not exists (select 1 from public.spend_entries where id = $1::uuid)
  on conflict (id) do nothing
  returning usd
), moved as (
  select (select count(*) from from_reserved) + (select count(*) from from_stale) + (select count(*) from added) as n
)
update public.spend_ledgers l
   set reserved_usd = l.reserved_usd - coalesce((select sum(worst_usd) from from_reserved), 0),
       spent_usd = l.spent_usd - coalesce((select sum(worst_usd) from from_stale), 0) + $4::numeric * (select n from moved),
       updated_at = now()
 where l.scope = $2
returning l.scope`;

/** A reservation still open is dropped; one older than the cutoff ($3) stays charged at its worst case. */
const RELEASE_SQL = `with gone as (
  delete from public.spend_entries
   where id = $1::uuid and scope = $2 and state = 'reserved' and reserved_at_ms >= $3::bigint
  returning worst_usd
), staled as (
  update public.spend_entries set state = 'stale'
   where id = $1::uuid and scope = $2 and state = 'reserved' and reserved_at_ms < $3::bigint
  returning worst_usd
)
update public.spend_ledgers l
   set reserved_usd = l.reserved_usd - coalesce((select sum(worst_usd) from gone), 0) - coalesce((select sum(worst_usd) from staled), 0),
       spent_usd = l.spent_usd + coalesce((select sum(worst_usd) from staled), 0),
       updated_at = now()
 where l.scope = $2
returning l.scope`;

/** Reservations past the cutoff ($2): shown as spent, at their worst case. */
const STALE_USD = `(select coalesce(sum(worst_usd), 0) from public.spend_entries e
   where e.scope = $1 and e.state = 'reserved' and e.reserved_at_ms < $2::bigint)`;

const STATUS_SQL = `select l.cap_usd, l.spent_usd, l.reserved_usd, l.history,
  (select count(*) from public.spend_entries e where e.scope = l.scope and e.state <> 'reserved')::int as settled_calls,
  (select count(*) from public.spend_entries e where e.scope = l.scope and e.state = 'reserved' and e.reserved_at_ms < $2::bigint)::int as stale_calls,
  ${STALE_USD} as stale_usd
from public.spend_ledgers l where l.scope = $1`;

/**
 * Empties a ledger (the confirmed reset). The reserved total drops by exactly what was deleted, read from the
 * row as it stands when its lock is taken: a reservation that committed while the reset waited for that lock
 * (its entry is newer than this statement's snapshot, so not deleted) stays counted, and its settle or release
 * still balances. Spent goes to zero.
 */
export const RESET_SQL = `with cleared as (
  delete from public.spend_entries where scope = $1 returning state, worst_usd
)
update public.spend_ledgers l
   set spent_usd = 0,
       reserved_usd = l.reserved_usd - coalesce((select sum(worst_usd) from cleared where state = 'reserved'), 0),
       cap_usd = coalesce($2::numeric, l.cap_usd), updated_at = now(),
       history = l.history || jsonb_build_array(jsonb_build_object(
         'at', $3::text, 'event', 'reset', 'capUsd', coalesce($2::numeric, l.cap_usd),
         'spentUsd', l.spent_usd + ${STALE_USD.replace("$2", "$4")}))
 where l.scope = $1`;

interface StatusRow {
  cap_usd: string | number;
  spent_usd: string | number;
  reserved_usd: string | number;
  history: SpendHistoryRecord[];
  settled_calls: number;
  stale_calls: number;
  stale_usd: string | number;
}

function confirmed(env: Env, name: "SPEND_RESET_CONFIRMED" | "SPEND_CAP_CONFIRMED", what: string): void {
  if (env[name] !== "yes") throw new Error(`Refusing to ${what}: set ${name}=yes (the owner's call only).`);
}

const positive = (n: number) => Number.isFinite(n) && n > 0;
const finiteAmount = (n: number) => Number.isFinite(n) && n >= 0;

export class PostgresSpendLedger {
  readonly scope: string;
  readonly envCapUsd: number | null;
  readonly #q: Queryable;
  readonly #refuse: PostgresSpendLedgerOptions["refuse"];
  readonly #now: () => number;
  readonly #staleAfterMs: number;

  constructor(q: Queryable, opts: PostgresSpendLedgerOptions) {
    this.#q = q;
    this.envCapUsd = opts.envCapUsd;
    this.#refuse = opts.refuse;
    this.scope = opts.scope ?? "global";
    this.#now = opts.now ?? Date.now;
    this.#staleAfterMs = opts.staleAfterMs ?? SPEND_STALE_RESERVATION_MS;
  }

  get file(): string {
    return `database:${this.scope}`;
  }

  #unavailable(what: string, err?: unknown): Error {
    return this.#refuse("ledger_unavailable", `The spend ledger ${what}${err instanceof Error ? `: ${err.message}` : ""}`);
  }

  async #run<T>(what: string, sql: string, params: unknown[]): Promise<T[]> {
    try {
      return (await this.#q.query<T>(sql, params)).rows;
    } catch (err) {
      throw this.#unavailable(what, err);
    }
  }

  #cutoff(): number {
    return this.#now() - this.#staleAfterMs;
  }

  /** Reserves `usd` for one call, or throws the refusal. One statement (`RESERVE_SQL`). */
  async reserve(key: SpendLedgerKey, usd: number): Promise<SpendReservationRecord> {
    const envCap = this.envCapUsd;
    if (envCap === null || !positive(envCap)) {
      throw this.#refuse("no_cap", "SPECTOR_SPEND_CAP_USD is not set to a positive number of dollars, so no live call may run.");
    }
    if (!LEDGER_KEYS.has(key)) throw this.#unavailable(`refuses "${String(key).slice(0, 40)}": it is not a ledger tier`);
    if (!finiteAmount(usd)) throw this.#unavailable("refuses an amount that is not a finite, non-negative number");
    const r: SpendReservationRecord = { id: randomUUID(), key, atMs: this.#now(), usd, pid: process.pid };
    const won = await this.#run("could not be written", RESERVE_SQL, [this.scope, key, usd, envCap, r.id, r.atMs, r.pid]);
    if (won.length === 1) return r;
    // Refused: say why (the refusal itself was decided by the statement above).
    const s = await this.status();
    if (s.damaged) throw this.#unavailable("could not be read", new Error(s.damaged));
    if (!s.initialized) throw this.#unavailable(`does not exist (${this.file}). ${INIT_HINT}`);
    const committed = s.spentUsd + s.reservedUsd;
    throw this.#refuse(
      "cap_reached",
      `The spend cap of $${(s.capUsd ?? 0).toFixed(2)} would be passed: $${committed.toFixed(4)} spent or reserved, this call could cost up to $${usd.toFixed(4)}.`,
    );
  }

  /** Replaces a reservation (or the stale charge it became) with what the call actually cost. */
  async settle(r: SpendReservationRecord, actual: SpendTokenCounts & { key: SpendLedgerKey; usd: number }): Promise<void> {
    if (!LEDGER_KEYS.has(actual.key)) throw this.#unavailable(`refuses "${String(actual.key).slice(0, 40)}": it is not a ledger tier`);
    const counts = [actual.inputTokens, actual.outputTokens, actual.cacheReadTokens, actual.cacheWriteTokens];
    if (!finiteAmount(actual.usd) || !counts.every(finiteAmount)) {
      throw this.#unavailable("refuses an amount that is not a finite, non-negative number");
    }
    const rows = await this.#run("could not be written", SETTLE_SQL, [
      r.id,
      this.scope,
      actual.key,
      actual.usd,
      new Date(this.#now()).toISOString(),
      ...counts.map(Math.round),
      r.atMs,
      r.pid,
    ]);
    if (rows.length !== 1) throw this.#unavailable(`does not exist (${this.file}). ${INIT_HINT}`);
  }

  /** Drops a reservation for a request the provider certainly did not bill. A stale one stays charged. */
  async release(r: SpendReservationRecord): Promise<void> {
    const rows = await this.#run("could not be written", RELEASE_SQL, [r.id, this.scope, this.#cutoff()]);
    if (rows.length !== 1) throw this.#unavailable(`does not exist (${this.file}). ${INIT_HINT}`);
  }

  /** Read-only. Stale reservations are shown as spent. */
  async status(): Promise<SpendLedgerStatus> {
    const empty = { spentUsd: 0, reservedUsd: 0, remainingUsd: 0, calls: 0, file: this.file, history: [] };
    let row: StatusRow | undefined;
    try {
      row = (await this.#q.query<StatusRow>(STATUS_SQL, [this.scope, this.#cutoff()])).rows[0];
    } catch (err) {
      return {
        ...empty,
        initialized: false,
        damaged: `The spend ledger is unusable: ${(err as Error).message}`,
        storedCapUsd: null,
        envCapUsd: this.envCapUsd,
        capUsd: null,
      };
    }
    if (!row) return { ...empty, initialized: false, damaged: null, storedCapUsd: null, envCapUsd: this.envCapUsd, capUsd: null };
    const storedCapUsd = Number(row.cap_usd);
    const staleUsd = Number(row.stale_usd);
    const spentUsd = Number(row.spent_usd) + staleUsd;
    const reservedUsd = Number(row.reserved_usd) - staleUsd;
    const capUsd = this.envCapUsd === null ? null : Math.min(storedCapUsd, this.envCapUsd);
    return {
      initialized: true,
      damaged: null,
      storedCapUsd,
      envCapUsd: this.envCapUsd,
      capUsd,
      spentUsd,
      reservedUsd,
      remainingUsd: capUsd === null ? 0 : Math.max(0, capUsd - spentUsd - reservedUsd),
      calls: row.settled_calls + row.stale_calls,
      file: this.file,
      history: row.history,
    };
  }

  /**
   * Creates the ledger, or empties it. Only with SPEND_RESET_CONFIRMED=yes. Creating needs `capUsd`; on an
   * existing ledger `capUsd` replaces the stored cap. Every reset leaves a dated history line.
   */
  async reset(env: Env, opts: { capUsd?: number } = {}): Promise<void> {
    confirmed(env, "SPEND_RESET_CONFIRMED", "reset the spend ledger");
    if (opts.capUsd !== undefined && !positive(opts.capUsd)) throw new Error("The cap must be a positive number of dollars.");
    const at = new Date(this.#now()).toISOString();
    const exists = (await this.#run<{ one: number }>("could not be read", "select 1 as one from public.spend_ledgers where scope = $1", [this.scope])).length > 0;
    if (!exists) {
      if (opts.capUsd === undefined) throw new Error("Creating the spend ledger needs a cap: --cap <dollars>.");
      await this.#run(
        "could not be written",
        `insert into public.spend_ledgers (scope, cap_usd, history)
         values ($1, $2::numeric, jsonb_build_array(jsonb_build_object('at', $3::text, 'event', 'created', 'capUsd', $2::numeric, 'spentUsd', 0)))
         on conflict (scope) do nothing`,
        [this.scope, opts.capUsd, at],
      );
      return;
    }
    await this.#run("could not be written", RESET_SQL, [this.scope, opts.capUsd ?? null, at, this.#cutoff()]);
  }

  /** Changes the stored cap. Only with SPEND_CAP_CONFIRMED=yes; leaves a dated history line. */
  async setCap(capUsd: number, env: Env): Promise<void> {
    confirmed(env, "SPEND_CAP_CONFIRMED", "change the stored spend cap");
    if (!positive(capUsd)) throw new Error("The cap must be a positive number of dollars.");
    const rows = await this.#run(
      "could not be written",
      `update public.spend_ledgers l
          set cap_usd = $3::numeric, updated_at = now(),
              history = l.history || jsonb_build_array(jsonb_build_object(
                'at', $4::text, 'event', case when $3::numeric >= l.cap_usd then 'cap_raised' else 'cap_lowered' end,
                'capUsd', $3::numeric, 'spentUsd', l.spent_usd + ${STALE_USD}))
        where l.scope = $1
       returning l.scope`,
      [this.scope, this.#cutoff(), capUsd, new Date(this.#now()).toISOString()],
    );
    if (rows.length !== 1) throw this.#unavailable(`does not exist (${this.file}). ${INIT_HINT}`);
  }
}
