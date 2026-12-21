import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserKeeper, memoryKeeper, STORAGE_WAIT_MS } from "./doc-keep";

/*
 * The browser's keeper against a stand-in for IndexedDB whose open answers when told to: a slow first answer falls
 * back to the page for the calls waiting on it, and the browser is used once it answers.
 */

/** An IndexedDB that opens when `answer` is called; its writes commit on the next turn. */
function slowIndexedDb() {
  const rows = new Map<string, unknown>();
  let answer!: () => void;
  const db = {
    transaction: () => {
      const tx: Record<string, unknown> = {};
      tx.objectStore = () => ({
        put: (value: unknown, key: string) => {
          const request: Record<string, unknown> = {};
          setTimeout(() => {
            rows.set(key, value);
            (tx.oncomplete as (() => void) | undefined)?.();
          }, 0);
          return request;
        },
      });
      return tx;
    },
  };
  const open = () => {
    const request: Record<string, unknown> = { result: db };
    answer = () => (request.onsuccess as () => void)();
    return request;
  };
  return { factory: { open }, rows, answer: () => answer() };
}

let idb: ReturnType<typeof slowIndexedDb>;

beforeEach(() => {
  vi.useFakeTimers();
  idb = slowIndexedDb();
  vi.stubGlobal("indexedDB", idb.factory);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const text = { revision: 0, content: { type: "doc" }, at: 1 };

describe("the browser's keeper", () => {
  it("a slow first open falls back for that call only, and uses the browser once it answers", async () => {
    const page = memoryKeeper();
    const keeper = browserKeeper(page);
    const first = keeper.keep("a", text);
    await vi.advanceTimersByTimeAsync(STORAGE_WAIT_MS + 1);
    // Not kept past the page: the page has it meanwhile.
    expect(await first).toBe(false);
    expect(await page.read("a")).toEqual(text);

    idb.answer();
    const second = keeper.keep("b", text);
    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toBe(true);
    expect(idb.rows.get("b")).toEqual(text);
  });

  it("says kept only once the write is committed", async () => {
    const keeper = browserKeeper(memoryKeeper());
    let kept: boolean | undefined;
    void keeper.keep("a", text).then((value) => (kept = value));
    idb.answer();
    await Promise.resolve();
    await Promise.resolve();
    expect(kept).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(kept).toBe(true);
  });
});
