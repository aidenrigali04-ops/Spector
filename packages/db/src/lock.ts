import { randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** True when a process with this pid is running (a pid we may not signal is running too). */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The file's text, or null when there is no file. */
function textOf(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function pidIn(text: string): number | null {
  const pid = Number.parseInt(text.trim(), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

function heldBy(path: string): number | null {
  const text = textOf(path);
  return text === null ? null : pidIn(text);
}

function code(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException).code;
}

function removeIfThere(path: string): void {
  try {
    unlinkSync(path);
  } catch (err) {
    if (code(err) !== "ENOENT") throw err;
  }
}

function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Creates `path` holding this process's pid in one atomic step: the pid is written to a private file
 * first, then hard-linked into place, which fails when `path` exists. So no one ever sees a half-written
 * lock, and of several processes trying at once exactly one succeeds.
 */
function createExclusive(path: string): boolean {
  const mine = `${path}.${process.pid}.${randomUUID()}`;
  writeFileSync(mine, String(process.pid));
  try {
    linkSync(mine, path);
    return true;
  } catch (err) {
    if (code(err) === "EEXIST") return false;
    throw err;
  } finally {
    removeIfThere(mine);
  }
}

/**
 * Claims and removes `path`, a lock file whose holder `deadPid` has gone. The file is first renamed to a
 * name of our own, an atomic step only one contender can win for a given file, and only then inspected:
 * if it held `deadPid` it is removed; if it was a fresh lock that replaced the dead one in the meantime, it
 * is put back (unless yet another lock has appeared, in which case that one stands). True when we removed it.
 */
export function claimDeadFile(path: string, deadPid: number): boolean {
  const claimed = `${path}.dead.${process.pid}.${randomUUID()}`;
  try {
    renameSync(path, claimed);
  } catch (err) {
    if (code(err) === "ENOENT") return false;
    throw err;
  }
  if (heldBy(claimed) === deadPid) {
    removeIfThere(claimed);
    return true;
  }
  try {
    linkSync(claimed, path);
  } catch (err) {
    if (code(err) !== "EEXIST") throw err;
  } finally {
    removeIfThere(claimed);
  }
  return false;
}

const ATTEMPTS = 200;

/**
 * Takes the lock file at `lockPath` for this process, or throws while another live process holds it.
 * A lock left by a process that has gone is removed, but only under a second short-lived lock
 * (`<lockPath>.takeover`) and only after reading it again there, so a fresh lock is never removed by
 * someone who saw the stale one a moment before. Returns the release function.
 */
export function acquireLock(lockPath: string): () => void {
  mkdirSync(dirname(lockPath), { recursive: true });
  const takeover = `${lockPath}.takeover`;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (createExclusive(lockPath)) {
      return () => {
        try {
          if (heldBy(lockPath) === process.pid) unlinkSync(lockPath);
        } catch {
          // Already gone.
        }
      };
    }
    const holder = heldBy(lockPath);
    if (holder !== null && alive(holder)) {
      throw new Error(`Another Spector server is using the local database (pid ${holder}). Stop it first.`);
    }
    // Stale (or gone since we looked). Only the takeover holder removes it.
    if (createExclusive(takeover)) {
      try {
// Remove only a file read here: a dead holder's, or one with no pid in it. Neither can change or go
        // while we hold the takeover (a lock is never written in place, and a holder releases only its own).
        // When the file has already gone there is nothing to remove, and a remove here could take the lock
        // another process created a moment after we looked: two would then win.
        const text = textOf(lockPath);
        if (text !== null) {
          const again = pidIn(text);
          if (again === null || !alive(again)) removeIfThere(lockPath);
        }
      } finally {
        removeIfThere(takeover);
      }
    } else {
      const other = heldBy(takeover);
      if (other !== null && !alive(other)) claimDeadFile(takeover, other);
      else pause(5);
    }
  }
  throw new Error(`Could not take the local database lock at ${lockPath}.`);
}
