import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { CACHE_READ_PRICE_FACTOR, CACHE_WRITE_PRICE_FACTOR, type ModelPrice } from "../profiles";
import { SpendCapReached } from "./errors";

type Env = Record<string, string | undefined>;
type LedgerKey = ModelPrice["ledgerKey"];

export interface SpendTokens {
  /** Uncached input tokens only. */
  inputTokens: number;
  /** Includes thinking. */
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** One settled call. `stale`: a reservation nobody settled (a crash), charged at its worst case. */
export interface SpendCall extends SpendTokens {
  id: string;
  key: LedgerKey;
  at: string;
  usd: number;
  stale?: true;
}

export interface SpendReservation {
  id: string;
  key: LedgerKey;
  /** Milliseconds since the epoch, from the ledger's clock. */
  atMs: number;
  usd: number;
  pid: number;
}

/** The file's whole content. It holds tier keys ("top", "auditor"), never provider model ids. */
export interface SpendState {
  version: 1;
  calls: SpendCall[];
  reservations: SpendReservation[];
}

export interface SpendStatus {
  capUsd: number | null;
  spentUsd: number;
  reservedUsd: number;
  /** cap − spent − reserved, never below 0; 0 when there is no cap. */
  remainingUsd: number;
  calls: number;
  file: string;
}

/** A reservation older than this belongs to a call that died: it is charged at its worst case. */
export const STALE_RESERVATION_MS = 60 * 60 * 1000;
/** A lock directory older than this was left by a dead process (the locked work takes milliseconds). */
const STALE_LOCK_MS = 30_000;
const LOCK_TIMEOUT_MS = 15_000;

/** Dollars from a positive number; anything else (unset, empty, zero, negative, "$30") is no cap. */
export function parseSpendCap(value: string | undefined): number | null {
  const v = value?.trim();
  if (!v || !/^\d+(\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** What `tokens` cost at `price`: cache reads at 10% of the input price, cache writes at 125%. */
export function usageCost(price: ModelPrice, t: SpendTokens): number {
  const input = price.inputPerMTok;
  return (
    (t.inputTokens * input +
      t.cacheReadTokens * input * CACHE_READ_PRICE_FACTOR +
      t.cacheWriteTokens * input * CACHE_WRITE_PRICE_FACTOR +
      t.outputTokens * price.outputPerMTok) /
    1_000_000
  );
}

/** The repository root (the folder with pnpm-workspace.yaml) above `from`, else `from`. */
function repoRoot(from: string): string {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    if (dirname(dir) === dir) return resolve(from);
  }
}

/** SPECTOR_SPEND_FILE, else `<repo>/.spector-data/spend.json` (git-ignored). */
export function spendFileFromEnv(env: Env = process.env): string {
  return env.SPECTOR_SPEND_FILE?.trim() || join(repoRoot(process.cwd()), ".spector-data", "spend.json");
}

const empty = (): SpendState => ({ version: 1, calls: [], reservations: [] });
const sum = (xs: Array<{ usd: number }>) => xs.reduce((a, x) => a + x.usd, 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The spend ledger: one JSON file shared by every process on the machine (the evals runner and the app),
 * changed only under a lock directory and written atomically (temp file + rename). Each live call reserves
 * its worst case before it is sent and replaces that with its actual cost after; the total never resets on
 * its own (`reset` needs SPEND_RESET_CONFIRMED=yes).
 */
export class SpendLedger {
  readonly file: string;
  readonly capUsd: number | null;
  readonly #now: () => number;
  readonly #staleAfterMs: number;

  constructor(opts: { file: string; capUsd: number | null; now?: () => number; staleAfterMs?: number }) {
    this.file = opts.file;
    this.capUsd = opts.capUsd;
    this.#now = opts.now ?? Date.now;
    this.#staleAfterMs = opts.staleAfterMs ?? STALE_RESERVATION_MS;
  }

  /** Reserves `usd` for one call, or throws SpendCapReached. Atomic across calls and processes. */
  async reserve(key: LedgerKey, usd: number): Promise<SpendReservation> {
    const cap = this.capUsd;
    if (cap === null) {
      throw new SpendCapReached("no_cap", "SPECTOR_SPEND_CAP_USD is not set to a positive number of dollars, so no live call may run.");
    }
    return this.#update((state) => {
      const committed = sum(state.calls) + sum(state.reservations);
      if (committed + usd > cap) {
        throw new SpendCapReached(
          "cap_reached",
          `The spend cap of $${cap.toFixed(2)} would be passed: $${committed.toFixed(4)} spent or reserved, this call could cost up to $${usd.toFixed(4)}.`,
        );
      }
      const r: SpendReservation = { id: randomUUID(), key, atMs: this.#now(), usd, pid: process.pid };
      state.reservations.push(r);
      return r;
    });
  }

  /** Replaces a reservation (or the stale charge it became) with what the call actually cost. */
  async settle(r: SpendReservation, actual: SpendTokens & { key: LedgerKey; usd: number }): Promise<void> {
    await this.#update((state) => {
      state.reservations = state.reservations.filter((x) => x.id !== r.id);
      state.calls = state.calls.filter((c) => c.id !== r.id);
      state.calls.push({
        id: r.id,
        key: actual.key,
        at: new Date(this.#now()).toISOString(),
        usd: actual.usd,
        inputTokens: actual.inputTokens,
        outputTokens: actual.outputTokens,
        cacheReadTokens: actual.cacheReadTokens,
        cacheWriteTokens: actual.cacheWriteTokens,
      });
    });
  }

  /** Drops a reservation for a request the provider answered with an error (not billed). */
  async release(r: SpendReservation): Promise<void> {
    await this.#update((state) => {
      state.reservations = state.reservations.filter((x) => x.id !== r.id);
    });
  }

