/*
 * Unsaved text kept in this browser, for when the tab closes, or saving stops, before it saves (offline, the server
 * down, signed out, someone saved first). One entry per person, document and tab, bound to who typed it, their
 * firm, the document and the revision it was typed on: an editor opened later offers it back to restore while that
 * revision is still the document's, and to compare, copy or save apart once someone has saved over it. It's cleared
 * only once saved, or when the person discards it. IndexedDB (database `spector:docs`, store `unsaved`) in the
 * browser; anywhere else, if the browser refuses it (a private window, storage full), or if it doesn't answer within
 * 2 seconds, a map for this page only. Nothing here throws: keeping is a backstop, never the save itself.
 */

/** Text that wasn't saved: the editor's ProseMirror JSON, the revision it was typed on, and when it was kept. */
export interface KeptText {
  revision: number;
  /** The document schema the build that kept it knew (DOC_SCHEMA); the builds from before it was kept have none. */
  schema?: number;
  content: unknown;
  /** Epoch milliseconds: the last time this browser kept it. */
  at: number;
  /** Who typed it, their firm and the document: what it's bound to. Builds from before these were kept have none. */
  person?: string;
  firm?: string;
  doc?: string;
  /**
   * Saves from the tab that kept it whose answer never came, since the revision it was typed on: if one of them
   * made the document's revision, that was this tab saving, not someone else.
   */
  attempts?: string[];
  /** Those of `attempts` that sent exactly this text: if one made the document's revision, this text is saved. */
  sentAs?: string[];
}

/** A kept text and where it's kept. */
export interface KeptEntry {
  key: string;
  text: KeptText;
}

export interface TextKeeper {
  /** Whether it will still be there once the page is gone: answered once the browser has it, never before. */
  keep(key: string, text: KeptText): Promise<boolean>;
  read(key: string): Promise<KeptText | null>;
  /** Every entry kept under `prefix` (keptPrefix): one per tab that kept text, and the one entry builds before had. */
  readAll(prefix: string): Promise<KeptEntry[]>;
  forget(key: string): Promise<void>;
  /** Every entry, every person's and every document's. */
  forgetAll(): Promise<void>;
}

/** Where one person's unsaved text of one document is kept, by every tab: its tabs' keys begin with it. */
export const keptPrefix = (person: string, docId: string) => `${person}:${docId}`;

/** The key of one tab's unsaved text of one document, so two tabs of one person never write over each other. */
export const keptKey = (person: string, docId: string, tab: string) =>
  `${keptPrefix(person, docId)}:${tab}`;

/** Whether `key` is kept under `prefix`: the prefix itself (builds before tabs had keys) or one of its tabs. */
const under = (key: string, prefix: string) => key === prefix || key.startsWith(`${prefix}:`);

/** A keeper for this page only: what tests use, and the browser's fallback. */
export function memoryKeeper(): TextKeeper {
  const held = new Map<string, KeptText>();
  return {
    keep: async (key, text) => {
      held.set(key, text);
      return false;
    },
    read: async (key) => held.get(key) ?? null,
    readAll: async (prefix) =>
      [...held].filter(([key]) => under(key, prefix)).map(([key, text]) => ({ key, text })),
    forget: async (key) => {
      held.delete(key);
    },
    forgetAll: async () => {
      held.clear();
    },
  };
}

const DB_NAME = "spector:docs";
const STORE = "unsaved";
/** How long the browser's storage has to answer before this page keeps the text itself. */
export const STORAGE_WAIT_MS = 2000;

