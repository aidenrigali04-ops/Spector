/*
 * Unsaved text kept in this browser, for when the tab closes before it saves (offline, the server down, signed
 * out). One entry per person and document, with the revision the text was typed on: an editor opened later
 * offers it back only while that revision is still the document's, so it never lands on newer text. Saved, it's
 * cleared. IndexedDB (database `spector:docs`, store `unsaved`) in the browser; anywhere else, and if the browser
 * refuses it (a private window, storage full), a map for this page only. Nothing here throws: keeping is a
 * backstop, never the save itself.
 */

/** Text that wasn't saved: the editor's ProseMirror JSON, the revision it was typed on, and when it was kept. */
export interface KeptText {
  revision: number;
  /** The document schema the build that kept it knew (DOC_SCHEMA); the builds from before it was kept have none. */
  schema?: number;
  content: unknown;
  /** Epoch milliseconds. */
  at: number;
}

export interface TextKeeper {
  /** Whether it will still be there once the page is gone (a browser that refuses it keeps it for this page only). */
  keep(key: string, text: KeptText): Promise<boolean>;
  read(key: string): Promise<KeptText | null>;
  forget(key: string): Promise<void>;
}

/** The key of one person's unsaved text of one document. */
export const keptKey = (person: string, docId: string) => `${person}:${docId}`;

/** A keeper for this page only: what tests use, and the browser's fallback. */
export function memoryKeeper(): TextKeeper {
  const held = new Map<string, KeptText>();
  return {
    keep: async (key, text) => {
      held.set(key, text);
      return false;
    },
    read: async (key) => held.get(key) ?? null,
    forget: async (key) => {
      held.delete(key);
    },
  };
}

const DB_NAME = "spector:docs";
const STORE = "unsaved";

/** IndexedDB, opened on first use. A browser that refuses it falls back to `fallback`. */
export function browserKeeper(fallback: TextKeeper = memoryKeeper()): TextKeeper {
  let opened: Promise<IDBDatabase | null> | null = null;
  const open = () =>
    (opened ??= new Promise<IDBDatabase | null>((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));
  /** One request on the store; not ok when the browser refused it. */
  const run = async <R>(
    mode: IDBTransactionMode,
    act: (store: IDBObjectStore) => IDBRequest<R>,
  ): Promise<{ ok: true; value: R } | { ok: false }> => {
    const db = await open();
    if (!db) return { ok: false };
    return new Promise((resolve) => {
      try {
        const request = act(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve({ ok: true, value: request.result });
        request.onerror = () => resolve({ ok: false });
      } catch {
        resolve({ ok: false });
      }
    });
  };
  return {
    keep: async (key, text) => {
      if ((await run("readwrite", (s) => s.put(text, key))).ok) return true;
      return fallback.keep(key, text);
    },
    read: async (key) => {
      const found = await run("readonly", (s) => s.get(key) as IDBRequest<unknown>);
      if (!found.ok) return fallback.read(key);
      return isKept(found.value) ? found.value : null;
    },
    forget: async (key) => {
      if (!(await run("readwrite", (s) => s.delete(key))).ok) await fallback.forget(key);
    },
  };
}

function isKept(value: unknown): value is KeptText {
  const v = value as Partial<KeptText> | null | undefined;
  return (
    typeof v === "object" &&
    v !== null &&
    typeof v.revision === "number" &&
    typeof v.at === "number" &&
    typeof v.content === "object" &&
    v.content !== null
  );
}

let keeper: TextKeeper | null = null;

/** The page's keeper: IndexedDB where there is one. */
export function textKeeper(): TextKeeper {
  keeper ??= typeof indexedDB === "undefined" ? memoryKeeper() : browserKeeper();
  return keeper;
}

/** For tests: the keeper the saves use from now on. */
export function setTextKeeper(next: TextKeeper | null) {
  keeper = next;
}