  async status(): Promise<SpendStatus> {
    return this.#update((state) => this.#statusOf(state));
  }

  /** The last written state, read without the lock (writes are atomic renames). For progress lines only. */
  statusSync(): SpendStatus {
    return this.#statusOf(this.#read());
  }

  /** Empties the ledger. Only with SPEND_RESET_CONFIRMED=yes. */
  async reset(env: Env = process.env): Promise<void> {
    if (env.SPEND_RESET_CONFIRMED !== "yes") throw new Error("Refusing to reset the spend ledger: set SPEND_RESET_CONFIRMED=yes.");
    await this.#update((state) => {
      state.calls = [];
      state.reservations = [];
    });
  }

  #statusOf(state: SpendState): SpendStatus {
    const spentUsd = sum(state.calls);
    const reservedUsd = sum(state.reservations);
    const remainingUsd = this.capUsd === null ? 0 : Math.max(0, this.capUsd - spentUsd - reservedUsd);
    return { capUsd: this.capUsd, spentUsd, reservedUsd, remainingUsd, calls: state.calls.length, file: this.file };
  }

  #read(): SpendState {
    if (!existsSync(this.file)) return empty();
    const parsed = JSON.parse(readFileSync(this.file, "utf8")) as SpendState;
    if (parsed?.version !== 1 || !Array.isArray(parsed.calls) || !Array.isArray(parsed.reservations)) {
      throw new Error("The spend ledger file is not a version 1 ledger.");
    }
    return parsed;
  }

  #write(state: SpendState): void {
    const tmp = `${this.file}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 1));
    renameSync(tmp, this.file);
  }

  /** Stale reservations become charges at their worst case: a crashed call may have been billed. */
  #chargeStale(state: SpendState): void {
    const cutoff = this.#now() - this.#staleAfterMs;
    const stale = state.reservations.filter((r) => r.atMs < cutoff);
    if (stale.length === 0) return;
    state.reservations = state.reservations.filter((r) => r.atMs >= cutoff);
    for (const r of stale) {
      state.calls.push({
        id: r.id,
        key: r.key,
        at: new Date(r.atMs).toISOString(),
        usd: r.usd,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        stale: true,
      });
    }
  }

  /**
   * Runs `fn` on the current state under the lock and writes the result. Any failure to lock, read or write
   * is a SpendCapReached ("ledger_unavailable"): with no trustworthy total, nothing may be spent.
   */
  async #update<T>(fn: (state: SpendState) => T): Promise<T> {
    const lock = `${this.file}.lock`;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      await this.#lock(lock);
    } catch (err) {
      throw new SpendCapReached("ledger_unavailable", `The spend ledger could not be locked: ${(err as Error).message}`);
    }
    try {
      let state: SpendState;
      try {
        state = this.#read();
      } catch (err) {
        throw new SpendCapReached("ledger_unavailable", `The spend ledger could not be read: ${(err as Error).message}`);
      }
      this.#chargeStale(state);
      const out = fn(state);
      try {
        this.#write(state);
      } catch (err) {
        throw new SpendCapReached("ledger_unavailable", `The spend ledger could not be written: ${(err as Error).message}`);
      }
      return out;
    } finally {
      rmSync(lock, { recursive: true, force: true });
    }
  }

  async #lock(lock: string): Promise<void> {
    const deadline = Date.now() + LOCK_TIMEOUT_MS;
    for (;;) {
      try {
        mkdirSync(lock);
        return;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      }
      try {
        if (Date.now() - statSync(lock).mtimeMs > STALE_LOCK_MS) {
          rmSync(lock, { recursive: true, force: true });
          continue;
        }
      } catch {
        // The holder released it between the two calls: try again.
      }
      if (Date.now() > deadline) throw new Error("timed out waiting for the lock");
      await sleep(5 + Math.random() * 15);
    }
  }
}

/** A ledger from SPECTOR_SPEND_CAP_USD and SPECTOR_SPEND_FILE. */
export function spendLedgerFromEnv(env: Env = process.env): SpendLedger {
  return new SpendLedger({ file: spendFileFromEnv(env), capUsd: parseSpendCap(env.SPECTOR_SPEND_CAP_USD) });
}

let shared: { id: string; ledger: SpendLedger } | undefined;

/** The process's ledger, rebuilt if the cap or file in the environment changed. Read at call time. */
export function defaultSpendLedger(env: Env = process.env): SpendLedger {
  const id = `${spendFileFromEnv(env)}|${env.SPECTOR_SPEND_CAP_USD ?? ""}`;
  if (shared?.id !== id) shared = { id, ledger: spendLedgerFromEnv(env) };
  return shared.ledger;
}