/** What `act` gives, or `fallback` if it hasn't within `ms`. */
function within<T>(ms: number, act: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    void act.then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

/** IndexedDB, opened on first use. A browser that refuses it, or doesn't answer, falls back to `fallback`. */
export function browserKeeper(
  fallback: TextKeeper = memoryKeeper(),
  wait = STORAGE_WAIT_MS,
): TextKeeper {
  // Opened once, however long the browser takes: a slow first answer falls back for the calls waiting on it, never
  // for the page's life.
  let opened: Promise<IDBDatabase | null> | null = null;
  const open = () =>
    within(
      wait,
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
      })),
      null,
    );
  /**
   * One request on the store; not ok when the browser refused it or didn't answer in time. A read answers with
   * its request; a write only once its transaction is complete, when the browser has it for good.
   */
  const run = async <R>(
    mode: IDBTransactionMode,
    act: (store: IDBObjectStore) => IDBRequest<R>,
  ): Promise<{ ok: true; value: R } | { ok: false }> => {
    const db = await open();
    if (!db) return { ok: false };
    return within(
      wait,
      new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE, mode);
          const request = act(tx.objectStore(STORE));
          if (mode === "readonly") {
            request.onsuccess = () => resolve({ ok: true, value: request.result });
            request.onerror = () => resolve({ ok: false });
          } else {
            tx.oncomplete = () => resolve({ ok: true, value: request.result });
            tx.onabort = () => resolve({ ok: false });
            tx.onerror = () => resolve({ ok: false });
          }
        } catch {
          resolve({ ok: false });
        }
      }),
      { ok: false } as const,
    );
  };
  /** The keys and the values in a range, read in one transaction so they pair up; null when the browser didn't answer. */
  const readRange = async (range: IDBKeyRange) => {
    const db = await open();
    if (!db) return null;
    return within(
      wait,
      new Promise<{ keys: IDBValidKey[]; values: unknown[] } | null>((resolve) => {
        try {
          const store = db.transaction(STORE, "readonly").objectStore(STORE);
          const keys = store.getAllKeys(range);
          const values = store.getAll(range);
          values.onsuccess = () => resolve({ keys: keys.result, values: values.result });
          keys.onerror = () => resolve(null);
          values.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
      null,
    );
  };
  return {
    keep: async (key, text) => {
      if ((await run("readwrite", (s) => s.put(text, key))).ok) return true;
      return fallback.keep(key, text);
    },
    read: async (key) => {
      const found = await run("readonly", (s) => s.get(key) as IDBRequest<unknown>);
      if (!found.ok) return fallback.read(key);
      return isKept(found.value) ? found.value : ((await fallback.read(key)) ?? null);
    },
    readAll: async (prefix) => {
      // The prefix itself, and every key after it that begins with it and a colon.
      const range = IDBKeyRange.bound(prefix, `${prefix}:\uffff`);
      const both = await readRange(range);
      const page = await fallback.readAll(prefix);
      if (!both) return page;
      const found: KeptEntry[] = [];
      both.keys.forEach((key, i) => {
        const text = both.values[i];
        if (typeof key === "string" && under(key, prefix) && isKept(text))
          found.push({ key, text });
      });
      // What this page kept itself, the browser having refused it, and the browser doesn't have.
      for (const entry of page) if (!found.some((f) => f.key === entry.key)) found.push(entry);
      return found;
    },
    forget: async (key) => {
      await run("readwrite", (s) => s.delete(key));
      await fallback.forget(key);
    },
    forgetAll: async () => {
      await run("readwrite", (s) => s.clear());
      await fallback.forgetAll();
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
/** Signing out: from here until the page goes, nothing more is kept (a save failing on the way out included). */
let signedOut = false;

/**
 * Lets go of every document's text kept in this browser, for everyone: on signing out, so the next person at this
 * computer never finds it. Never throws.
 */
export function forgetEverything(): Promise<void> {
  signedOut = true;
  return textKeeper().forgetAll();
}

/** The page's keeper: IndexedDB where there is one. */
export function textKeeper(): TextKeeper {
  keeper ??= typeof indexedDB === "undefined" ? memoryKeeper() : browserKeeper();
  return signedOut ? closedKeeper(keeper) : keeper;
}

/** A keeper that keeps nothing more: it reads and forgets as before. */
function closedKeeper(inner: TextKeeper): TextKeeper {
  return { ...inner, keep: async () => false };
}

/** For tests: the keeper the saves use from now on. */
export function setTextKeeper(next: TextKeeper | null) {
  keeper = next;
  signedOut = false;
}
