import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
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

/** A dated line for every change to the ledger's cap or total made by a confirmed command. */
export interface SpendHistoryLine {
  at: string;
  event: "created" | "reset" | "cap_raised" | "cap_lowered";
  capUsd: number;
  /** The total spent when the line was written. */
  spentUsd: number;
}

/**
 * The file's whole content. It holds tier keys ("top", "auditor"), never provider model ids. `capUsd` is the
 * owner's stored cap: a process can only lower it (SPECTOR_SPEND_CAP_USD), never raise it.
 */
export interface SpendState {
  version: 2;
  capUsd: number;
  calls: SpendCall[];
  reservations: SpendReservation[];
  history: SpendHistoryLine[];
}

export interface SpendStatus {
  /** False until the confirmed command creates the ledger. Every live call is refused until then. */
  initialized: boolean;
  storedCapUsd: number | null;
  envCapUsd: number | null;
  /** The lower of the stored cap and SPECTOR_SPEND_CAP_USD; null when either is missing (nothing may run). */
  capUsd: number | null;
  spentUsd: number;
  reservedUsd: number;
  /** cap − spent − reserved, never below 0; 0 when there is no effective cap. */
  remainingUsd: number;
  calls: number;
  file: string;
  history: SpendHistoryLine[];
}

/** A reservation older than this belongs to a call that died: it is charged at its worst case. */
export const STALE_RESERVATION_MS = 60 * 60 * 1000;
/** A lock older than this was left by a dead or stalled process (the locked work takes milliseconds). */
const STALE_LOCK_MS = 30_000;
const LOCK_TIMEOUT_MS = 15_000;
const OWNER_FILE = "owner.json";

/** How a missing ledger is created. Shown to the operator, never to users. */
export const SPEND_INIT_HINT = "Create it with: SPEND_RESET_CONFIRMED=yes pnpm spend:reset --cap <dollars>";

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

/**
 * SPECTOR_SPEND_FILE, else `~/.spector/spend.json`: one file for the whole machine, outside every checkout,
 * so git worktrees share one total and `git clean` cannot reset it.
 */
export function spendFileFromEnv(env: Env = process.env): string {
  return env.SPECTOR_SPEND_FILE?.trim() || join(homedir(), ".spector", "spend.json");
}

