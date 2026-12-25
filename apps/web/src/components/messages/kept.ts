/*
 * What Messages keeps in this browser for the person signed in: their recent searches, and what they wrote that the
 * server doesn't have yet. It's under their id, so whoever signs in next never finds it, and it goes when they sign out.
 */

const PREFIX = "spector-messages:";
/** What each message that isn't sent yet is kept under: a name of its own, so two tabs never write over each other's. */
export const UNSENT = "unsent/";

const keyOf = (userId: string, name: string) => `${PREFIX}${userId}:${name}`;

/** The browser's storage, or null where there's none or it's blocked. */
function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** What's kept under a name, or null. Anyone could have changed it, so whoever reads it checks it. */
export function readKept(userId: string, name: string): unknown {
  try {
    return JSON.parse(storage()?.getItem(keyOf(userId, name)) ?? "null");
  } catch {
    return null;
  }
}

/** Keeps something under a name, or with null lets it go. False when the browser wouldn't: it's full, or blocked. */
export function keep(userId: string, name: string, value: unknown): boolean {
  try {
    const at = storage();
    if (!at) return false;
    if (value === null) at.removeItem(keyOf(userId, name));
    else at.setItem(keyOf(userId, name), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** The names something is kept under that begin this way. */
export function namesKept(userId: string, start: string): string[] {
  try {
    const at = storage();
    const before = keyOf(userId, "");
    return at ? Object.keys(at).flatMap((key) => (key.startsWith(before + start) ? [key.slice(before.length)] : [])) : [];
  } catch {
    return [];
  }
}

/** Calls back when another of the browser's tabs changes what's kept under a name that begins this way. */
export function onKeptElsewhere(userId: string, start: string, changed: () => void): () => void {
  // Without a key, everything went at once.
  const on = (e: StorageEvent) => (e.key === null || e.key.startsWith(keyOf(userId, start))) && changed();
  window.addEventListener("storage", on);
  return () => window.removeEventListener("storage", on);
}

/** Lets go of all of it, for everyone who used this browser. Called on signing out. */
export function forgetMessages(): void {
  try {
    const at = storage();
    if (!at) return;
    for (const key of Object.keys(at)) if (key.startsWith(PREFIX)) at.removeItem(key);
  } catch {
    // Storage is blocked: nothing was kept.
  }
}
