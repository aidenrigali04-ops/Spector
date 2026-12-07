import { randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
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

function heldBy(path: string): number | null {
  try {
    const pid = Number.parseInt(readFileSync(path, "utf8").trim(), 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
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
        const again = heldBy(lockPath);
        if (again === null || !alive(again)) removeIfThere(lockPath);
      } finally {
        removeIfThere(takeover);
      }
    } else {
      const other = heldBy(takeover);
      if (other !== null && !alive(other)) removeIfThere(takeover);
      else pause(5);
    }
  }
  throw new Error(`Could not take the local database lock at ${lockPath}.`);
}