const sum = (xs: Array<{ usd: number }>) => xs.reduce((a, x) => a + x.usd, 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const unavailable = (what: string, err?: unknown) =>
  new SpendCapReached("ledger_unavailable", `The spend ledger ${what}${err instanceof Error ? `: ${err.message}` : ""}`);

function confirmed(env: Env, name: "SPEND_RESET_CONFIRMED" | "SPEND_CAP_CONFIRMED", what: string): void {
  if (env[name] !== "yes") throw new Error(`Refusing to ${what}: set ${name}=yes (the owner's call only).`);
}

/**
 * The spend ledger: one JSON file shared by every process on the machine (the evals runner, the app, every
 * worktree), changed only under a lock and written atomically (temp file + rename). Each live call reserves its
 * worst case before it is sent and replaces that with its actual cost after. The file is created, emptied and
 * given a higher cap only by confirmed commands; a missing or unreadable file refuses every live call.
 */
export class SpendLedger {
  readonly file: string;
  /** SPECTOR_SPEND_CAP_USD for this process: required, and it can only lower the stored cap. */
  readonly envCapUsd: number | null;
  readonly #now: () => number;
  readonly #staleAfterMs: number;
  readonly #lockTimeoutMs: number;

  constructor(opts: { file: string; capUsd: number | null; now?: () => number; staleAfterMs?: number; lockTimeoutMs?: number }) {
    this.file = opts.file;
    this.envCapUsd = opts.capUsd;
    this.#now = opts.now ?? Date.now;
    this.#staleAfterMs = opts.staleAfterMs ?? STALE_RESERVATION_MS;
    this.#lockTimeoutMs = opts.lockTimeoutMs ?? LOCK_TIMEOUT_MS;
  }

  /** Reserves `usd` for one call, or throws SpendCapReached. Atomic across calls and processes. */
  async reserve(key: LedgerKey, usd: number): Promise<SpendReservation> {
    const envCap = this.envCapUsd;
    if (envCap === null) {
      throw new SpendCapReached("no_cap", "SPECTOR_SPEND_CAP_USD is not set to a positive number of dollars, so no live call may run.");
    }
    return this.#update((state) => {
      const cap = Math.min(state.capUsd, envCap);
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

  /** Drops a reservation for a request the provider certainly did not bill. */
  async release(r: SpendReservation): Promise<void> {
    await this.#update((state) => {
      state.reservations = state.reservations.filter((x) => x.id !== r.id);
    });
  }

  /** Read-only: never creates or writes the file. Stale reservations are shown as spent. */
  async status(): Promise<SpendStatus> {
    return this.statusSync();
  }

  statusSync(): SpendStatus {
    const state = this.#read();
    if (state) this.#chargeStale(state);
    const storedCapUsd = state?.capUsd ?? null;
    const capUsd = storedCapUsd === null || this.envCapUsd === null ? null : Math.min(storedCapUsd, this.envCapUsd);
    const spentUsd = state ? sum(state.calls) : 0;
    const reservedUsd = state ? sum(state.reservations) : 0;
    return {
      initialized: state !== null,
      storedCapUsd,
      envCapUsd: this.envCapUsd,
      capUsd,
      spentUsd,
      reservedUsd,
      remainingUsd: capUsd === null ? 0 : Math.max(0, capUsd - spentUsd - reservedUsd),
      calls: state?.calls.length ?? 0,
      file: this.file,
      history: state?.history ?? [],
    };
  }

  /**
   * Creates the ledger, or empties it. Only with SPEND_RESET_CONFIRMED=yes. Creating needs `capUsd`; on an
   * existing ledger `capUsd` replaces the stored cap. Every reset leaves a dated history line.
   */
  async reset(env: Env, opts: { capUsd?: number } = {}): Promise<void> {
    confirmed(env, "SPEND_RESET_CONFIRMED", "reset the spend ledger");
    if (opts.capUsd !== undefined && !(opts.capUsd > 0)) throw new Error("The cap must be a positive number of dollars.");
    const at = new Date(this.#now()).toISOString();
    let created = false;
    await this.#update(
      (state) => {
        if (created) return;
        const spentUsd = sum(state.calls);
        state.calls = [];
        state.reservations = [];
        if (opts.capUsd !== undefined) state.capUsd = opts.capUsd;
        state.history.push({ at, event: "reset", capUsd: state.capUsd, spentUsd });
      },
      () => {
        if (opts.capUsd === undefined) throw new Error("Creating the spend ledger needs a cap: --cap <dollars>.");
        created = true;
        return { version: 2, capUsd: opts.capUsd, calls: [], reservations: [], history: [{ at, event: "created", capUsd: opts.capUsd, spentUsd: 0 }] };
      },
    );
  }

  /** Changes the stored cap. Only with SPEND_CAP_CONFIRMED=yes; leaves a dated history line. */
  async setCap(capUsd: number, env: Env): Promise<void> {
    confirmed(env, "SPEND_CAP_CONFIRMED", "change the stored spend cap");
    if (!(capUsd > 0) || !Number.isFinite(capUsd)) throw new Error("The cap must be a positive number of dollars.");
    const at = new Date(this.#now()).toISOString();
    await this.#update((state) => {
      const event = capUsd >= state.capUsd ? "cap_raised" : "cap_lowered";
      state.capUsd = capUsd;
      state.history.push({ at, event, capUsd, spentUsd: sum(state.calls) });
    });
  }

  /** The stored state, or null when the file does not exist. Throws when it exists but can't be used. */
  #read(): SpendState | null {
    if (!existsSync(this.file)) return null;
    const parsed = JSON.parse(readFileSync(this.file, "utf8")) as SpendState;
    if (
      parsed?.version !== 2 ||
      !(typeof parsed.capUsd === "number" && parsed.capUsd > 0) ||
      !Array.isArray(parsed.calls) ||
      !Array.isArray(parsed.reservations) ||
      !Array.isArray(parsed.history)
    ) {
      throw new Error("the file is not a version 2 spend ledger");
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
   * Runs `fn` on the current state under the lock and writes the result. A missing file is created only by
   * `create` (the confirmed reset); otherwise it, and any failure to lock, read or write, is a SpendCapReached
   * ("ledger_unavailable"): with no trustworthy total, nothing may be spent.
   */
  async #update<T>(fn: (state: SpendState) => T, create?: () => SpendState): Promise<T> {
    let token: string;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      token = await this.#lock();
    } catch (err) {
      throw unavailable("could not be locked", err);
    }
    try {
      let state: SpendState | null;
      try {
        state = this.#read();
      } catch (err) {
        throw unavailable("could not be read", err);
      }
      if (!state) {
        if (!create) throw unavailable(`does not exist (${this.file}). ${SPEND_INIT_HINT}`);
        state = create();
      }
      this.#chargeStale(state);
      const out = fn(state);
      // A waiter may have taken the lock from a holder it judged dead: never write without it.
      if (this.#lockOwner() !== token) throw unavailable("lock was taken by another process");
      try {
        this.#write(state);
      } catch (err) {
        throw unavailable("could not be written", err);
      }
      return out;
    } finally {
      if (this.#lockOwner() === token) rmSync(this.#lockPath(), { recursive: true, force: true });
    }
  }

  #lockPath(): string {
    return `${this.file}.lock`;
  }

  #lockOwner(): string | null {
    try {
      return (JSON.parse(readFileSync(join(this.#lockPath(), OWNER_FILE), "utf8")) as { token: string }).token;
    } catch {
      return null;
    }
  }

  #lockAge(): number | null {
    try {
      const { atMs } = JSON.parse(readFileSync(join(this.#lockPath(), OWNER_FILE), "utf8")) as { atMs: number };
      return Date.now() - atMs;
    } catch {
      return null;
    }
  }

  /**
   * Takes the lock and returns its token. The lock is a directory holding owner.json, made in a temp directory
   * and renamed into place, so a lock never exists without its owner (rename onto a held lock fails).
   * A lock older than 30 s is stolen by renaming it aside first: only one waiter can do that, and a waiter that
   * finds it moved a fresh lock puts it back.
   */
  async #lock(): Promise<string> {
    const lock = this.#lockPath();
    const token = randomUUID();
    const deadline = Date.now() + this.#lockTimeoutMs;
    for (;;) {
      const tmp = `${lock}.${token}.tmp`;
      mkdirSync(tmp, { recursive: true });
      writeFileSync(join(tmp, OWNER_FILE), JSON.stringify({ token, pid: process.pid, atMs: Date.now() }));
      try {
        renameSync(tmp, lock);
        return token;
      } catch (err) {
        rmSync(tmp, { recursive: true, force: true });
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== "ENOTEMPTY" && code !== "EEXIST" && code !== "EISDIR" && code !== "EPERM") throw err;
      }
      const age = this.#lockAge();
      const staleOwner = this.#lockOwner();
      if (staleOwner !== null && age !== null && age > STALE_LOCK_MS) {
        const aside = `${lock}.${token}.stolen`;
        try {
          renameSync(lock, aside);
          const moved = (() => {
            try {
              return (JSON.parse(readFileSync(join(aside, OWNER_FILE), "utf8")) as { token: string }).token;
            } catch {
              return null;
            }
          })();
          if (moved !== staleOwner) {
            // We moved a fresh lock: put it back. If that fails its holder sees the loss and does not write.
            try {
              renameSync(aside, lock);
            } catch {
              // Someone else holds the lock now.
            }
          }
          rmSync(aside, { recursive: true, force: true });
        } catch {
          // Another waiter stole it first.
        }
        continue;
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
