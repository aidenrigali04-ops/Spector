import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROVIDER_MODELS } from "../src/profiles";
import {
  meteredCall,
  processSpendStore,
  SpendCapReached,
  SpendLedger,
  chooseProcessSpendStore,
  type SpendReservation,
  type SpendStatus,
  type SpendStore,
} from "../src/spend";

const MODEL = PROVIDER_MODELS.opus;
const estimate = { inputTokens: 1000, outputTokens: 1000, cacheWrite: false, fallbackAttempts: 0 };
const usage = { inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 };

const tmpLedger = () => {
  const file = join(mkdtempSync(join(tmpdir(), "spend-store-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: 100, calls: [], reservations: [], history: [] }));
  return new SpendLedger({ file, capUsd: 100 });
};

/** A store that is not the file ledger: records what the choke point asked of it. */
function recordingStore(refuse = false) {
  const seen: string[] = [];
  const store: SpendStore = {
    async reserve(key, usd) {
      seen.push(`reserve ${key}`);
      if (refuse) throw new SpendCapReached("cap_reached", "full");
      return { id: "r1", key, atMs: 0, usd, pid: 1 } satisfies SpendReservation;
    },
    async settle(r) {
      seen.push(`settle ${r.id}`);
    },
    async release(r) {
      seen.push(`release ${r.id}`);
    },
    async status() {
      return {} as SpendStatus;
    },
  };
  return { store, seen };
}

afterEach(() => chooseProcessSpendStore(null));

describe("the spend store interface", () => {
  it("the file ledger is a SpendStore", () => {
    const store: SpendStore = tmpLedger();
    expect(typeof store.reserve).toBe("function");
  });

  it("meteredCall reserves and settles in any SpendStore it is given", async () => {
    const { store, seen } = recordingStore();
    const out = await meteredCall(store, { model: MODEL, estimate }, async () => "ok", () => [usage]);
    expect(out).toBe("ok");
    expect(seen).toEqual(["reserve top", "settle r1"]);
  });

  it("a store's refusal stops the call before it is sent", async () => {
    const { store } = recordingStore(true);
    const send = vi.fn(async () => "ok");
    await expect(meteredCall(store, { model: MODEL, estimate }, send, () => [usage])).rejects.toBeInstanceOf(SpendCapReached);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("the process's spend store", () => {
  it("is the file ledger from the environment until one is chosen", async () => {
    const env = { SPECTOR_SPEND_FILE: "/tmp/spector-store-test/spend.json", SPECTOR_SPEND_CAP_USD: "3" };
    const store = await processSpendStore(env);
    expect(store).toBeInstanceOf(SpendLedger);
    expect((store as SpendLedger).file).toBe(env.SPECTOR_SPEND_FILE);
  });

  it("asked for another store (SPECTOR_SPEND_STORE) with none chosen, refuses: never a second total in the file", async () => {
    for (const asked of ["database", "postgres", " database "]) {
      const err = await processSpendStore({ SPECTOR_SPEND_STORE: asked, SPECTOR_SPEND_CAP_USD: "3" }).catch((e: unknown) => e);
      expect(err, asked).toBeInstanceOf(SpendCapReached);
      expect((err as SpendCapReached).reason).toBe("ledger_unavailable");
    }
    expect(await processSpendStore({ SPECTOR_SPEND_STORE: "file", SPECTOR_SPEND_FILE: "/tmp/x/spend.json" })).toBeInstanceOf(SpendLedger);
  });

  it("a call with no ledger of its own is refused before it is sent when the asked-for store was never chosen", async () => {
    vi.stubEnv("SPECTOR_SPEND_STORE", "database");
    try {
      const send = vi.fn(async () => "ok");
      await expect(meteredCall(undefined, { model: MODEL, estimate }, send, () => [usage])).rejects.toBeInstanceOf(SpendCapReached);
      expect(send).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("a call with no ledger of its own reserves in the chosen store", async () => {
    const { store, seen } = recordingStore();
    chooseProcessSpendStore(() => store);
    await meteredCall(undefined, { model: MODEL, estimate }, async () => "ok", () => [usage]);
    expect(seen).toEqual(["reserve top", "settle r1"]);
  });

  it("a chosen store that cannot be opened refuses the call (fails closed) and nothing is sent", async () => {
    chooseProcessSpendStore(async () => {
      throw new Error("database down");
    });
    const send = vi.fn(async () => "ok");
    const err = await meteredCall(undefined, { model: MODEL, estimate }, send, () => [usage]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SpendCapReached);
    expect((err as SpendCapReached).reason).toBe("ledger_unavailable");
    expect(send).not.toHaveBeenCalled();
  });

  it("an explicit ledger still wins over the chosen store", async () => {
    const chosen = recordingStore();
    const own = recordingStore();
    chooseProcessSpendStore(() => chosen.store);
    await meteredCall(own.store, { model: MODEL, estimate }, async () => "ok", () => [usage]);
    expect(chosen.seen).toEqual([]);
    expect(own.seen).toEqual(["reserve top", "settle r1"]);
  });
});
