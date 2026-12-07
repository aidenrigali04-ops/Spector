import { SpendCapReached } from "./errors";
import { defaultSpendLedger, type SpendReservation, type SpendStatus, type SpendTokens } from "./ledger";

type Env = Record<string, string | undefined>;
type LedgerKey = SpendReservation["key"];

/**
 * What the choke point (`meteredCall`) and its callers use of a spend ledger. The file ledger (`SpendLedger`)
 * is one; a shared database ledger is another (`@spector/db`). Every implementation fails closed: a
 * reservation it cannot record is a thrown SpendCapReached, never a quiet success.
 */
export interface SpendStore {
  /** Reserves `usd` for one call, or throws SpendCapReached. */
  reserve(key: LedgerKey, usd: number): Promise<SpendReservation>;
  /** Replaces a reservation (or the stale charge it became) with what the call actually cost. */
  settle(r: SpendReservation, actual: SpendTokens & { key: LedgerKey; usd: number }): Promise<void>;
  /** Drops a reservation for a request the provider certainly did not bill. */
  release(r: SpendReservation): Promise<void>;
  /** Read-only. */
  status(): Promise<SpendStatus>;
}

type StoreSource = () => SpendStore | Promise<SpendStore>;
let chosen: StoreSource | null = null;

/**
 * Chooses where a call with no ledger of its own reserves (the app, before it builds its models). Null, the
 * default, is the file ledger from the environment (`defaultSpendLedger`).
 */
export function chooseProcessSpendStore(source: StoreSource | null): void {
  chosen = source;
}

/** The process's spend store. A chosen source that fails refuses the call: nothing is counted, so nothing runs. */
export async function processSpendStore(env: Env = process.env): Promise<SpendStore> {
  if (!chosen) return defaultSpendLedger(env);
  try {
    return await chosen();
  } catch (err) {
    throw new SpendCapReached(
      "ledger_unavailable",
      `The spend ledger could not be opened${err instanceof Error ? `: ${err.message}` : ""}`,
    );
  }
}
